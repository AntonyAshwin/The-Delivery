// Asset preview: open /preview.html to inspect any model on its own (drag to orbit, scroll to zoom).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VEHICLES, makeVehicleModel } from './vehicles.js';
import { pedestrianGeometry } from './assets/pedestrian.js';
import { treeGeometry, bushGeometry, TRUNK_COLOR } from './assets/tree.js';
import { poleGeometry, POLE_COLORS } from './assets/pole.js';
import { buildingDetails } from './assets/building.js';
import { col, pick } from './assets/geo.js';
import { ROOFS, WALLS, SHIRTS, PANTS, SKIN, HAIR, TREE_GREENS } from './assets/palettes.js';
import { rng } from './world.js';

const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
const mesh = (g, c, o) => { const m = new THREE.Mesh(g, lam(c, o)); m.castShadow = true; return m; };

const ASSETS = {};
for (const v of VEHICLES) ASSETS['vehicle: ' + v.name] = () => ({ group: makeVehicleModel(v, v.colors[0], false).group, size: Math.max(v.L, 3) });
ASSETS.pedestrian = () => {
  const g = pedestrianGeometry(), grp = new THREE.Group();
  const add = (geo, c, x = 0, y = 0, z = 0) => { const m = mesh(geo, c); m.position.set(x, y, z); grp.add(m); };
  add(g.torso, SHIRTS[1]); add(g.head, SKIN[0]); add(g.hair, HAIR[0]);
  add(g.leg, PANTS[0], 0, 0.82, 0.08); add(g.leg, PANTS[0], 0, 0.82, -0.08);
  add(g.shoe, '#222', 0, 0.82, 0.08); add(g.shoe, '#222', 0, 0.82, -0.08);
  add(g.arm, SHIRTS[1], 0, 1.35, 0.2); add(g.arm, SHIRTS[1], 0, 1.35, -0.2);
  add(g.hand, SKIN[0], 0, 1.35, 0.2); add(g.hand, SKIN[0], 0, 1.35, -0.2);
  return { group: grp, size: 2 };
};
ASSETS.tree = () => {
  const { trunk, crown } = treeGeometry(), grp = new THREE.Group();
  const t = mesh(trunk, TRUNK_COLOR); t.scale.set(1, 3.3, 1);
  const c = mesh(crown, TREE_GREENS[0], { flatShading: true }); c.scale.set(2.5, 2.1, 2.5); c.position.y = 5.5;
  grp.add(t, c);
  return { group: grp, size: 8 };
};
ASSETS.bush = () => { const m = mesh(bushGeometry(), '#46803a', { flatShading: true }); m.scale.set(1.2, 0.8, 1.2); m.position.y = 0.6; return { group: m, size: 3 }; };
ASSETS.pole = () => {
  const { post, arm } = poleGeometry(), grp = new THREE.Group();
  grp.add(mesh(post, POLE_COLORS.post), mesh(arm, POLE_COLORS.arm));
  return { group: grp, size: 10 };
};
ASSETS.building = () => {
  const r = rng(Math.floor(Math.random() * 1e9)), h = 6 + Math.floor(r() * 4) * 3.1;
  const pts = [[-5, -4], [5, -4], [5, 4], [-5, 4]];
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const wall = col(pick(r, WALLS)), roof = col(pick(r, ROOFS));
  const body = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).toNonIndexed();
  body.deleteAttribute('uv');
  const n = body.attributes.normal, cs = new Float32Array(n.count * 3);
  for (let k = 0; k < n.count; k++) { const c = n.getY(k) > 0.5 ? roof : wall; cs.set([c.r, c.g, c.b], k * 3); }
  body.setAttribute('color', new THREE.BufferAttribute(cs, 3));
  const geo = mergeGeometries([body, ...buildingDetails(pts, h, wall, roof, r, () => r() < 0.5)].map((g) => (g.index ? g.toNonIndexed() : g)));
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })); m.castShadow = true;
  return { group: m, size: 32 };
};

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#9fb4c4');
const cam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 500);
const ctl = new OrbitControls(cam, renderer.domElement); ctl.target.set(0, 1, 0);
scene.add(new THREE.HemisphereLight('#ffffff', '#8a8a80', 1.1));
const sun = new THREE.DirectionalLight('#fff4e0', 1.6); sun.position.set(10, 20, 8); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 }); scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), lam('#555a60')); floor.receiveShadow = true; scene.add(floor);
scene.add(new THREE.GridHelper(40, 40, '#777', '#666'));

const sel = document.getElementById('sel'), rot = document.getElementById('rot');
for (const k of Object.keys(ASSETS)) sel.add(new Option(k, k));
let cur = null;
function show(name) {
  if (cur) scene.remove(cur);
  const { group, size } = ASSETS[name]();
  cur = new THREE.Group(); cur.add(group); scene.add(cur);
  cam.position.set(size * 0.9, size * 0.5, size * 0.9); ctl.target.set(0, size * 0.18, 0); ctl.update();
  history.replaceState(null, '', '#' + encodeURIComponent(name));
}
sel.addEventListener('change', () => show(sel.value));
const start = decodeURIComponent(location.hash.slice(1));
sel.value = ASSETS[start] ? start : Object.keys(ASSETS)[0];
show(sel.value);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
renderer.setAnimationLoop(() => { if (rot.checked && cur) cur.rotation.y += 0.008; ctl.update(); renderer.render(scene, cam); });
