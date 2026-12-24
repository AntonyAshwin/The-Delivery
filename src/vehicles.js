// Vehicle catalogue: Indian road traffic. Each type has real-world dimensions, a low-poly model (src/assets/vehicles/) and its own physics.
// Local frame: x = forward, y = up, z = left/right. L/W are the collision rectangle (m).
import * as THREE from 'three';
import { weather } from './graphics.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BASE_PHYSICS } from './sim.js';
import { col, tint, RUBBER } from './assets/geo.js';
import { carShape } from './assets/vehicles/car.js';
import { vanShape } from './assets/vehicles/van.js';
import { busShape } from './assets/vehicles/bus.js';
import { truckShape } from './assets/vehicles/truck.js';
import { autoShape } from './assets/vehicles/auto.js';
import { bikeShape } from './assets/vehicles/bike.js';

// Number plates, front and back: commercial vehicles (taxi, auto, tempo, bus, pickup, ambulance) carry yellow plates, private ones white; text is black.
const COMMERCIAL = new Set(['taxi', 'auto', 'tempo', 'bus', 'truck', 'ambulance']);
const PLATE_AT = { // [front x, rear x, front y, rear y, width]
  auto: [1.03, -1.32, 0.7, 0.62, 0.34], bike: [0.9, null, 0.62, 0, 0.18], bike2: [0.9, null, 0.62, 0, 0.18], bike3: [0.9, null, 0.62, 0, 0.18], parkedbike: [0.9, null, 0.62, 0, 0.18],
  bus: [null, null, 0.5, 0.5, 0.5], truck: [null, null, 0.45, 0.85, 0.5], van: [null, null, 0.35, 0.35, 0.5], tempo: [null, null, 0.35, 0.35, 0.5], ambulance: [null, null, 0.35, 0.35, 0.5],
};
function addPlates(t, v) {
  const [fx, rx, fy, ry, w] = PLATE_AT[v.id] || [null, null, 0.38, 0.38, 0.5];
  const plate = col(COMMERCIAL.has(v.id) ? '#f2c200' : '#f4f4ee'), ink = col('#111111');
  const side = (x, y, dir) => {
    t.db(0.03, w * 0.28, w, x, y, 0, plate);
    t.db(0.012, w * 0.14, w * 0.78, x + dir * 0.02, y, 0, ink);
  };
  side(fx ?? v.L / 2 + 0.01, fy, 1);
  if (!v.id.startsWith('bike') && v.id !== 'parkedbike') side(rx ?? -v.L / 2 - 0.01, ry, -1);
}

// ---------- catalogue ----------
// roof light bar of the police car (local frame): base sits on the roof (y 1.75), lens centres at (x, y, ±z)
export const POLICE_BAR = { x: -0.25, y: 1.9, z: 0.33, len: 0.34, width: 1.34, h: 0.14 };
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
  mk('bike2', 'Motorcycle (2 riders)', { playable: false, L: 1.9, W: 0.7, H: 1.7, mass: 230, power: 9, wb: 1.3, maxSteer: 0.55, speed: 1.0, wTraffic: 0.05, wParked: 0, colors: ['#1d1f22', '#a82a2a', '#2f4e86', '#c9ccd1', '#6b6f76'], shape: () => bikeShape({ wb: 1.3, pillion: 1 }) }),
  mk('bike3', 'Motorcycle (3 riders)', { playable: false, L: 1.9, W: 0.7, H: 1.7, mass: 260, power: 9, wb: 1.3, maxSteer: 0.55, speed: 0.95, wTraffic: 0.02, wParked: 0, colors: ['#1d1f22', '#a82a2a', '#2f4e86', '#c9ccd1'], shape: () => bikeShape({ wb: 1.3, pillion: 2 }) }),
  // parked two-wheelers along the kerb: same model, no rider
  mk('parkedbike', 'Parked Motorcycle', { playable: false, L: 1.9, W: 0.7, H: 1.35, mass: 160, power: 9, wb: 1.3, maxSteer: 0.55, speed: 1, wTraffic: 0, wParked: 0, colors: ['#1d1f22', '#a82a2a', '#2f4e86', '#c9ccd1', '#6b6f76', '#e9b42c'], shape: () => bikeShape({ wb: 1.3, rider: false }) }),
  mk('taxi', 'Taxi', { L: 4.0, W: 1.7, H: 1.55, mass: 1050, power: 66, wb: 2.45, maxSteer: 0.58, speed: 1.0, wTraffic: 0.03, wParked: 0.03, colors: ['#f2f2f0'], shape: () => { const t = carShape({ L: 4.0, W: 1.7, H: 1.5, belt: 0.95, cab: [-0.95, -0.75, 0.35, 0.95], wb: 2.45, r: 0.3 }); t.db(0.4, 0.14, 0.2, -0.2, 1.57, 0, col('#e8e8e0')); return t; } }),
  mk('ambulance', 'Ambulance', { L: 5.2, W: 1.9, H: 2.3, mass: 2500, power: 90, wb: 3.2, maxSteer: 0.5, speed: 1.0, wTraffic: 0.005, wParked: 0.003, colors: ['#f2f2f0'], shape: () => { const t = vanShape({ L: 5.2, W: 1.9, H: 2.3, belt: 1.0, cab: [-2.6, -2.55, 1.55, 2.15], wb: 3.2, r: 0.35 }); const red = col('#c0222a'); t.db(2.2, 0.14, 1.94, -0.6, 1.1, 0, red).db(0.3, 0.14, 0.5, 0.2, 2.37, 0, red); return t; } }),
  // police Innova: same body, blue/red side stripes and a roof light bar (lenses flashed by src/police.js)
  mk('police', 'Police Innova', { L: 4.6, W: 1.8, H: 1.75, mass: 1550, power: 110, wb: 2.75, maxSteer: 0.52, speed: 1.0, wTraffic: 0, wParked: 0, playable: false, colors: ['#f2f2f0'], shape: () => {
    const t = carShape({ L: 4.6, W: 1.8, H: 1.75, belt: 0.95, cab: [-2.15, -2.05, 0.8, 1.45], wb: 2.75, r: 0.33 });
    t.db(4.3, 0.16, 1.83, 0, 0.62, 0, col('#1f3f8f')).db(4.3, 0.05, 1.83, 0, 0.51, 0, col('#c0222a'));
    const B = POLICE_BAR;
    t.db(B.len + 0.06, 0.08, B.width + 0.04, B.x, B.y - B.h / 2 - 0.04, 0, col('#26282c'));
    for (const [z, c] of [[B.z, '#5a1014'], [-B.z, '#10225a']]) t.db(B.len * 0.86, B.h, B.width * 0.44, B.x, B.y, z, col(c));
    return t;
  } }),
];
for (const v of VEHICLES) { const base = v.shape; v.shape = () => { const t = base(); addPlates(t, v); return t; }; }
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

// alloy rim and hub on both faces of a wheel
const RIM = col('#aeb2b8'), HUB = col('#4a4d52');
const rimGeos = (w) => [
  tint(new THREE.CylinderGeometry(w.r * 0.62, w.r * 0.62, w.w + 0.05, 10).rotateX(Math.PI / 2).translate(w.x, w.r, w.z), RIM),
  tint(new THREE.CylinderGeometry(w.r * 0.2, w.r * 0.2, w.w + 0.09, 8).rotateX(Math.PI / 2).translate(w.x, w.r, w.z), HUB),
];
const cache = new Map();
// merged geometries for one type: paint (takes the instance colour), dark (vertex colours: glass, lights, tyres), wheel defs
export function vehicleGeometry(v) {
  if (cache.has(v.id)) return cache.get(v.id);
  const t = v.shape();
  const wheelGeos = t.wheels.flatMap((w) => [
    tint(new THREE.CylinderGeometry(w.r, w.r, w.w, 10).rotateX(Math.PI / 2).translate(w.x, w.r, w.z), RUBBER),
    ...rimGeos(w),
  ]);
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
  const paint = new THREE.Mesh(geo.paint, weather(new THREE.MeshPhysicalMaterial({ color: paintColor, roughness: 0.28, metalness: 0.55, clearcoat: 0.8, clearcoatRoughness: 0.08 }), { grain: 0.05, patch: 0.06, grime: 0.22, scale: 5 }));
  const dark = geo.darkNoWheels ? new THREE.Mesh(geo.darkNoWheels, weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }), { grain: 0.18, patch: 0.05, grime: 0.2, scale: 4 })) : null;
  paint.geometry = geo.paint;
  // paint geometry carries white vertex colours, so a plain material colour tints it
  const parts = [paint, dark].filter(Boolean);
  parts.forEach((m) => { m.castShadow = true; g.add(m); });
  const wheelMat = weather(new THREE.MeshStandardMaterial({ color: RUBBER, roughness: 0.95 }), { grain: 0.35, scale: 6 });
  const rimMat = new THREE.MeshStandardMaterial({ color: RIM, metalness: 0.9, roughness: 0.3 }), hubMat = new THREE.MeshStandardMaterial({ color: HUB });
  // visible car pixels write stencil 1; the x-ray only draws where the car is hidden behind something
  for (const m of [paint, dark, { material: wheelMat }, { material: rimMat }, { material: hubMat }]) if (m) Object.assign(m.material, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  const pivots = [];
  for (const w of geo.wheels) {
    const piv = new THREE.Group();
    piv.position.set(w.x, w.r, w.z);
    piv.add(new THREE.Mesh(new THREE.CylinderGeometry(w.r, w.r, w.w, 12).rotateX(Math.PI / 2), wheelMat));
    for (const [rr, ww, mt] of [[0.62, 0.05, rimMat], [0.2, 0.09, hubMat]]) piv.add(new THREE.Mesh(new THREE.CylinderGeometry(w.r * rr, w.r * rr, w.w + ww, 10).rotateX(Math.PI / 2), mt));
    g.add(piv);
    if (w.front) pivots.push(piv);
  }
  const xray = new THREE.MeshBasicMaterial({ color: '#ff6a5e', transparent: true, opacity: 0.55, depthFunc: THREE.GreaterDepth, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
  if (withXray) for (const geom of [geo.paint, geo.darkNoWheels].filter(Boolean)) { const m = new THREE.Mesh(geom, xray); m.renderOrder = 10; g.add(m); }
  return { group: g, wheels: pivots };
}
