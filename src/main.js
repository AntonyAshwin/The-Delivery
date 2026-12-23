import * as THREE from 'three';
import { buildWorld, CarSet, rng } from './world.js';
import { Traffic } from './traffic.js';
import { createCar, stepCar, corners, obbOverlap, CAR } from './sim.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#cdd9e0');
scene.add(new THREE.HemisphereLight('#ffffff', '#8a8068', 1.0));
const sun = new THREE.DirectionalLight('#fff3dc', 1.9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 300 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 700);
let zoom = 1;
// camera orbit: az = horizontal angle, el = tilt above the ground (radians)
const view = { az: Math.PI / 4, el: 0.74 };
const clampEl = () => (view.el = Math.max(0.35, Math.min(1.5, view.el)));
let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  view.az -= (e.clientX - drag.x) * 0.008;
  view.el += (e.clientY - drag.y) * 0.006;
  clampEl();
  drag = { x: e.clientX, y: e.clientY };
});
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => (drag = null));
canvas.addEventListener('dblclick', () => { view.az = Math.PI / 4; view.el = 0.74; });
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  const hh = 34 / zoom, ww = hh * (w / h);
  Object.assign(camera, { left: -ww, right: ww, top: hh, bottom: -hh });
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
addEventListener('wheel', (e) => { zoom = Math.max(0.5, Math.min(2.5, zoom * (e.deltaY < 0 ? 1.1 : 0.9))); resize(); }, { passive: true });

// ---------- player car model ----------
function makePlayer() {
  const g = new THREE.Group();
  const bodyG = new THREE.BoxGeometry(CAR.L, 0.75, CAR.W).translate(0, 0.6, 0);
  const roofG = new THREE.BoxGeometry(1.8, 0.08, CAR.W - 0.3).translate(-0.3, 1.64, 0);
  const glassG = new THREE.BoxGeometry(2.0, 0.6, CAR.W - 0.2).translate(-0.3, 1.3, 0);
  const red = new THREE.MeshLambertMaterial({ color: '#d12f2b' });
  const glass = new THREE.MeshLambertMaterial({ color: '#27323c' });
  const parts = [new THREE.Mesh(bodyG, red), new THREE.Mesh(roofG, red), new THREE.Mesh(glassG, glass)];
  parts.forEach((m) => { m.castShadow = true; g.add(m); });
  const wheelG = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12).rotateX(Math.PI / 2);
  const wm = new THREE.MeshLambertMaterial({ color: '#111' });
  const wheels = [];
  for (const [x, z, front] of [[1.3, 0.8, 1], [1.3, -0.8, 1], [-1.3, 0.8, 0], [-1.3, -0.8, 0]]) {
    const piv = new THREE.Group();
    piv.position.set(x, 0.33, z);
    piv.add(new THREE.Mesh(wheelG, wm));
    g.add(piv);
    if (front) wheels.push(piv);
  }
  const lamp = new THREE.MeshBasicMaterial({ color: '#fff7c2' });
  for (const z of [0.6, -0.6]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.3), lamp); l.position.set(CAR.L / 2 + 0.01, 0.75, z); g.add(l); }
  // silhouette that stays visible when a building hides the car
  const xray = new THREE.MeshBasicMaterial({ color: '#ff6a5e', transparent: true, opacity: 0.55, depthFunc: THREE.GreaterDepth, depthWrite: false });
  for (const geo of [bodyG, roofG, glassG]) { const m = new THREE.Mesh(geo, xray); m.renderOrder = 10; g.add(m); }
  scene.add(g);
  return { group: g, wheels };
}
const player = makePlayer();
const lean = { roll: 0, pitch: 0 };

// ---------- goal marker ----------
const goalGroup = new THREE.Group();
const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd23c' });
const ring = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.3, 8, 40).rotateX(Math.PI / 2), ringMat);
ring.position.y = 0.3;
const beam = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 40, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd23c', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
beam.position.y = 20;
goalGroup.add(ring, beam);
scene.add(goalGroup);

// ---------- state ----------
const ENV = import.meta.env;
const num = (v, d) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
const TRAFFIC_COUNT = num(ENV.VITE_TRAFFIC_COUNT, 550), MISSION_MIN = num(ENV.VITE_MISSION_MIN, 250), MISSION_MAX = num(ENV.VITE_MISSION_MAX, 500);
let world, traffic, mission, car, state = 'loading', t0 = 0, elapsed = 0;
const input = { throttle: 0, steer: 0, handbrake: false };
const keys = new Set();
const touch = { l: false, r: false, g: false, b: false };
let steerSmooth = 0;
const camTarget = new THREE.Vector3();
const overlay = $('overlay');

function showOverlay(title, text, buttons) {
  overlay.classList.remove('hidden');
  overlay.querySelector('h1').textContent = title;
  overlay.querySelector('p').textContent = text;
  const b = overlay.querySelector('.btns');
  b.innerHTML = '';
  for (const [label, fn, alt] of buttons) {
    const el = document.createElement('button');
    el.className = 'b' + (alt ? ' alt' : '');
    el.textContent = label;
    el.onclick = fn;
    b.appendChild(el);
  }
}

function pickMission(rand) {
  const cands = world.nodes.filter((n) => n.comp === world.mainComp && n.out.length && Math.hypot(n.x, n.y) < MISSION_MAX);
  for (let tries = 0; tries < 400; tries++) {
    const s = cands[Math.floor(rand() * cands.length)];
    const e = s.out[Math.floor(rand() * s.out.length)];
    if (e.len < 14) continue;
    const dist = MISSION_MIN + rand() * (MISSION_MAX - MISSION_MIN);
    const gs = cands.filter((n) => Math.abs(Math.hypot(n.x - s.x, n.y - s.y) - dist) < 60);
    if (!gs.length) continue;
    const goal = gs[Math.floor(rand() * gs.length)];
    const sx = s.x + e.dx * 7 - e.dy * e.lane, sy = s.y + e.dy * 7 + e.dx * e.lane;
    const th = Math.atan2(e.dy, e.dx);
    if (world.obstacles.hitsStatic(sx, sy, th)) continue;
    return { sx, sy, th, gx: goal.x, gy: goal.y };
  }
  throw new Error('no mission found');
}

function startMission(m) {
  mission = m;
  car = createCar(m.sx, m.sy, m.th);
  traffic.clearArea(m.sx, m.sy, 45);
  goalGroup.position.set(m.gx, 0, -m.gy);
  state = 'ready';
  elapsed = 0;
  camTarget.set(m.sx, 0, -m.sy);
  showOverlay('Reach the yellow ring', 'Drive to the ring without touching any building, tree, parked or moving car — one hit and it\'s over.\n\n↑/W gas · ↓/S brake & reverse · ←→/A D steer · Space handbrake · scroll to zoom\nCamera: drag (mouse/finger) or Q/E rotate · F/V tilt (up to top-down) · double-click resets', [['Start', begin]]);
}
$('chase').addEventListener('change', (e) => e.target.blur());
const begin = () => { if (state === 'ready') { state = 'playing'; t0 = performance.now(); overlay.classList.add('hidden'); } };
const newMission = () => startMission(pickMission(Math.random));
const retry = () => startMission(mission);
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (state === 'ready' && ['ArrowUp', 'KeyW', 'Enter', 'Space'].includes(e.code)) begin();
  else if (e.code === 'KeyR') retry();
  else if (e.code === 'KeyN') newMission();
  else if (e.code === 'Enter' && (state === 'crashed' || state === 'won')) (state === 'won' ? newMission : retry)();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// touch controls
if (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) $('touch').classList.add('on');
for (const [id, k] of [['tl', 'l'], ['tr', 'r'], ['tg', 'g'], ['tb', 'b']]) {
  const el = $(id);
  const set = (v) => (e) => { e.preventDefault(); touch[k] = v; el.classList.toggle('on', v); if (v && state === 'ready') begin(); };
  el.addEventListener('pointerdown', set(true));
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, set(false));
}

function readInput(dt) {
  const k = (c) => keys.has(c);
  input.throttle = (k('ArrowUp') || k('KeyW') || touch.g ? 1 : 0) - (k('ArrowDown') || k('KeyS') || touch.b ? 1 : 0);
  const want = (k('ArrowLeft') || k('KeyA') || touch.l ? 1 : 0) - (k('ArrowRight') || k('KeyD') || touch.r ? 1 : 0);
  const rate = want === 0 || Math.sign(want) !== Math.sign(steerSmooth) ? 8 : 4;
  steerSmooth += Math.max(-rate * dt, Math.min(rate * dt, want - steerSmooth));
  input.steer = steerSmooth;
  input.handbrake = k('Space');
}

// ---------- minimap ----------
const mini = $('mini'), mctx = mini.getContext('2d');
let mapCanvas;
function prerenderMap(map) {
  mapCanvas = document.createElement('canvas');
  mapCanvas.width = mapCanvas.height = 1800;
  const c = mapCanvas.getContext('2d');
  c.fillStyle = '#3a3d42'; c.fillRect(0, 0, 1800, 1800);
  const X = (x) => x + 900, Y = (y) => 900 - y;
  c.fillStyle = '#5b5f66';
  for (const b of map.buildings) { c.beginPath(); b.pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)))); c.closePath(); c.fill(); }
  c.fillStyle = '#3f6b3a';
  for (const g of map.green) { c.beginPath(); g.pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)))); c.closePath(); c.fill(); }
  c.strokeStyle = '#d8d8d0'; c.lineCap = 'round'; c.lineJoin = 'round';
  for (const r of map.roads) { c.lineWidth = r.w * 0.9; c.beginPath(); r.pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)))); c.stroke(); }
}
function drawMini() {
  const S = mini.width, view = 300, sc = S / view;
  mctx.save();
  mctx.clearRect(0, 0, S, S);
  mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2, 0, 7); mctx.clip();
  mctx.translate(S / 2, S / 2); mctx.rotate(view.az); mctx.scale(sc, sc);
  mctx.drawImage(mapCanvas, -(car.x + 900), -(900 - car.y));
  let gx = mission.gx - car.x, gy = -(mission.gy - car.y);
  const gd = Math.hypot(gx, gy), lim = 130;
  if (gd > lim) { gx *= lim / gd; gy *= lim / gd; }
  mctx.fillStyle = '#ffd23c'; mctx.strokeStyle = '#000'; mctx.lineWidth = 1.5;
  mctx.beginPath(); mctx.arc(gx, gy, 8, 0, 7); mctx.fill(); mctx.stroke();
  mctx.rotate(-car.th);
  mctx.fillStyle = '#ff4a3d';
  mctx.beginPath(); mctx.moveTo(9, 0); mctx.lineTo(-6, 6); mctx.lineTo(-6, -6); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
}

function collide(x, y, th) {
  const cs = corners(x, y, th);
  const o = world.obstacles;
  if (o.hitsBuilding(cs)) return 'building';
  if (o.hitsRect(cs)) return 'parked car';
  if (o.hitsTree(th, x, y)) return 'tree';
  for (const a of traffic.agents) {
    if (Math.abs(a.x - x) > 6 || Math.abs(a.y - y) > 6) continue;
    if (obbOverlap(cs, corners(a.x, a.y, a.th))) return 'moving car';
  }
  return null;
}

// ---------- main loop ----------
const tmp = new THREE.Vector3();
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state === 'loading') return;

  traffic.update(dt, car);
  if (state === 'playing') {
    readInput(dt);
    const prev = { x: car.x, y: car.y, th: car.th };
    stepCar(car, input, dt);
    elapsed = (now - t0) / 1000;
    let hit = collide(car.x, car.y, car.th);
    if (hit) {
      // stop at the point of contact instead of inside the obstacle
      let lo = 0, hi = 1;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        if (collide(prev.x + (car.x - prev.x) * mid, prev.y + (car.y - prev.y) * mid, prev.th + (car.th - prev.th) * mid)) hi = mid; else lo = mid;
      }
      car.x = prev.x + (car.x - prev.x) * lo; car.y = prev.y + (car.y - prev.y) * lo; car.th = prev.th + (car.th - prev.th) * lo;
      car.vx = car.vy = car.w = 0;
    }
    if (hit) {
      state = 'crashed';
      window.__lastHit = { hit, x: car.x, y: car.y, th: car.th, vx: car.vx };
      showOverlay('💥 Crashed!', `You hit a ${hit} after ${elapsed.toFixed(1)} s. Instant fail.`, [['Retry this route', retry], ['New random route', newMission, true]]);
    } else if (Math.hypot(car.x - mission.gx, car.y - mission.gy) < 5) {
      state = 'won';
      showOverlay('🏁 You made it!', `Time: ${elapsed.toFixed(1)} s`, [['New random route', newMission], ['Replay this route', retry, true]]);
    }
  }

  player.group.position.set(car.x, 0, -car.y);
  player.group.rotation.order = 'YXZ';
  player.group.rotation.y = car.th;
  lean.roll += (Math.max(-0.12, Math.min(0.12, car.ay * 0.012)) - lean.roll) * Math.min(1, dt * 8);
  lean.pitch += (Math.max(-0.07, Math.min(0.07, car.ax * 0.012)) - lean.pitch) * Math.min(1, dt * 8);
  player.group.rotation.x = lean.roll;
  player.group.rotation.z = lean.pitch;
  player.wheels.forEach((w) => (w.rotation.y = car.steer));
  const pulse = 1 + Math.sin(now / 250) * 0.06;
  ring.scale.set(pulse, 1, pulse);

  // camera follows the car with a slight look-ahead
  tmp.set(car.x + Math.cos(car.th) * car.vx * 0.5, 0, -(car.y + Math.sin(car.th) * car.vx * 0.5));
  camTarget.lerp(tmp, 1 - Math.exp(-dt * 4));
  if (keys.has('KeyQ')) view.az += dt * 1.6;
  if (keys.has('KeyE')) view.az -= dt * 1.6;
  if (keys.has('KeyF')) view.el += dt * 1.0;
  if (keys.has('KeyV')) view.el -= dt * 1.0;
  if ($('chase').checked && state === 'playing') {
    // swing the camera behind the car's heading (shortest angular path)
    const want = Math.atan2(-Math.cos(car.th), Math.sin(car.th));
    let diff = want - view.az;
    diff -= Math.PI * 2 * Math.round(diff / (Math.PI * 2));
    view.az += diff * (1 - Math.exp(-dt * 3));
    view.el += (0.8 - view.el) * (1 - Math.exp(-dt * 3));
  }
  clampEl();
  const D = 190;
  camera.position.copy(camTarget).add(tmp.set(Math.sin(view.az) * Math.cos(view.el) * D, Math.sin(view.el) * D, Math.cos(view.az) * Math.cos(view.el) * D));
  camera.lookAt(camTarget);
  sun.target.position.copy(camTarget);
  sun.position.copy(camTarget).add(tmp.set(-60, 110, 50));
  renderer.render(scene, camera);

  // HUD
  const d = Math.hypot(car.x - mission.gx, car.y - mission.gy);
  $('stats').innerHTML = `${Math.abs(car.vx * 3.6).toFixed(0)} km/h<br><small>⏱ ${elapsed.toFixed(1)} s</small>`;
  $('dist').textContent = `${d.toFixed(0)} m`;
  const p = new THREE.Vector3(mission.gx, 0, -mission.gy).project(camera);
  const q = new THREE.Vector3(car.x, 0, -car.y).project(camera);
  $('arr').style.transform = `rotate(${Math.atan2(-(p.y - q.y) * innerHeight, (p.x - q.x) * innerWidth)}rad)`;
  drawMini();
}

// ---------- boot ----------
(async () => {
  const map = await (await fetch('/map.json')).json();
  await new Promise((r) => setTimeout(r, 30));
  world = buildWorld(map, scene);
  const trafficSet = new CarSet(scene, TRAFFIC_COUNT, ['#f2f2f0', '#c9ccd1', '#6b6f76', '#1d1f22', '#a82a2a', '#2f4e86', '#cdbfa0', '#e9b42c', '#f2f2f0'], rng(3));
  traffic = new Traffic(world, TRAFFIC_COUNT, trafficSet);
  prerenderMap(map);
  resize();
  newMission();
  console.log('world', world.stats);
  window.__game = { world, traffic, get car() { return car; }, get state() { return state; }, scene, camera, renderer };
  requestAnimationFrame(frame);
})();
