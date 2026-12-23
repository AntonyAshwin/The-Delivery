import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const QUALITY = ['low', 'medium', 'high'];
const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && innerWidth < 900);
export const quality = { value: localStorage.getItem('quality') || (isMobile ? 'low' : 'high') };
if (!QUALITY.includes(quality.value)) quality.value = 'medium';

// GLSL value noise in world space: adds grain, stains and grime without needing UVs
const NOISE = `
varying vec3 vWP;
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

/**
 * Procedural surface detail for a MeshStandardMaterial.
 * grain: strength of fine noise, patch: strength of large blotches, grime: darkening toward the ground, scale: noise cells per metre.
 */
export function weather(mat, { grain = 0.12, patch = 0.1, grime = 0, scale = 1.5, stretch = 1, streak = 0, tile = 0 } = {}) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp_ = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp_ = instanceMatrix * wp_;
        #endif
        vWP = (modelMatrix * wp_).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 q_ = vWP * vec3(1.0, ${stretch.toFixed(3)}, 1.0);
        float nf_ = vn(q_ * ${scale.toFixed(2)} * 4.0) * 0.6 + vn(q_ * ${scale.toFixed(2)} * 9.0) * 0.4;
        float np_ = vn(vWP * ${(scale / 6).toFixed(3)});
        diffuseColor.rgb *= 1.0 + (nf_ - 0.5) * ${grain.toFixed(3)} * 2.0 + (np_ - 0.5) * ${patch.toFixed(3)} * 2.0;
        diffuseColor.rgb *= 1.0 - ${streak.toFixed(3)} * vn(vec3(vWP.x * 2.5 + vWP.z * 2.5, vWP.y * 0.12, 0.0));
        ${tile ? `vec2 tg_ = abs(fract(vWP.xz / ${tile.toFixed(2)}) - 0.5); diffuseColor.rgb *= 1.0 - 0.35 * step(0.465, max(tg_.x, tg_.y));` : ''}
        diffuseColor.rgb *= 1.0 - ${grime.toFixed(3)} * exp(-max(vWP.y, 0.0) * 0.25) * (0.5 + np_);`);
  };
  mat.customProgramCacheKey = () => `w${grain}${patch}${grime}${scale}${stretch}${streak}${tile}`;
  return mat;
}

/** Sky dome + sun disc rendered once into a PMREM environment map, so paint and glass have something to reflect. */
export function setupEnvironment(renderer, scene) {
  const env = new THREE.Scene();
  const n = 32;
  const geo = new THREE.SphereGeometry(50, n, n);
  const pos = geo.attributes.position, colors = [];
  const top = new THREE.Color('#9bb4cc'), mid = new THREE.Color('#cfe0ee'), low = new THREE.Color('#7d756a');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 50;
    if (t > 0) c.copy(mid).lerp(top, Math.pow(t, 0.6)); else c.copy(mid).lerp(low, Math.min(1, -t * 3));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  env.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(5, 12, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 12, 9) }));
  sunDisc.position.set(-25, 35, 20);
  env.add(sunDisc);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.03).texture;
  scene.environmentIntensity = 0.5;
  pm.dispose();
  scene.background = new THREE.Color('#c5d6e4');
  scene.fog = new THREE.Fog('#c5d6e4', 300, 800);
}

/**
 * Wraps the renderer with an optional post-processing chain (bloom).
 * The target keeps a stencil buffer, which the x-ray silhouette needs.
 */
export function createPipeline(renderer, scene, camera, sun) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, stencilBuffer: true, depthBuffer: true, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.22, 0.6, 1.5);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const api = {
    composer,
    apply() {
      const q = quality.value;
      renderer.setPixelRatio(Math.min(devicePixelRatio, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1.25));
      renderer.shadowMap.type = q === 'high' ? THREE.VSMShadowMap : THREE.PCFShadowMap;
      const res = q === 'high' ? 4096 : q === 'medium' ? 2048 : 1024;
      if (sun.shadow.mapSize.x !== res) {
        sun.shadow.mapSize.set(res, res);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      bloom.enabled = q !== 'low';
      api.resize();
    },
    resize() {
      const w = innerWidth, h = innerHeight;
      renderer.setSize(w, h, false);
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    },
    render(cam) {
      if (quality.value === 'low') { renderer.render(scene, cam); return; }
      renderPass.camera = cam;
      composer.render();
    },
  };
  return api;
}
