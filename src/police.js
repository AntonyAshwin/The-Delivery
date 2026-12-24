// Police chase: a police Innova spawns near the player every POLICE.interval seconds and drives to them over the road graph.
// At every junction a unit takes the turn that is shortest to the player with probability POLICE.correct, otherwise a random
// other road, so it wanders a little but keeps homing in. Close to the player with a clear line of sight it drives straight at them.
// Units use the same car physics as the player and traffic; touching the player is a crash (see collide() in main.js).
import * as THREE from 'three';
import { createCar, stepCar, corners, obbOverlap } from './sim.js';
import { VEHICLE_BY_ID, makeVehicleModel, POLICE_BAR } from './vehicles.js';

export const POLICE = {
  interval: Number(import.meta.env.VITE_POLICE_INTERVAL) || 15, // s between spawns
  max: 5, // units on the map at once; spawning another recalls the one farthest from the player
  correct: 0.6, // chance of taking the shortest road to the player at a junction
  vmax: 15, // m/s cruise
  spawnMin: 70, spawnMax: 130, // spawn distance from the player (m), just off screen
  ram: 35, // drive straight at the player when closer than this and in sight (m)
  lost: 260, // recalled when this far from the player (m)
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CELL = 12; // traffic grid cell size (traffic.js)
// lane point at distance s along edge e; side = +1 own lane, -1 the oncoming lane (overtaking)
// police keep nearer the centre line than traffic, clear of the cars parked along the kerbs
const LANE = 0.7;
const lanePt = (e, s, side) => [e.from.x + e.dx * s - e.dy * e.lane * LANE * side, e.from.y + e.dy * s + e.dx * e.lane * LANE * side];

// light bar pattern per PERIOD: red double flash, then blue double flash
const PERIOD = 0.7;
const flash = (t) => {
  const p = t - Math.floor(t);
  return [p < 0.09 || (p > 0.15 && p < 0.24), (p > 0.5 && p < 0.59) || (p > 0.65 && p < 0.74)];
};

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (v[p] <= val) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() { // returns the key; its value is left in this.top
    const k = this.k, v = this.v, key = k[0];
    this.top = v[0];
    const lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && v[c + 1] < v[c]) c++;
        if (v[c] >= lv) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return key;
  }
}

function haloTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.5)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

export class Police {
  constructor(world, scene, traffic, rand = Math.random) {
    this.world = world; this.scene = scene; this.traffic = traffic; this.r = rand;
    this.veh = VEHICLE_BY_ID.police;
    this.nodes = world.nodes.filter((n) => n.comp === world.mainComp);
    this.idx = new Map(this.nodes.map((n, i) => [n, i]));
    this.inc = this.nodes.map(() => []);
    this.edges = [];
    for (const n of this.nodes) for (const e of n.out) { this.edges.push(e); this.inc[this.idx.get(e.to)].push(e); }
    this.dist = new Float64Array(this.nodes.length); // road distance from each node to the player
    this.seed = new Map(); // edges the player is on -> distance from the edge start to the player
    this.units = [];
    this.pool = [];
    this.stats = { spawned: 0, junctions: 0, correct: 0, wrong: 0 };
    this.time = 0;
    // lit lenses (HDR so they bloom) and additive halos; the dim lenses are part of the car model
    const B = POLICE_BAR;
    this.lensGeo = new THREE.BoxGeometry(B.len * 0.86 + 0.03, B.h + 0.02, B.width * 0.44 + 0.03);
    const tex = haloTexture(), halo = (c) => new THREE.SpriteMaterial({ map: tex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.lights = [
      [B.z, new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 0.35, 0.25) }), halo(new THREE.Color(2.6, 0.12, 0.08))],
      [-B.z, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.3, 16) }), halo(new THREE.Color(0.12, 0.35, 3.4))],
    ];
    this.reset();
  }

  get cars() { return this.units.map((u) => u.car); }

  // remove every unit and restart the spawn clock (new round)
  reset() {
    while (this.units.length) this.remove(0);
    this.clock = 0;
    this.nextAt = POLICE.interval;
    this.fieldT = 0;
  }

  sync() { this.traffic.extra = this.cars; }

  model() {
    if (this.pool.length) return this.pool.pop();
    const m = makeVehicleModel(this.veh, this.veh.colors[0], false);
    m.group.traverse((o) => { if (o.material) o.material.stencilWrite = false; }); // keep the player's x-ray stencil to the player
    m.lit = this.lights.map(([z, mat, hm]) => {
      const g = new THREE.Group();
      g.position.set(POLICE_BAR.x, POLICE_BAR.y, z);
      const s = new THREE.Sprite(hm);
      s.scale.setScalar(1.9);
      g.add(new THREE.Mesh(this.lensGeo, mat), s);
      g.visible = false;
      m.group.add(g);
      return g;
    });
    return m;
  }

  remove(i) {
    const u = this.units[i];
    this.scene.remove(u.m.group);
    this.pool.push(u.m);
    this.units.splice(i, 1);
    this.sync();
  }

  // ---------- routing ----------
  // multi-source Dijkstra on the reversed graph: dist[n] = shortest road distance from node n to the player
  field(px, py) {
    const D = this.dist, h = new Heap();
    D.fill(Infinity);
    this.seed.clear();
    for (const e of this.edges) {
      const rx = px - e.from.x, ry = py - e.from.y;
      const t = clamp(rx * e.dx + ry * e.dy, 0, e.len);
      const perp = Math.hypot(rx - e.dx * t, ry - e.dy * t);
      if (perp > e.w / 2 + 6) continue;
      const v = t + perp;
      this.seed.set(e, v);
      const i = this.idx.get(e.from);
      if (v < D[i]) { D[i] = v; h.push(i, v); }
    }
    if (!h.size) { // off the road network: head for the closest node
      let bi = 0, bd = Infinity;
      this.nodes.forEach((n, i) => { const d = Math.hypot(n.x - px, n.y - py); if (d < bd) { bd = d; bi = i; } });
      D[bi] = bd; h.push(bi, bd);
    }
    while (h.size) {
      const i = h.pop(), d = h.top;
      if (d > D[i]) continue;
      for (const e of this.inc[i]) {
        const j = this.idx.get(e.from), nd = d + e.len;
        if (nd < D[j]) { D[j] = nd; h.push(j, nd); }
      }
    }
  }

  // road distance to the player when leaving a junction along edge o
  cost(o) { return Math.min(this.seed.get(o) ?? Infinity, o.len + this.dist[this.idx.get(o.to)]); }

  // which road to take at the end of edge e
  decide(e) {
    let cand = e.to.out.filter((o) => o.to !== e.from);
    if (!cand.length) cand = e.to.out; // dead end: turn around
    if (cand.length < 2) return cand[0] || null;
    let best = cand[0], bc = this.cost(best);
    for (const o of cand) { const c = this.cost(o); if (c < bc) { bc = c; best = o; } }
    this.stats.junctions++;
    if (this.r() < POLICE.correct) { this.stats.correct++; return best; }
    this.stats.wrong++;
    const other = cand.filter((o) => o !== best);
    return other[Math.floor(this.r() * other.length)];
  }

  // put a unit back on the road graph: the closest edge, preferring ones that run the way it faces
  snap(u) {
    const c = u.car, hx = Math.cos(c.th), hy = Math.sin(c.th);
    let best = null, bs = Infinity;
    for (const e of this.edges) {
      const rx = c.x - e.from.x, ry = c.y - e.from.y;
      if (Math.abs(rx) > e.len + 30 || Math.abs(ry) > e.len + 30) continue;
      const t = clamp(rx * e.dx + ry * e.dy, 0, e.len);
      const sc = Math.hypot(rx - e.dx * t, ry - e.dy * t) + (e.dx * hx + e.dy * hy < 0 ? 8 : 0);
      if (sc < bs) { bs = sc; best = e; }
    }
    if (best) { u.edge = best; u.next = null; u.side = u.sideT = 1; }
  }

  clearLine(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy), th = Math.atan2(dy, dx), obs = this.world.obstacles;
    for (let t = 3; t < d - 3; t += 1.5) if (obs.hitsStatic(x0 + (dx * t) / d, y0 + (dy * t) / d, th, 1.2, 2.0)) return false;
    return true;
  }

  // ---------- spawning ----------
  spawn(player) {
    const { spawnMin: lo, spawnMax: hi } = POLICE, L = this.veh.L, W = this.veh.W, obs = this.world.obstacles;
    const near = this.edges.filter((e) => {
      if (e.len < 10) return false;
      const d = Math.hypot(e.from.x + (e.dx * e.len) / 2 - player.x, e.from.y + (e.dy * e.len) / 2 - player.y);
      return d > lo - e.len / 2 && d < hi + e.len / 2;
    });
    for (let tries = 0; tries < 80 && near.length; tries++) {
      let e = near[Math.floor(this.r() * near.length)], s = 4 + this.r() * (e.len - 8);
      // face the way that is shorter to the player
      const back = e.to.out.find((o) => o.to === e.from);
      if (back && s + this.dist[this.idx.get(e.from)] < e.len - s + this.dist[this.idx.get(e.to)]) { e = back; s = e.len - s; }
      const [x, y] = lanePt(e, s, 1), th = Math.atan2(e.dy, e.dx);
      const d = Math.hypot(x - player.x, y - player.y);
      if (d < lo || d > hi) continue;
      if (obs.hitsStatic(x, y, th, L + 0.6, W + 0.4)) continue;
      if (this.units.some((u) => Math.hypot(u.car.x - x, u.car.y - y) < 15)) continue;
      if (this.units.length >= POLICE.max) {
        let far = 0, fd = -1;
        this.units.forEach((u, i) => { const k = Math.hypot(u.car.x - player.x, u.car.y - player.y); if (k > fd) { fd = k; far = i; } });
        this.remove(far);
      }
      this.traffic.clearArea(x, y, 9);
      const car = createCar(x, y, th, this.veh);
      car.vx = 9;
      const m = this.model();
      this.scene.add(m.group);
      this.units.push({ car, m, edge: e, s, next: null, side: 1, sideT: 1, overT: 0, wait: 0, rev: 0, revSteer: 0, still: 0, stuck: 0, ax: x, ay: y, los: false, losT: 0, ram: false, noRam: 0, phase: this.r(), input: { throttle: 0, steer: 0, handbrake: false } });
      this.stats.spawned++;
      this.sync();
      return true;
    }
    return false;
  }

  // ---------- per frame ----------
  update(dt, player, playing) {
    this.time += dt;
    if (playing) {
      this.clock += dt;
      if ((this.fieldT -= dt) <= 0) { this.field(player.x, player.y); this.fieldT = 0.5; }
      if (this.clock >= this.nextAt) this.nextAt += this.spawn(player) ? POLICE.interval : 1;
    }
    for (const u of this.units) this.drive(u, dt, player, playing);
    // recall units that lost the player or got hopelessly stuck out of sight; a new one comes with the next spawn
    for (let i = this.units.length - 1; i >= 0; i--) {
      const c = this.units[i].car, d = Math.hypot(c.x - player.x, c.y - player.y);
      if (playing && (d > POLICE.lost || (this.units[i].stuck > 12 && d > 50))) this.remove(i);
    }
    for (const u of this.units) {
      const c = u.car, g = u.m.group;
      g.position.set(c.x, 0, -c.y);
      g.rotation.y = c.th;
      u.m.wheels.forEach((w) => (w.rotation.y = c.steer));
      const [r, b] = flash(this.time / PERIOD + u.phase);
      u.m.lit[0].visible = r;
      u.m.lit[1].visible = b;
    }
  }

  // red or blue, for the minimap dot
  tone(u) { return (this.time / PERIOD + u.phase) % 1 < 0.5 ? '#ff3b3b' : '#3d7bff'; }

  // does the rectangle `cs` (player corners) touch a police car? Slightly inflated so stopping at contact counts.
  hits(cs, x, y) {
    for (const u of this.units) {
      const o = u.car;
      if (Math.abs(o.x - x) > 7 || Math.abs(o.y - y) > 7) continue;
      if (obbOverlap(cs, corners(o.x, o.y, o.th, o.L + 0.2, o.W + 0.2))) return true;
    }
    return false;
  }

  // vehicles that can block a unit: traffic around it and the other units (agents[k] is the traffic agent of out[k], or null)
  others(u, out, agents) {
    out.length = agents.length = 0;
    const c = u.car, g = this.traffic.grid, ag = this.traffic.agents;
    const cx = Math.floor(c.x / CELL), cy = Math.floor(c.y / CELL);
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      const l = g.get((cx + i) * 100003 + cy + j);
      if (l) for (const k of l) { out.push(ag[k].car); agents.push(ag[k]); }
    }
    for (const o of this.units) if (o !== u) { out.push(o.car); agents.push(null); }
    return out;
  }

  drive(u, dt, player, playing) {
    const c = u.car, veh = this.veh, obs = this.world.obstacles;
    const cs = Math.cos(c.th), sn = Math.sin(c.th), sp = Math.max(c.vx, 0);

    // close to the player, nearly straight ahead and nothing in between: go straight for them
    // (hysteresis so it doesn't flicker on and off; backs off for a while if it got wedged doing it)
    const pdx = player.x - c.x, pdy = player.y - c.y, pd = Math.hypot(pdx, pdy), R = POLICE.ram + (u.ram ? 10 : 0);
    if ((u.losT -= dt) <= 0) { u.losT = 0.2; u.los = pd < R && this.clearLine(c.x, c.y, player.x, player.y); }
    if (u.noRam > 0) u.noRam -= dt;
    const wasRam = u.ram;
    u.ram = playing && u.noRam <= 0 && u.los && pd < R && Math.abs(Math.atan2(-pdx * sn + pdy * cs, pdx * cs + pdy * sn)) < (u.ram ? 1.0 : 0.5);
    if (wasRam && !u.ram) this.snap(u);

    // progress along the route; the road at the next junction is chosen once, 30 m before it
    let e = u.edge;
    if (!u.ram) {
      for (let k = 0; k < 4; k++) {
        u.s = (c.x - e.from.x) * e.dx + (c.y - e.from.y) * e.dy;
        if (!u.next && e.len - u.s < 30) u.next = this.decide(e);
        if (u.s < e.len || !u.next) break;
        u.edge = e = u.next;
        u.next = null;
      }
      const off = -(c.x - e.from.x) * e.dy + (c.y - e.from.y) * e.dx;
      if (u.s < -6 || u.s > e.len + 8 || Math.abs(off) > e.w / 2 + 4) { this.snap(u); e = u.edge; u.s = (c.x - e.from.x) * e.dx + (c.y - e.from.y) * e.dy; }
    }
    const remain = e.len - u.s;
    const turning = u.next && (Math.abs(u.next.dx * e.dy - u.next.dy * e.dx) > 0.35 || u.next.dx * e.dx + u.next.dy * e.dy < 0);

    // vehicles ahead: the nearest one in our path, and whether the other lane is free for overtaking
    const otherLat = -(1 + LANE) * e.lane * u.side;
    let bF = 99, bV = 0, bL = 0, bK = -1, otherBusy = false, besideOther = false;
    const list = this.others(u, this._o || (this._o = []), this._a || (this._a = []));
    for (let k = 0; k < list.length; k++) {
      const o = list[k], ddx = o.x - c.x, ddy = o.y - c.y;
      const fwd = ddx * cs + ddy * sn, lat = -ddx * sn + ddy * cs;
      if (fwd > 0 && fwd < 26 && Math.abs(lat) < (veh.W + o.W) / 2 + 0.35 && fwd < bF) { bF = fwd; bV = o.vx * Math.cos(o.th - c.th); bL = o.L; bK = k; }
    }
    for (let k = 0; k < list.length; k++) {
      const o = list[k], ddx = o.x - c.x, ddy = o.y - c.y;
      const fwd = ddx * cs + ddy * sn, lat = -ddx * sn + ddy * cs;
      if (fwd < -12 || fwd > 50 || Math.abs(lat - otherLat) > 2.1) continue;
      if (fwd > -veh.L - 2 && fwd < 6) besideOther = true;
      if (k !== bK && fwd > -6) otherBusy = true; // the car being passed doesn't count, even if it sticks out into the other lane
    }
    if (bF < 12 && bV < 0.5) u.wait += dt; else u.wait = 0;

    // stuck out of the player's sight (in a jam, or nose to nose with a car that is waiting for us): the traffic around gives way
    if (playing && u.stuck > 2.5) {
      for (let k = 0; k < list.length; k++) {
        const a = this._a[k], o = list[k];
        if (!a || Math.hypot(o.x - c.x, o.y - c.y) > (c.L + o.L) / 2 + 4 || Math.hypot(o.x - player.x, o.y - player.y) < 60) continue;
        this.traffic.place(a, player, 70);
        u.stuck = 0;
      }
    }

    // target point: lane ahead (pure pursuit), or the player
    u.side += clamp(u.sideT - u.side, -dt * 1.3, dt * 1.3);
    let tx, ty;
    if (u.ram) {
      const lead = Math.min(pd / Math.max(sp, 6), 0.8), pc = Math.cos(player.th), ps = Math.sin(player.th);
      tx = player.x + (player.vx * pc - player.vy * ps) * lead;
      ty = player.y + (player.vx * ps + player.vy * pc) * lead;
    } else {
      const sT = Math.max(u.s, 0) + 4 + 0.45 * sp;
      [tx, ty] = sT > e.len && u.next && remain < 3 ? lanePt(u.next, sT - e.len, u.side) : lanePt(e, Math.min(sT, e.len), u.side);
    }
    const dx = tx - c.x, dy = ty - c.y;
    const alpha = Math.atan2(-dx * sn + dy * cs, Math.max(dx * cs + dy * sn, 0.01));
    const dist = Math.max(Math.hypot(dx, dy), 1);
    const delta = Math.atan2(2 * veh.wb * Math.sin(alpha), dist);
    const steer = clamp(delta / (veh.maxSteer / (1 + (sp / 14) ** 2)), -1, 1);

    // target speed: cruise, slow for corners and for turns at the next junction, follow whatever is ahead
    const kappa = Math.abs((2 * Math.sin(alpha)) / dist);
    let target = Math.min(POLICE.vmax, Math.max(u.ram ? 6 : 4, Math.sqrt(4 / Math.max(kappa, 1e-3))));
    if (!u.ram && turning) target = Math.min(target, Math.sqrt(25 + 8 * Math.max(0, remain - 4)));
    const free = target;
    if (bF < 99) target = Math.min(target, Math.max(0, bV) + Math.max(0, bF - (veh.L + bL) / 2 - 1.8) * 1.1);
    if (u.sideT < 0 && bF - (veh.L + bL) / 2 > 0.4) target = Math.max(target, Math.min(free, 3)); // pulling out from behind it
    u.dbg = { bF: +bF.toFixed(1), bV: +bV.toFixed(1), free: +free.toFixed(1), target: +target.toFixed(1), otherBusy, wait: +u.wait.toFixed(1), rev: +u.rev.toFixed(1), still: +u.still.toFixed(1), e: [e.from.id, e.to.id, +e.len.toFixed(1), +u.s.toFixed(1)], nextTo: u.next && u.next.to.id };

    // overtake a slower or stopped vehicle through the oncoming lane when it is clear; return once past it
    if (u.sideT > 0) {
      const slower = bV < free - 3 && remain > 25 && !turning;
      if (playing && !u.ram && e.lane > 0 && bF < 18 && !otherBusy && (slower || u.wait > 1)) { u.sideT = -1; u.overT = 0; }
    } else {
      u.overT += dt;
      if ((u.overT > 1 && !besideOther) || u.overT > 7 || (bF < 25 && bV < -0.5) || (turning && remain < 12)) u.sideT = 1;
    }

    // controls; wedged against something: back up with opposite lock (three-point turn)
    const inp = u.input;
    inp.handbrake = false;
    inp.steer = steer;
    if (u.rev > 0) {
      u.rev -= dt;
      inp.throttle = c.vx > 0.4 ? -1 : -0.8;
      inp.steer = u.revSteer;
    } else if (!playing) {
      inp.throttle = c.vx > 0.3 ? -1 : 0;
      inp.handbrake = c.vx < 0.5;
    } else if (c.vx > target) inp.throttle = c.vx > 0.4 ? -clamp((c.vx - target) * 0.5, 0, 1) : 0;
    else inp.throttle = clamp((target - c.vx) * 0.7, 0, 1);
    u.still = playing && u.rev <= 0 && target > 2 && Math.abs(c.vx) < 0.4 ? u.still + dt : 0;
    if (u.still > 1.2) { u.rev = 1.2; u.revSteer = -Math.sign(steer || 1); u.still = 0; if (u.ram) u.noRam = 4; }
    // time without real progress (backing and filling on the spot counts as stuck)
    if (!playing || Math.hypot(c.x - u.ax, c.y - u.ay) > 4) { u.ax = c.x; u.ay = c.y; u.stuck = 0; } else u.stuck += dt;

    const px = c.x, py = c.y, pth = c.th;
    stepCar(c, inp, dt);

    // static obstacles stop the car where it touches
    if (obs.hitsStatic(c.x, c.y, c.th, c.L, c.W)) {
      let lo = 0, hi = 1;
      for (let k = 0; k < 8; k++) {
        const m = (lo + hi) / 2;
        if (obs.hitsStatic(px + (c.x - px) * m, py + (c.y - py) * m, pth + (c.th - pth) * m, c.L, c.W)) hi = m; else lo = m;
      }
      const cs9 = corners(c.x, c.y, c.th, c.L, c.W);
      u.blk = { k: 'static', b: obs.hitsBuilding(cs9), r: obs.hitsRect(cs9), t: obs.hitsTree(c.th, c.x, c.y, c.L, c.W), lo: +lo.toFixed(3), prevHit: obs.hitsStatic(px, py, pth, c.L, c.W), mv: [+(c.x - px).toFixed(3), +(c.y - py).toFixed(3), +(c.th - pth).toFixed(3)] };
      // turning would swing the car into it (e.g. the tail into a parked car): slide on without turning instead
      if (lo < 0.5 && !obs.hitsStatic(c.x, c.y, pth, c.L, c.W)) { c.th = pth; c.vx *= 0.8; c.w = 0; }
      else { c.x = px + (c.x - px) * lo; c.y = py + (c.y - py) * lo; c.th = pth + (c.th - pth) * lo; c.vx *= 0.2; c.vy = c.w = 0; }
    } else u.blk = null;
    // never drive through traffic or other units
    const now = corners(c.x, c.y, c.th, c.L, c.W);
    for (const o of list) {
      if (Math.hypot(o.x - c.x, o.y - c.y) > (c.L + o.L) / 2 + 0.5) continue;
      const oc = corners(o.x, o.y, o.th, o.L, o.W);
      if (!obbOverlap(now, oc) || obbOverlap(corners(px, py, pth, c.L, c.W), oc)) continue;
      u.blk = { k: 'car', o: [+o.x.toFixed(1), +o.y.toFixed(1), +o.th.toFixed(2), o.L, o.W], unit: this.units.some((q) => q.car === o) };
      c.x = px; c.y = py; c.th = pth;
      c.vx *= 0.1; c.vy = c.w = 0;
      break;
    }
    // the player: drive up to the point of contact, main.js turns the contact into a crash
    if (playing && Math.hypot(player.x - c.x, player.y - c.y) < 8) {
      const pc = corners(player.x, player.y, player.th, player.L, player.W);
      if (obbOverlap(corners(c.x, c.y, c.th, c.L, c.W), pc) && !obbOverlap(corners(px, py, pth, c.L, c.W), pc)) {
        let lo = 0, hi = 1;
        for (let k = 0; k < 8; k++) {
          const m = (lo + hi) / 2;
          if (obbOverlap(corners(px + (c.x - px) * m, py + (c.y - py) * m, pth + (c.th - pth) * m, c.L, c.W), pc)) hi = m; else lo = m;
        }
        c.x = px + (c.x - px) * lo; c.y = py + (c.y - py) * lo; c.th = pth + (c.th - pth) * lo;
        c.vx *= 0.3; c.vy = c.w = 0;
      }
    }
  }
}
