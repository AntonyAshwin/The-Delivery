// Shared low-poly helpers for building models. Local frame: x = forward, y = up, z = left/right.
import * as THREE from 'three';

export const pick = (r, a) => a[Math.floor(r() * a.length)];
export const col = (hex) => new THREE.Color(hex);
export const WHITE = col('#ffffff'), GLASS = col('#27323c'), RUBBER = col('#141414'), TRIM = col('#2a2a2c');
export const HEAD = col('#fff3b8'), TAIL = col('#b01818');

export function tint(g, c) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
export const box = (sx, sy, sz, cx, cy, cz, c) => tint(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz), c);
// side-profile polygon [[x,y]...] extruded across the width
export const prism = (pts, width, c, cz = 0) => {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: width, bevelEnabled: false });
  g.translate(0, 0, -width / 2 + cz);
  return tint(g, c);
};

export class Parts {
  constructor() { this.paint = []; this.dark = []; this.wheels = []; }
  p(g) { this.paint.push(tint(g, WHITE)); return this; }
  pb(sx, sy, sz, cx, cy, cz) { this.paint.push(box(sx, sy, sz, cx, cy, cz, WHITE)); return this; }
  d(g) { this.dark.push(g); return this; }
  db(sx, sy, sz, cx, cy, cz, c = TRIM) { this.dark.push(box(sx, sy, sz, cx, cy, cz, c)); return this; }
  wheel(x, z, r, w = 0.22, front = false) { this.wheels.push({ x, z, r, w, front }); return this; }
}


// box between two points (limbs, forks)
export function limb(p, q, th, c) {
  const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q), d = b.clone().sub(a);
  const g = new THREE.BoxGeometry(d.length(), th, th);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()));
  g.translate(...a.add(b).multiplyScalar(0.5).toArray());
  return tint(g, c);
}
