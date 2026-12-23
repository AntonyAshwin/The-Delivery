// Vehicle catalogue: Indian road traffic. Each type has real-world dimensions, a low-poly model and its own physics.
// Local frame: x = forward, y = up, z = left/right. L/W are the collision rectangle (m).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BASE_PHYSICS } from './sim.js';

const col = (hex) => new THREE.Color(hex);
const WHITE = col('#ffffff'), GLASS = col('#27323c'), RUBBER = col('#141414'), TRIM = col('#2a2a2c');
const HEAD = col('#fff3b8'), TAIL = col('#b01818');

function tint(g, c) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const box = (sx, sy, sz, cx, cy, cz, c) => tint(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz), c);
// side-profile polygon [[x,y]...] extruded across the width
const prism = (pts, width, c, cz = 0) => {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: width, bevelEnabled: false });
  g.translate(0, 0, -width / 2 + cz);
  return tint(g, c);
};

class Parts {
  constructor() { this.paint = []; this.dark = []; this.wheels = []; }
  p(g) { this.paint.push(tint(g, WHITE)); return this; }
  pb(sx, sy, sz, cx, cy, cz) { this.paint.push(box(sx, sy, sz, cx, cy, cz, WHITE)); return this; }
  d(g) { this.dark.push(g); return this; }
  db(sx, sy, sz, cx, cy, cz, c = TRIM) { this.dark.push(box(sx, sy, sz, cx, cy, cz, c)); return this; }
  wheel(x, z, r, w = 0.22, front = false) { this.wheels.push({ x, z, r, w, front }); return this; }
}

// generic passenger car: lower body + tapered glass cabin + roof slab
function carShape(o) {
  const { L, W, H, belt, clr = 0.2, cab: [rb, rr, fr, fb], wb, r = 0.3, rails = false } = o;
  const hb = L / 2, t = new Parts();
  t.pb(L, belt - clr, W, 0, (clr + belt) / 2, 0);
  t.d(prism([[rb, belt], [rr, H - 0.08], [fr, H - 0.08], [fb, belt]], W * 0.9, GLASS));
  t.pb(fr - rr + 0.04, 0.08, W * 0.92, (fr + rr) / 2, H - 0.04, 0);
  t.db(0.14, 0.26, W * 0.98, hb - 0.05, clr + 0.15, 0).db(0.14, 0.26, W * 0.98, -hb + 0.05, clr + 0.15, 0);
  for (const s of [1, -1]) {
    t.db(0.06, 0.14, 0.34, hb + 0.005, belt - 0.12, s * W * 0.32, HEAD);
    t.db(0.06, 0.14, 0.34, -hb - 0.005, belt - 0.12, s * W * 0.32, TAIL);
  }
  if (rails) for (const s of [1, -1]) t.db(fr - rr, 0.05, 0.05, (fr + rr) / 2, H + 0.03, s * W * 0.38);
  const fx = hb - (L - wb) * 0.42, rx = -hb + (L - wb) * 0.58, z = W / 2 - 0.12;
  t.wheel(fx, z, r, 0.22, true).wheel(fx, -z, r, 0.22, true).wheel(rx, z, r).wheel(rx, -z, r);
  return t;
}

function vanShape(o) {
  const { L, W, H, belt, cab: [rb, rr, fr, fb], wb, r = 0.3, window = true } = o;
  const hb = L / 2, t = new Parts();
  t.pb(L, belt - 0.2, W, 0, (belt + 0.2) / 2, 0);
  t.paint.push(prism([[rb, belt], [rr, H], [fr, H], [fb, belt]], W, WHITE));
  if (window) {
    t.d(box(fr - rr - 0.3, 0.55, W + 0.02, (fr + rr) / 2 - 0.1, belt + 0.45, 0, GLASS));
    t.d(box(0.05, 0.6, W * 0.8, (fr + fb) / 2 + 0.02, belt + 0.5, 0, GLASS));
  }
  t.db(0.14, 0.26, W * 0.98, hb - 0.05, 0.35, 0).db(0.14, 0.26, W * 0.98, -hb + 0.05, 0.35, 0);
  for (const s of [1, -1]) { t.db(0.06, 0.16, 0.3, hb + 0.005, belt - 0.15, s * W * 0.32, HEAD); t.db(0.06, 0.16, 0.3, -hb - 0.005, belt - 0.15, s * W * 0.32, TAIL); }
  const fx = hb - (L - wb) * 0.3, rx = -hb + (L - wb) * 0.7, z = W / 2 - 0.12;
  t.wheel(fx, z, r, 0.22, true).wheel(fx, -z, r, 0.22, true).wheel(rx, z, r).wheel(rx, -z, r);
  return t;
}

function busShape(o) {
  const { L, W, H, wb, r = 0.5 } = o, hb = L / 2, t = new Parts();
  t.pb(L, 0.95, W, 0, 0.7, 0);
  t.pb(L - 0.1, H - 2.45, W - 0.04, 0, H - (H - 2.45) / 2, 0);
  t.d(box(L - 0.6, 1.4, W + 0.03, -0.1, 1.7, 0, GLASS));
  t.d(box(0.06, 1.3, W - 0.3, hb + 0.01, 1.75, 0, GLASS));
  t.db(0.14, 0.3, W, hb - 0.05, 0.5, 0).db(0.14, 0.3, W, -hb + 0.05, 0.5, 0);
  for (const s of [1, -1]) { t.db(0.06, 0.2, 0.4, hb + 0.01, 0.95, s * W * 0.34, HEAD); t.db(0.06, 0.2, 0.4, -hb - 0.01, 1.0, s * W * 0.34, TAIL); }
  t.db(0.5, 0.18, 1.2, 0.5, H + 0.09, 0, col('#d8d8d4')); // roof AC unit
  const fx = hb - 1.6, rx = fx - wb, z = W / 2 - 0.15;
  t.wheel(fx, z, r, 0.3, true).wheel(fx, -z, r, 0.3, true).wheel(rx, z, r, 0.3).wheel(rx, -z, r, 0.3);
  return t;
}

function truckShape(o) {
  const { L, W, H = 1.85, wb, r = 0.32 } = o, hb = L / 2, t = new Parts();
  t.pb(L, 0.15, W, 0, 0.55, 0); // chassis deck
  t.p(prism([[hb - 1.35, 0.6], [hb - 1.35, 1.35], [hb - 1.0, H], [hb - 0.1, H], [hb, 1.3], [hb, 0.6]], W, WHITE));
  t.d(prism([[hb - 1.3, 1.3], [hb - 1.0, H - 0.1], [hb - 0.15, H - 0.1], [hb - 0.05, 1.3]], W * 0.92, GLASS));
  t.pb(L - 1.5, 0.55, 0.06, -0.7, 0.9, W / 2 - 0.03).pb(L - 1.5, 0.55, 0.06, -0.7, 0.9, -W / 2 + 0.03).pb(0.06, 0.55, W, -hb + 0.03, 0.9, 0);
  t.db(0.12, 0.22, W, hb - 0.04, 0.45, 0);
  for (const s of [1, -1]) { t.db(0.06, 0.14, 0.28, hb + 0.005, 0.85, s * W * 0.3, HEAD); t.db(0.06, 0.14, 0.2, -hb - 0.005, 0.7, s * W * 0.4, TAIL); }
  const fx = hb - 0.85, rx = fx - wb, z = W / 2 - 0.08;
  t.wheel(fx, z, r, 0.2, true).wheel(fx, -z, r, 0.2, true).wheel(rx, z, r).wheel(rx, -z, r);
  return t;
}

function autoShape(o) {
  const t = new Parts(), canvas = col('#1b1b1d'), seat = col('#2c2c30');
  t.db(2.3, 0.1, 1.0, -0.05, 0.38, 0, canvas); // chassis
  t.pb(1.55, 0.5, 1.3, -0.45, 0.65, 0); // passenger body below the seat
  t.pb(0.1, 1.0, 1.3, -1.25, 0.95, 0); // rear panel
  t.db(0.55, 0.22, 1.15, -0.8, 0.98, 0, seat); // seat
  t.db(0.1, 0.5, 1.15, -1.12, 1.3, 0, seat); // seat back
  for (const z of [0.6, -0.6]) { t.db(0.06, 0.75, 0.06, 0.2, 1.35, z, canvas); t.db(0.06, 0.75, 0.06, -1.2, 1.35, z, canvas); } // roof posts
  t.db(1.6, 0.07, 1.34, -0.5, 1.75, 0, canvas); // canvas roof
  t.pb(0.9, 0.55, 0.8, 0.55, 0.7, 0); // nose / front body
  t.d(box(0.05, 0.55, 1.1, 0.25, 1.28, 0, GLASS)); // windscreen
  t.db(0.06, 0.06, 0.6, 0.58, 1.05, 0, canvas); // handlebar
  t.db(0.05, 0.14, 0.2, 1.01, 0.85, 0, HEAD).db(0.05, 0.1, 0.2, -1.31, 0.9, 0, TAIL);
  t.wheel(0.95, 0, 0.26, 0.14, true).wheel(-0.85, 0.62, 0.26, 0.14).wheel(-0.85, -0.62, 0.26, 0.14);
  return t;
}

// box between two points (limbs, forks)
function limb(p, q, th, c) {
  const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q), d = b.clone().sub(a);
  const g = new THREE.BoxGeometry(d.length(), th, th);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()));
  g.translate(...a.add(b).multiplyScalar(0.5).toArray());
  return tint(g, c);
}

function bikeShape(o) {
  const { wb, rider = true } = o, t = new Parts();
  const metal = col('#1c1c1e'), shirt = col('#3b6fa0'), pants = col('#2f3340'), skin = col('#b9825a'), helmet = col('#d9d4c8');
  t.db(0.6, 0.28, 0.24, -0.05, 0.45, 0, metal); // engine
  t.pb(0.55, 0.2, 0.26, 0.28, 0.82, 0); // tank
  t.pb(0.7, 0.14, 0.22, -0.55, 0.66, 0); // tail section, reaches the tail light
  t.db(0.7, 0.1, 0.27, -0.2, 0.78, 0, col('#26262a')); // seat
  t.db(0.75, 0.05, 0.16, -0.3, 0.36, 0.0, metal); // swingarm
  t.db(0.6, 0.07, 0.07, -0.5, 0.33, 0.17, metal); // exhaust
  t.db(0.05, 0.12, 0.18, -0.91, 0.66, 0, TAIL); // tail light, on the tail section
  for (const z of [0.09, -0.09]) t.d(limb([0.6, 1.0, z], [wb / 2, 0.3, z], 0.05, metal)); // fork legs
  t.pb(0.4, 0.05, 0.14, wb / 2, 0.6, 0); // front mudguard
  t.db(0.08, 0.06, 0.62, 0.58, 1.04, 0, metal); // handlebar
  t.db(0.12, 0.17, 0.2, 0.7, 0.98, 0, HEAD); // headlight
  // finer detail: rear fender and number plate, mirrors, footrests, chain guard, brake disc, kickstand
  t.pb(0.5, 0.04, 0.17, -0.72, 0.5, 0);
  t.db(0.03, 0.12, 0.2, -0.93, 0.5, 0, col('#e8e4d0'));
  for (const s of [1, -1]) {
    t.d(limb([0.6, 1.06, s * 0.3], [0.5, 1.32, s * 0.36], 0.025, metal)); // mirror stalk
    t.db(0.05, 0.08, 0.14, 0.5, 1.34, s * 0.36, metal); // mirror
    t.db(0.18, 0.03, 0.08, 0.05, 0.3, s * 0.17, metal); // footrest
  }
  t.db(0.7, 0.03, 0.04, -0.3, 0.3, -0.12, metal); // chain guard
  t.db(0.03, 0.2, 0.2, wb / 2, 0.3, 0.07, col('#8a8d92')); // front brake disc
  t.d(limb([-0.1, 0.4, 0.14], [0.0, 0.06, 0.3], 0.03, metal)); // kickstand
  if (rider) {
    // rider: torso leaning forward, arms to the grips, thighs and shins to the footrests
    t.d(tint(new THREE.BoxGeometry(0.28, 0.58, 0.36).rotateZ(-0.35).translate(-0.12, 1.2, 0), shirt));
    t.d(tint(new THREE.IcosahedronGeometry(0.17, 1).translate(0.06, 1.62, 0), helmet));
  }
  for (const s of rider ? [1, -1] : []) {
    t.d(limb([-0.02, 1.4, s * 0.19], [0.58, 1.05, s * 0.29], 0.1, shirt)); // arm to the handlebar
    t.d(tint(new THREE.IcosahedronGeometry(0.06, 0).translate(0.58, 1.05, s * 0.29), skin)); // hand
    t.d(limb([-0.25, 0.88, s * 0.14], [0.22, 0.78, s * 0.2], 0.14, pants)); // thigh
    t.d(limb([0.22, 0.78, s * 0.2], [0.05, 0.36, s * 0.2], 0.11, pants)); // shin
  }
  t.wheel(wb / 2, 0, 0.3, 0.12, true).wheel(-wb / 2, 0, 0.3, 0.12);
  return t;
}

// ---------- catalogue ----------
// mass kg, power kW, maxSteer rad, wb wheelbase m, speed = AI cruise factor, w = traffic / parked weight
const mk = (id, name, o) => ({ id, name, ...o });
export const VEHICLES = [
  mk('smallhatch', 'Maruti Alto', { L: 3.5, W: 1.5, H: 1.52, mass: 800, power: 38, wb: 2.4, maxSteer: 0.62, speed: 0.95, wTraffic: 0.07, wParked: 0.1, colors: ['#f2f2f0', '#c9ccd1', '#a82a2a', '#2f4e86', '#6b6f76', '#e9b42c'], shape: () => carShape({ L: 3.5, W: 1.5, H: 1.52, belt: 0.95, cab: [-1.2, -1.1, 0.35, 0.85], wb: 2.4, r: 0.27 }) }),
  mk('hatch', 'Maruti Swift', { L: 3.85, W: 1.7, H: 1.52, mass: 1000, power: 62, wb: 2.45, maxSteer: 0.6, speed: 1.05, wTraffic: 0.17, wParked: 0.22, colors: ['#f2f2f0', '#f2f2f0', '#c9ccd1', '#6b6f76', '#1d1f22', '#a82a2a', '#2f4e86', '#e8801f'], shape: () => carShape({ L: 3.85, W: 1.7, H: 1.52, belt: 0.95, cab: [-1.45, -1.3, 0.3, 0.95], wb: 2.45, r: 0.3 }) }),
  mk('sedan', 'Maruti Dzire', { L: 4.0, W: 1.7, H: 1.5, mass: 1050, power: 66, wb: 2.45, maxSteer: 0.58, speed: 1.05, wTraffic: 0.12, wParked: 0.16, colors: ['#f2f2f0', '#f2f2f0', '#c9ccd1', '#6b6f76', '#1d1f22', '#a82a2a', '#cdbfa0'], shape: () => carShape({ L: 4.0, W: 1.7, H: 1.5, belt: 0.95, cab: [-0.95, -0.75, 0.35, 0.95], wb: 2.45, r: 0.3 }) }),
  mk('midsedan', 'Honda City', { L: 4.55, W: 1.75, H: 1.48, mass: 1200, power: 90, wb: 2.6, maxSteer: 0.55, speed: 1.1, wTraffic: 0.05, wParked: 0.05, colors: ['#f2f2f0', '#c9ccd1', '#1d1f22', '#6b6f76', '#2f4e86', '#a82a2a'], shape: () => carShape({ L: 4.55, W: 1.75, H: 1.48, belt: 0.95, cab: [-1.1, -0.85, 0.45, 1.15], wb: 2.6, r: 0.31 }) }),
  mk('compactsuv', 'Tata Nexon', { L: 3.95, W: 1.8, H: 1.62, mass: 1250, power: 85, wb: 2.5, maxSteer: 0.56, speed: 1.1, wTraffic: 0.14, wParked: 0.15, colors: ['#f2f2f0', '#f2f2f0', '#c9ccd1', '#6b6f76', '#1d1f22', '#a82a2a', '#2f4e86', '#2f7a4d'], shape: () => carShape({ L: 3.95, W: 1.8, H: 1.62, belt: 1.0, clr: 0.2, cab: [-1.7, -1.55, 0.4, 1.0], wb: 2.5, r: 0.33, rails: true }) }),
  mk('suv', 'Hyundai Creta', { L: 4.5, W: 1.85, H: 1.7, mass: 1550, power: 105, wb: 2.7, maxSteer: 0.52, speed: 1.1, wTraffic: 0.09, wParked: 0.1, colors: ['#f2f2f0', '#1d1f22', '#1d1f22', '#6b6f76', '#c9ccd1', '#a82a2a', '#2f4e86'], shape: () => carShape({ L: 4.5, W: 1.85, H: 1.7, belt: 1.05, clr: 0.22, cab: [-2.0, -1.85, 0.5, 1.15], wb: 2.7, r: 0.35, rails: true }) }),
  mk('mpv', 'Toyota Innova', { L: 4.6, W: 1.8, H: 1.75, mass: 1550, power: 95, wb: 2.75, maxSteer: 0.52, speed: 1.0, wTraffic: 0.06, wParked: 0.07, colors: ['#f2f2f0', '#f2f2f0', '#c9ccd1', '#6b6f76', '#a82a2a'], shape: () => carShape({ L: 4.6, W: 1.8, H: 1.75, belt: 0.95, cab: [-2.15, -2.05, 0.8, 1.45], wb: 2.75, r: 0.33 }) }),
  mk('van', 'Maruti Eeco', { L: 3.7, W: 1.5, H: 1.8, mass: 900, power: 40, wb: 2.35, maxSteer: 0.6, speed: 0.9, wTraffic: 0.04, wParked: 0.05, colors: ['#f2f2f0', '#f2f2f0', '#c9ccd1', '#2f4e86'], shape: () => vanShape({ L: 3.7, W: 1.5, H: 1.8, belt: 0.9, cab: [-1.85, -1.8, 1.15, 1.6], wb: 2.35, r: 0.28 }) }),
  mk('tempo', 'Force Traveller', { L: 5.5, W: 1.95, H: 2.35, mass: 2800, power: 100, wb: 3.4, maxSteer: 0.48, speed: 0.95, wTraffic: 0.02, wParked: 0.01, colors: ['#f2f2f0', '#f2f2f0', '#c9ccd1', '#e8e0cc'], shape: () => vanShape({ L: 5.5, W: 1.95, H: 2.35, belt: 1.0, cab: [-2.75, -2.7, 1.65, 2.25], wb: 3.4, r: 0.36 }) }),
  mk('bus', 'BMTC Bus', { L: 11.5, W: 2.5, H: 3.2, mass: 11000, power: 150, wb: 5.9, maxSteer: 0.42, speed: 0.85, wTraffic: 0.015, wParked: 0.003, playable: false, colors: ['#2f5fa8', '#2f5fa8', '#e9e9e4'], shape: () => busShape({ L: 11.5, W: 2.5, H: 3.2, wb: 5.9 }) }),
  mk('truck', 'Mahindra Bolero Pickup', { L: 5.0, W: 1.7, H: 1.9, mass: 1900, power: 62, wb: 3.0, maxSteer: 0.55, speed: 0.9, wTraffic: 0.03, wParked: 0.03, colors: ['#f2f2f0', '#e9e9e4', '#2f4e86', '#a82a2a', '#e8c040'], shape: () => truckShape({ L: 5.0, W: 1.7, H: 1.9, wb: 3.0 }) }),
  mk('auto', 'Auto Rickshaw', { L: 2.6, W: 1.35, H: 1.8, mass: 450, power: 9, wb: 2.0, maxSteer: 0.75, tune: { power: 16000, gearForce: [2300, 1900, 1500, 1200, 1000], vmax: 14, Iz: 380 }, speed: 0.8, wTraffic: 0.09, wParked: 0, colors: ['#e9b42c', '#e9b42c', '#3f8f4a', '#c9a227'], shape: () => autoShape({ L: 2.6, W: 1.35, wb: 2.0 }) }),
  mk('bike', 'Motorcycle', { L: 1.9, W: 0.7, H: 1.7, mass: 160, power: 9, wb: 1.3, maxSteer: 0.55, speed: 1.05, wTraffic: 0.1, wParked: 0, colors: ['#1d1f22', '#a82a2a', '#2f4e86', '#c9ccd1', '#6b6f76', '#e9b42c'], shape: () => bikeShape({ wb: 1.3 }) }),
  // parked two-wheelers along the kerb: same model, no rider
  mk('parkedbike', 'Parked Motorcycle', { playable: false, L: 1.9, W: 0.7, H: 1.35, mass: 160, power: 9, wb: 1.3, maxSteer: 0.55, speed: 1, wTraffic: 0, wParked: 0, colors: ['#1d1f22', '#a82a2a', '#2f4e86', '#c9ccd1', '#6b6f76', '#e9b42c'], shape: () => bikeShape({ wb: 1.3, rider: false }) }),
  mk('taxi', 'Taxi', { L: 4.0, W: 1.7, H: 1.55, mass: 1050, power: 66, wb: 2.45, maxSteer: 0.58, speed: 1.0, wTraffic: 0.03, wParked: 0.03, colors: ['#e9b42c'], shape: () => { const t = carShape({ L: 4.0, W: 1.7, H: 1.5, belt: 0.95, cab: [-0.95, -0.75, 0.35, 0.95], wb: 2.45, r: 0.3 }); t.db(0.4, 0.14, 0.2, -0.2, 1.57, 0, col('#e8e8e0')); return t; } }),
  mk('ambulance', 'Ambulance', { L: 5.2, W: 1.9, H: 2.3, mass: 2500, power: 90, wb: 3.2, maxSteer: 0.5, speed: 1.0, wTraffic: 0.005, wParked: 0.003, colors: ['#f2f2f0'], shape: () => { const t = vanShape({ L: 5.2, W: 1.9, H: 2.3, belt: 1.0, cab: [-2.6, -2.55, 1.55, 2.15], wb: 3.2, r: 0.35 }); const red = col('#c0222a'); t.db(2.2, 0.14, 1.94, -0.6, 1.1, 0, red).db(0.3, 0.14, 0.5, 0.2, 2.37, 0, red); return t; } }),
];
export const VEHICLE_BY_ID = Object.fromEntries(VEHICLES.map((v) => [v.id, v]));

// physics derived from the shared base model, scaled by mass and power
for (const v of VEHICLES) {
  const B = BASE_PHYSICS, k = v.mass / 1250, s = (v.power * 1000) / B.power;
  v.phys = {
    ...B, m: v.mass, a: v.wb * 0.46, b: v.wb * 0.54,
    Iz: 0.83 * v.mass * (v.L * v.L + v.W * v.W) / 12, h: 0.37 * Math.min(v.H, 2.2),
    Cf: B.Cf * k, Cr: B.Cr * k, power: v.power * 1000,
    gearForce: B.gearForce.map((f) => f * s), brake: B.brake * k,
    reverse: 2600 * k, drag: 0.9 * (v.W * v.H) / (1.75 * 1.5), maxSteer: v.maxSteer,
  };
  Object.assign(v.phys, v.tune);
}

export function pickWeighted(rand, key) {
  const list = VEHICLES.filter((v) => v[key] > 0);
  let tot = 0;
  for (const v of list) tot += v[key];
  let p = rand() * tot;
  for (const v of list) if ((p -= v[key]) <= 0) return v;
  return list[list.length - 1];
}

const cache = new Map();
// merged geometries for one type: paint (takes the instance colour), dark (vertex colours: glass, lights, tyres), wheel defs
export function vehicleGeometry(v) {
  if (cache.has(v.id)) return cache.get(v.id);
  const t = v.shape();
  const wheelGeos = t.wheels.map((w) => tint(new THREE.CylinderGeometry(w.r, w.r, w.w, 10).rotateX(Math.PI / 2).translate(w.x, w.r, w.z), RUBBER));
  const out = {
    paint: mergeGeometries(t.paint),
    dark: mergeGeometries([...t.dark, ...wheelGeos]),
    darkNoWheels: t.dark.length ? mergeGeometries(t.dark) : null,
    wheels: t.wheels,
  };
  cache.set(v.id, out);
  return out;
}

// full model for the player: body, steerable front wheels and an x-ray silhouette that shows through buildings
export function makeVehicleModel(v, colorHex, withXray = true) {
  const geo = vehicleGeometry(v);
  const g = new THREE.Group();
  const paintColor = v.colors.length === 1 ? v.colors[0] : colorHex;
  const paint = new THREE.Mesh(geo.paint, new THREE.MeshLambertMaterial({ color: paintColor, vertexColors: false }));
  const dark = geo.darkNoWheels ? new THREE.Mesh(geo.darkNoWheels, new THREE.MeshLambertMaterial({ vertexColors: true })) : null;
  paint.geometry = geo.paint;
  // paint geometry carries white vertex colours, so a plain material colour tints it
  const parts = [paint, dark].filter(Boolean);
  parts.forEach((m) => { m.castShadow = true; g.add(m); });
  const wheelMat = new THREE.MeshLambertMaterial({ color: RUBBER });
  // visible car pixels write stencil 1; the x-ray only draws where the car is hidden behind something
  for (const m of [paint, dark, { material: wheelMat }]) if (m) Object.assign(m.material, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  const pivots = [];
  for (const w of geo.wheels) {
    const piv = new THREE.Group();
    piv.position.set(w.x, w.r, w.z);
    piv.add(new THREE.Mesh(new THREE.CylinderGeometry(w.r, w.r, w.w, 12).rotateX(Math.PI / 2), wheelMat));
    g.add(piv);
    if (w.front) pivots.push(piv);
  }
  const xray = new THREE.MeshBasicMaterial({ color: '#ff6a5e', transparent: true, opacity: 0.55, depthFunc: THREE.GreaterDepth, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
  if (withXray) for (const geom of [geo.paint, geo.darkNoWheels].filter(Boolean)) { const m = new THREE.Mesh(geom, xray); m.renderOrder = 10; g.add(m); }
  return { group: g, wheels: pivots };
}
