import * as THREE from 'three';
import { buildWorld, CarSet } from './world.js';
import { Traffic, trafficTypes } from './traffic.js';
import { Pedestrians } from './pedestrians.js';
import { Police } from './police.js';
import { VEHICLES, VEHICLE_BY_ID, makeVehicleModel } from './vehicles.js';
import { setupEnvironment, createPipeline, quality, QUALITY } from './graphics.js';
import { createCar, stepCar, corners, obbOverlap } from './sim.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
setupEnvironment(renderer, scene);
scene.add(new THREE.HemisphereLight('#ffffff', '#8a8068', 0.55));
const sun = new THREE.DirectionalLight('#fff3dc', 1.9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 300 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 700);
const tpCam = new THREE.PerspectiveCamera(62, 1, 0.3, 900); // third-person view behind the car
const pipeline = createPipeline(renderer, scene, camera, sun);
const qBtn = $('qBtn');
qBtn.onclick = () => { quality.value = QUALITY[(QUALITY.indexOf(quality.value) + 1) % 3]; localStorage.setItem('quality', quality.value); qBtn.textContent = quality.value.toUpperCase(); pipeline.apply(); };
qBtn.textContent = quality.value.toUpperCase();
let zoom = 1;
// camera orbit: az = horizontal angle, el = tilt above the ground (radians)
const view = { az: Math.PI / 4, el: 0.74 };
const clampEl = () => (view.el = Math.max(0.35, Math.min(1.5, view.el)));
// one pointer (mouse drag / finger swipe) orbits the camera, two fingers pinch-zoom
const ptrs = new Map();
let pinch = 0;
canvas.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); pinch = 0; });
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  if (ptrs.size === 1) {
    view.az -= (e.clientX - p.x) * 0.008;
    view.el += (e.clientY - p.y) * 0.006;
    clampEl();
  }
  p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) setZoom(zoom * (d / pinch));
    pinch = d;
  }
});
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, (e) => { ptrs.delete(e.pointerId); pinch = 0; });
canvas.addEventListener('dblclick', () => { view.az = Math.PI / 4; view.el = 0.74; });
function fitCams() {
  const w = innerWidth, h = innerHeight;
  const hh = 34 / zoom, ww = hh * (w / h);
  Object.assign(camera, { left: -ww, right: ww, top: hh, bottom: -hh });
  camera.updateProjectionMatrix();
  tpCam.aspect = w / h;
  tpCam.updateProjectionMatrix();
}
function resize() { pipeline.resize(); fitCams(); }
const setZoom = (z) => { zoom = Math.max(0.5, Math.min(2.5, z)); fitCams(); };
addEventListener('resize', resize);
addEventListener('wheel', (e) => setZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9)), { passive: true });
addEventListener('gesturestart', (e) => e.preventDefault()); // iOS Safari: keep pinches for the game, not page zoom

// touch devices get on-screen driving buttons and touch-specific instructions
const isTouch = matchMedia('(pointer: coarse)').matches;
document.body.classList.toggle('touch', isTouch);
$('hint').innerHTML = isTouch
  ? '👆 <b>Swipe</b> to look around · 🤏 <b>Pinch</b> to zoom<br>🎮 <b>Arrow keys</b> at the bottom: ▲ gas · ▼ brake · ◀ ▶ steer'
  : '⌨️ <b>Arrow keys / WASD</b> to drive · <b>Space</b> handbrake<br>🖱️ <b>Drag</b> with the mouse to rotate the camera · <b>Scroll</b> to zoom · <b>Double-click</b> to reset · <b>C</b> switches view';
$('vsub').textContent = isTouch ? 'tap ‹ › to choose' : '← → to choose';
document.querySelector('#wasted p').textContent = isTouch ? 'Tap to continue' : 'Press any key or click to continue';

// ---------- player car model (rebuilt when the vehicle choice changes) ----------
const choice = { id: localStorage.getItem('vehicle') || 'hatch' };
if (!VEHICLE_BY_ID[choice.id] || VEHICLE_BY_ID[choice.id].playable === false) choice.id = 'hatch';
const playerVeh = () => VEHICLE_BY_ID[choice.id];
let player = null;
function makePlayer() {
  if (player) scene.remove(player.group);
  const v = playerVeh();
  player = makeVehicleModel(v, v.colors[0]);
  scene.add(player.group);
}

makePlayer();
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
const TRAFFIC_COUNT = num(ENV.VITE_TRAFFIC_COUNT, 550), MISSION_MIN = num(ENV.VITE_MISSION_MIN, 250), MISSION_MAX = num(ENV.VITE_MISSION_MAX, 500), PED_COUNT = num(ENV.VITE_PEDESTRIAN_COUNT, 1500);
let world, traffic, peds, police, mission, car, state = 'loading', t0 = 0, elapsed = 0;
const input = { throttle: 0, steer: 0, handbrake: false };
const keys = new Set();
const touch = { l: false, r: false, g: false, b: false };
let steerSmooth = 0;
const camTarget = new THREE.Vector3();
const overlay = $('overlay');

let overlayAt = 0;
function showOverlay(title, text, buttons) {
  overlay.classList.remove('hidden');
  document.body.classList.add('menu');
  overlayAt = performance.now();
  overlay.querySelector('h1').textContent = title;
  overlay.querySelector('p').textContent = text;
  $('pick').classList.toggle('on', title === 'Deliver !');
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

// ---------- vehicle carousel on the start screen ----------
const options = VEHICLES.filter((v) => v.playable !== false);
const pvRenderer = new THREE.WebGLRenderer({ canvas: $('pv'), antialias: true, alpha: true });
pvRenderer.setSize(440, 260, false);
const pvScene = new THREE.Scene();
pvScene.add(new THREE.HemisphereLight('#ffffff', '#8a8068', 1.3));
const pvSun = new THREE.DirectionalLight('#fff3dc', 1.6);
pvSun.position.set(4, 8, 5);
pvScene.add(pvSun);
const pvCam = new THREE.PerspectiveCamera(30, 440 / 260, 0.1, 100);
let pvModel = null;
function showPreview() {
  if (pvModel) pvScene.remove(pvModel.group);
  const v = playerVeh();
  pvModel = makeVehicleModel(v, v.colors[0], false);
  pvScene.add(pvModel.group);
  const d = Math.max(v.L * 1.7, v.H * 3.2, 5);
  pvCam.position.set(d * 0.75, d * 0.5, d * 0.75);
  pvCam.lookAt(0, v.H * 0.4, 0);
  $('vname').textContent = v.name;
}
function chooseVehicle(dir) {
  const i = options.findIndex((v) => v.id === choice.id);
  choice.id = options[(i + dir + options.length) % options.length].id;
  localStorage.setItem('vehicle', choice.id);
  makePlayer();
  showPreview();
  startMission(mission);
}
$('prev').onclick = () => chooseVehicle(-1);
$('next').onclick = () => chooseVehicle(1);
showPreview();
(function spin() {
  requestAnimationFrame(spin);
  if (!$('pick').classList.contains('on') || !pvModel) return;
  pvModel.group.rotation.y += 0.012;
  pvRenderer.render(pvScene, pvCam);
})();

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
    if (world.obstacles.hitsStatic(sx, sy, th, playerVeh().L, playerVeh().W)) continue;
    return { sx, sy, th, gx: goal.x, gy: goal.y };
  }
  throw new Error('no mission found');
}

let crashAt = 0;
function showCrash(hit) {
  crashAt = performance.now();
  document.querySelector('#wasted h1').textContent = hit === 'police car' ? 'Busted' : 'Crashed';
  overlay.classList.add('hidden');
  document.body.classList.add('wasted');
}
let wonAt = 0;
function showWon(elapsed) {
  wonAt = performance.now();
  document.querySelector('#delivered p').textContent = `Time: ${elapsed.toFixed(1)} s — Press any key or tap to continue`;
  overlay.classList.add('hidden');
  document.body.classList.add('delivered');
}
// any key / click / tap after the title has appeared goes back to the start screen
const crashSkippable = (e) => state === 'crashed' && !e.repeat && performance.now() - crashAt > 900;
const wonSkippable = (e) => state === 'won' && !e.repeat && performance.now() - wonAt > 900;

function startMission(m) {
  document.body.classList.remove('wasted');
  document.body.classList.remove('delivered');
  mission = m;
  car = createCar(m.sx, m.sy, m.th, playerVeh());
  traffic.clearArea(m.sx, m.sy, 45);
  if (peds) peds.clearArea(m.sx, m.sy, 20);
  police.reset(); // the first police car arrives POLICE.interval seconds into the round
  goalGroup.position.set(m.gx, 0, -m.gy);
  state = 'ready';
  elapsed = 0;
  camTarget.set(m.sx, 0, -m.sy);
  tpInit = false;
  showOverlay('Deliver !', '', [['Start', begin]]);
}
const camMode = { value: localStorage.getItem('camMode') || 'iso' };
const camBtns = [...document.querySelectorAll('#camBox button')];
function setCam(v) {
  camMode.value = v; localStorage.setItem('camMode', v);
  camBtns.forEach((b) => b.classList.toggle('on', b.dataset.m === v));
}
camBtns.forEach((b) => b.addEventListener('click', (e) => { setCam(b.dataset.m); b.blur(); }));
setCam(camMode.value);
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyC' || e.repeat) return;
  const o = ['iso', 'chase', 'third'];
  setCam(o[(o.indexOf(camMode.value) + 1) % o.length]);
});
const begin = () => { if (state === 'ready') { state = 'playing'; t0 = performance.now(); overlay.classList.add('hidden'); document.body.classList.remove('menu'); } };
const newMission = () => startMission(pickMission(Math.random));
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (state === 'crashed') { if (crashSkippable(e)) newMission(); return; }
  if (state === 'won') { if (wonSkippable(e)) newMission(); return; }
  if (state === 'ready' && e.code === 'ArrowLeft') chooseVehicle(-1);
  else if (state === 'ready' && e.code === 'ArrowRight') chooseVehicle(1);
  else if (state === 'ready' && !e.repeat && ['ArrowUp', 'KeyW', 'Enter', 'Space'].includes(e.code)) begin();
  else if (e.code === 'KeyR' || e.code === 'KeyN') newMission();
});
addEventListener('pointerdown', (e) => { if (crashSkippable(e)) newMission(); else if (wonSkippable(e)) newMission(); });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// touch controls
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
let streetLabels = [], places = [];
function buildLabels(map) {
  const best = new Map();
  for (const r of map.roads) {
    if (!r.name) continue;
    let len = 0, bi = 0, bl = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const l = Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]);
      len += l; if (l > bl) { bl = l; bi = i; }
    }
    const b = best.get(r.name + '|' + Math.round(r.pts[0][0] / 400) + Math.round(r.pts[0][1] / 400));
    if (!b || len > b.len) {
      const a = r.pts[bi - 1], c = r.pts[bi];
      best.set(r.name + '|' + Math.round(r.pts[0][0] / 400) + Math.round(r.pts[0][1] / 400), { name: r.name, x: (a[0] + c[0]) / 2, y: (a[1] + c[1]) / 2, len });
    }
  }
  streetLabels = [...best.values()];
  places = map.places || [];
}
function nearestStreet() {
  let best = null, bd = 1e9;
  for (const r of world.map.roads) {
    if (!r.name) continue;
    for (let i = 0; i < r.pts.length; i += 2) {
      const d = Math.hypot(r.pts[i][0] - car.x, r.pts[i][1] - car.y);
      if (d < bd) { bd = d; best = r.name; }
    }
  }
  return bd < 40 ? best : '';
}
function nearestPlace() {
  let best = '', bd = 1e9;
  for (const p of places) {
    const d = Math.hypot(p.p[0] - car.x, p.p[1] - car.y);
    if (d < bd) { bd = d; best = p.name; }
  }
  return best;
}
let locT = 0, loc = '';
function drawLabels(sc) {
  mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.lineJoin = 'round';
  const text = (t, x, y, px, col) => {
    mctx.font = `600 ${px / sc}px sans-serif`;
    mctx.lineWidth = 3 / sc; mctx.strokeStyle = '#000c'; mctx.strokeText(t, x, y);
    mctx.fillStyle = col; mctx.fillText(t, x, y);
  };
  for (const l of streetLabels) {
    const dx = l.x - car.x, dy = -(l.y - car.y);
    if (Math.abs(dx) < 120 && Math.abs(dy) < 120) text(l.name, dx, dy, 9, '#fff');
  }
  for (const p of places) {
    const dx = p.p[0] - car.x, dy = -(p.p[1] - car.y);
    if (Math.hypot(dx, dy) > 130) continue;
    text(p.name, dx, dy, 11, '#ffe08a');
  }
}
function drawMini() {
  const S = mini.width, view = 300, sc = S / view;
  mctx.save();
  mctx.clearRect(0, 0, S, S);
  mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2, 0, 7); mctx.clip();
  mctx.translate(S / 2, S / 2); mctx.rotate(view.az); mctx.scale(sc, sc);
  mctx.drawImage(mapCanvas, -(car.x + 900), -(900 - car.y));
  drawLabels(sc);
  let gx = mission.gx - car.x, gy = -(mission.gy - car.y);
  const gd = Math.hypot(gx, gy), lim = 130;
  if (gd > lim) { gx *= lim / gd; gy *= lim / gd; }
  mctx.fillStyle = '#ffd23c'; mctx.strokeStyle = '#000'; mctx.lineWidth = 1.5;
  mctx.beginPath(); mctx.arc(gx, gy, 8, 0, 7); mctx.fill(); mctx.stroke();
  for (const u of police.units) {
    const px = u.car.x - car.x, py = -(u.car.y - car.y);
    if (Math.hypot(px, py) > 160) continue;
    mctx.fillStyle = police.tone(u);
    mctx.beginPath(); mctx.arc(px, py, 6, 0, 7); mctx.fill(); mctx.stroke();
  }
  mctx.rotate(-car.th);
  mctx.fillStyle = '#ff4a3d';
  mctx.beginPath(); mctx.moveTo(9, 0); mctx.lineTo(-6, 6); mctx.lineTo(-6, -6); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
}

function collide(x, y, th) {
  const cs = corners(x, y, th, car.L, car.W);
  const o = world.obstacles;
  if (o.hitsBuilding(cs)) return 'building';
  if (o.hitsRect(cs)) return 'parked car';
  if (o.hitsTree(th, x, y, car.L, car.W)) return 'tree';
  if (peds && peds.hit(x, y, th, car.L, car.W)) return 'pedestrian';
  if (police.hits(cs, x, y)) return 'police car';
  for (const a of traffic.agents) {
    if (Math.abs(a.x - x) > 6 || Math.abs(a.y - y) > 6) continue;
    if (obbOverlap(cs, corners(a.x, a.y, a.th, a.car.L, a.car.W))) return 'moving car';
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
  police.update(dt, car, state === 'playing');
  if (peds) peds.update(dt, [...traffic.cars, ...police.cars, car], car);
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
      showCrash(hit);
    } else if (Math.hypot(car.x - mission.gx, car.y - mission.gy) < 5) {
      state = 'won';
      showWon(elapsed);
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
  const mode = camMode.value;
  if (mode === 'third') {
    view.az = Math.atan2(-Math.cos(car.th), Math.sin(car.th)); // keeps the minimap rotating with the heading
  } else if (mode === 'chase' && state === 'playing') {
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
  if (mode === 'third') {
    // sit behind and above the car, scaled to its size, and look down the road ahead
    const back = car.L * 0.5 + 5.5, up = 2.4 + car.W * 0.5, fx = Math.cos(car.th), fy = Math.sin(car.th);
    const sm = 1 - Math.exp(-dt * 10);
    tmp.set(car.x - fx * back, up, -(car.y - fy * back));
    if (!tpInit) { tpCam.position.copy(tmp); tpInit = true; } else tpCam.position.lerp(tmp, sm);
    tpLook.lerp(tmp.set(car.x + fx * 8, 1.1, -(car.y + fy * 8)), sm);
    tpCam.lookAt(tpLook);
  }
  const active = mode === 'third' ? tpCam : camera;
  // slow push-in on the wreck while crashed or delivered
  const endAt = state === 'crashed' ? crashAt : wonAt;
  const cz = (state === 'crashed' || state === 'won') ? 1 + 0.8 * (1 - Math.exp(-(now - endAt) / 1800)) : 1;
  for (const c of [camera, tpCam]) if (c.zoom !== cz) { c.zoom = cz; c.updateProjectionMatrix(); }
  sun.target.position.copy(camTarget);
  sun.position.copy(camTarget).add(tmp.set(-60, 110, 50));
  pipeline.render(active);

  // HUD
  const d = Math.hypot(car.x - mission.gx, car.y - mission.gy);
  if ((locT -= 1) < 0) { locT = 20; loc = [nearestStreet(), nearestPlace()].filter(Boolean).join(' · '); }
  $('stats').textContent = loc ? '📍 ' + loc : '';
  $('dist').textContent = `${d.toFixed(0)} m`;
  const p = new THREE.Vector3(mission.gx, 0, -mission.gy).project(active);
  const q = new THREE.Vector3(car.x, 0, -car.y).project(active);
  $('arr').style.transform = `rotate(${Math.atan2(-(p.y - q.y) * innerHeight, (p.x - q.x) * innerWidth)}rad)`;
  drawMini();
}

let tpInit = false;
const tpLook = new THREE.Vector3();

// ---------- boot ----------
(async () => {
  const map = await (await fetch('/map.json')).json();
  await new Promise((r) => setTimeout(r, 30));
  world = buildWorld(map, scene);
  const types = trafficTypes(TRAFFIC_COUNT);
  traffic = new Traffic(world, types, new CarSet(scene, types));
  if (PED_COUNT > 0) peds = new Pedestrians(world, scene, PED_COUNT, traffic.drivers);
  police = new Police(world, scene, traffic);
  prerenderMap(map);
  buildLabels(map);
  pipeline.apply();
  resize();
  newMission();
  console.log('world', world.stats);
  window.__game = { world, traffic, peds, police, get car() { return car; }, get state() { return state; }, scene, camera, renderer };
  requestAnimationFrame(frame);
})();
