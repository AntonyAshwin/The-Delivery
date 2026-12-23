import * as THREE from 'three';
import { rng } from './world.js';

const SHIRTS = ['#c0392b', '#2f6fa8', '#e8e0cf', '#3f8f4a', '#e3b92a', '#7a4a9a', '#d9604f', '#1d1f22', '#e8801f', '#5a6a8a', '#f2c6c0', '#8a2f2a'];
const PANTS = ['#2f3340', '#1d1f22', '#4a4338', '#3b4a63', '#6b6f76', '#e8e0cf'];
const HAIR = ['#1a1412', '#2a1d16', '#3a2a20', '#111111', '#6b6b6b'];
export const EXTRA_MAX = 250;
const SKIN = ['#8d5a3c', '#a8714c', '#6f452c', '#c08a60', '#b9825a'];
const NARROW = 9; // most lanes here are ~8 m: narrow, no pavement // roads narrower than this have no real pavement: people walk on the street itself
const FOOT = 0.5; // footprint (m) used against buildings, parked vehicles, trees and poles
const SIM_RADIUS = 140; // pedestrians farther than this from the player are frozen (off screen anyway)
const CELL = 12;

const tc = (h) => new THREE.Color(h);
const pick = (r, a) => a[Math.floor(r() * a.length)];

export class Pedestrians {
  constructor(world, scene, count, extras = []) {
    this.world = world;
    this.obs = world.obstacles;
    this.r = rng(8128);
    this.edges = world.nodes.filter((n) => n.comp === world.mainComp).flatMap((n) => n.out).filter((e) => e.len >= 6);
    this.list = [];
    this.grid = new Map();
    this.m = new THREE.Matrix4();
    this.lm = new THREE.Matrix4();
    this.rz = new THREE.Matrix4();

    // extras: drivers who stepped out of their cars (owned by Traffic), drawn with the same meshes
    this.extras = extras;
    const cap = count + EXTRA_MAX;
    const torso = new THREE.BoxGeometry(0.2, 0.56, 0.34).translate(0, 1.1, 0);
    const head = new THREE.SphereGeometry(0.11, 8, 6).translate(0, 1.5, 0);
    const hair = new THREE.SphereGeometry(0.115, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(-0.01, 1.51, 0);
    const leg = new THREE.BoxGeometry(0.14, 0.82, 0.14).translate(0, -0.41, 0); // pivot at the hip
    const shoe = new THREE.BoxGeometry(0.26, 0.08, 0.15).translate(0.05, -0.78, 0);
    const arm = new THREE.BoxGeometry(0.09, 0.3, 0.09).translate(0, -0.15, 0); // pivot at the shoulder
    const hand = new THREE.BoxGeometry(0.08, 0.3, 0.08).translate(0, -0.45, 0);
    const mat = () => new THREE.MeshLambertMaterial();
    this.parts = {
      torso: new THREE.InstancedMesh(torso, mat(), cap),
      head: new THREE.InstancedMesh(head, mat(), cap),
      hair: new THREE.InstancedMesh(hair, mat(), cap),
      legL: new THREE.InstancedMesh(leg, mat(), cap),
      legR: new THREE.InstancedMesh(leg, mat(), cap),
      shoeL: new THREE.InstancedMesh(shoe, mat(), cap),
      shoeR: new THREE.InstancedMesh(shoe, mat(), cap),
      armL: new THREE.InstancedMesh(arm, mat(), cap),
      armR: new THREE.InstancedMesh(arm, mat(), cap),
      handL: new THREE.InstancedMesh(hand, mat(), cap),
      handR: new THREE.InstancedMesh(hand, mat(), cap),
    };
    this.parts.torso.castShadow = true;
    for (const m of Object.values(this.parts)) { m.frustumCulled = false; scene.add(m); }

    for (let i = 0; i < cap; i++) {
      const p = i >= count ? null : {
        x: 0, y: 0, th: 0, vx: 0, vy: 0, speed: 0.9 + this.r() * 0.7, phase: this.r() * 6.28,
        side: this.r() < 0.5 ? 1 : -1, mag: this.r() < 0.04 ? 0.1 + this.r() * 0.25 : 0.6 + this.r() * 0.3, // 4% stroll down the middle, the rest keep to the sides stuck: 0, hold: false, flee: false,
      };
      if (p) { this.place(p, null); this.list.push(p); }
      const shirt = tc(pick(this.r, SHIRTS)), pants = tc(pick(this.r, PANTS));
      this.parts.torso.setColorAt(i, shirt);
      this.parts.legL.setColorAt(i, pants);
      this.parts.legR.setColorAt(i, pants);
      const skin = tc(pick(this.r, SKIN));
      this.parts.head.setColorAt(i, skin);
      this.parts.handL.setColorAt(i, skin);
      this.parts.handR.setColorAt(i, skin);
      this.parts.armL.setColorAt(i, shirt);
      this.parts.armR.setColorAt(i, shirt);
      this.parts.hair.setColorAt(i, tc(pick(this.r, HAIR)));
      this.parts.shoeL.setColorAt(i, tc(0x222222));
      this.parts.shoeR.setColorAt(i, tc(0x222222));
    }
    this.render(0);
  }

  // is (x, y) within `m` metres of any vehicle body (player included)?
  inVehicle(x, y, m = 0.45) {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = this.grid.get((cx + i) * 100003 + cy + j);
      if (!a) continue;
      for (const v of a) {
        const c = Math.cos(v.th), s = Math.sin(v.th), dx = x - v.x, dy = y - v.y;
        if (Math.abs(dx * c + dy * s) < v.L / 2 + m && Math.abs(-dx * s + dy * c) < v.W / 2 + m) return true;
      }
    }
    return false;
  }

  // keep everyone out of a circle (used so nobody stands where the player spawns)
  clearArea(x, y, radius) {
    for (const p of this.list) if (Math.hypot(p.x - x, p.y - y) < radius) this.place(p, { x, y }, radius);
  }

  // a step is allowed on free ground and never into a vehicle (unless already overlapping one, so they can get out)
  canStep(p, nx, ny) {
    return this.free(nx, ny) && (!this.inVehicle(nx, ny) || this.inVehicle(p.x, p.y));
  }

  free(x, y) { return !this.obs.hitsStatic(x, y, 0, FOOT, FOOT); }

  // lateral offset from the road centre line, measured on the edge's left normal
  offsetOf(p, e) {
    const hw = e.w / 2;
    return p.side * (e.w < NARROW ? p.mag * hw : hw + 0.35);
  }

  place(p, avoid, radius = 0) {
    for (let tries = 0; tries < 80; tries++) {
      const e = this.edges[Math.floor(this.r() * this.edges.length)];
      const s = 1 + this.r() * (e.len - 2);
      const off = this.offsetOf(p, e);
      const x = e.from.x + e.dx * s - e.dy * off, y = e.from.y + e.dy * s + e.dx * off;
      if (avoid && Math.hypot(x - avoid.x, y - avoid.y) < radius) continue;
      if (!this.free(x, y)) continue;
      p.edge = e; p.s = s; p.x = x; p.y = y; p.th = Math.atan2(e.dy, e.dx);
      p.vx = p.vy = 0; p.stuck = 0; p.hold = false;
      return true;
    }
    return false;
  }

  pickNext(e) {
    let cand = e.to.out.filter((o) => o.to !== e.from && o.len >= 3);
    if (!cand.length) cand = e.to.out;
    return cand.length ? cand[Math.floor(this.r() * cand.length)] : e;
  }

  rebuildGrid(vehicles) {
    const g = this.grid;
    g.clear();
    for (const v of vehicles) {
      if (!v) continue;
      const k = Math.floor(v.x / CELL) * 100003 + Math.floor(v.y / CELL);
      const a = g.get(k);
      if (a) a.push(v); else g.set(k, [v]);
    }
  }

  // nearest car/bike heading towards this pedestrian, as {n: unit lateral vector, lat, fwd}
  threat(p) {
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
    let best = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = this.grid.get((cx + i) * 100003 + cy + j);
      if (!a) continue;
      for (const v of a) {
        const sp = Math.abs(v.vx);
        if (sp < 0.8) continue;
        const c = Math.cos(v.th), s = Math.sin(v.th), rx = p.x - v.x, ry = p.y - v.y;
        let fwd = rx * c + ry * s;
        const lat = -rx * s + ry * c;
        if (v.vx < 0) fwd = -fwd;
        if (fwd < -v.L * 0.5 || fwd > v.L * 0.5 + 3.5 + sp * 0.9 || Math.abs(lat) > v.W / 2 + 1.3) continue;
        if (!best || fwd < best.fwd) best = { fwd, lat, nx: -s, ny: c };
      }
    }
    return best;
  }

  update(dt, vehicles, player) {
    this.rebuildGrid(vehicles);
    const list = this.list;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (Math.abs(p.x - player.x) > SIM_RADIUS || Math.abs(p.y - player.y) > SIM_RADIUS) continue;
      let e = p.edge;
      p.s = (p.x - e.from.x) * e.dx + (p.y - e.from.y) * e.dy;
      for (let guard = 0; p.s >= e.len && guard < 3; guard++) {
        p.edge = e = this.pickNext(e);
        p.s = (p.x - e.from.x) * e.dx + (p.y - e.from.y) * e.dy;
      }

      // desired velocity: walk along the lane / pavement, or step aside for approaching vehicles
      const off = this.offsetOf(p, e), sT = Math.min(Math.max(p.s, 0) + 1.2, e.len);
      let dx = e.from.x + e.dx * sT - e.dy * off - p.x, dy = e.from.y + e.dy * sT + e.dx * off - p.y;
      let spd = p.speed, rate = 6;
      p.hold = false;
      const th = this.threat(p);
      p.flee = !!th;
      if (th) {
        let sd = Math.abs(th.lat) < 0.1 ? p.side : Math.sign(th.lat);
        const room = (k) => this.canStep(p, p.x + th.nx * k * FOOT, p.y + th.ny * k * FOOT);
        if (!room(sd)) sd = -sd;
        if (room(sd)) { dx = th.nx * sd; dy = th.ny * sd; spd = 2.4; rate = 14; } else { spd = 0; p.hold = true; }
      }
      const d = Math.hypot(dx, dy) || 1;
      const tvx = spd ? (dx / d) * spd : 0, tvy = spd ? (dy / d) * spd : 0;
      const k = Math.min(1, dt * rate);
      p.vx += (tvx - p.vx) * k; p.vy += (tvy - p.vy) * k;

      // move with wall sliding; never step into a building, parked vehicle, tree or pole
      const ox = p.x, oy = p.y, nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
      let moved = true;
      if (this.canStep(p, nx, ny)) { p.x = nx; p.y = ny; }
      else if (this.canStep(p, nx, p.y)) p.x = nx;
      else if (this.canStep(p, p.x, ny)) p.y = ny;
      else { moved = false; p.vx = p.vy = 0; }

      // use the distance actually covered, so a pedestrian pushing against a car or wall stands still instead of walking on the spot
      const real = Math.hypot(p.x - ox, p.y - oy) / dt;
      if (real < Math.hypot(p.vx, p.vy) * 0.5) { p.vx *= 0.3; p.vy *= 0.3; }
      const sp = Math.hypot(p.vx, p.vy);
      p.stuck = !moved || (real < 0.15 && !p.hold) ? p.stuck + dt : 0;
      if (p.stuck > 1.5 && !p.flee) {
        // blocked: turn around, and after a few tries reappear somewhere out of sight
        const rev = e.to.out.find((o) => o.to === e.from);
        p.stuck = 0;
        p.flips = (p.flips || 0) + 1;
        if (rev && p.flips < 3) p.edge = rev;
        else if (Math.hypot(p.x - player.x, p.y - player.y) > 40) { this.place(p, player, 40); p.flips = 0; }
      }
      if (sp > 0.15) {
        const want = Math.atan2(p.vy, p.vx);
        let df = want - p.th;
        df -= Math.PI * 2 * Math.round(df / (Math.PI * 2));
        p.th += df * Math.min(1, dt * 10);
      }
      p.phase += sp * dt * 4.2;
    }
    this.render(performance.now() / 1000);
  }

  render(t = 0) {
    this.time = t;
    const P = this.parts;
    const m = this.m, lm = this.lm, rz = this.rz;
    const n = this.list.length;
    for (let i = 0; i < n + this.extras.length; i++) {
      const p = i < n ? this.list[i] : this.extras[i - n];
      m.makeRotationY(p.th).setPosition(p.x, 0, -p.y);
      P.torso.setMatrixAt(i, m);
      P.head.setMatrixAt(i, m);
      P.hair.setMatrixAt(i, m);
      const k = Math.min(1, Math.hypot(p.vx, p.vy) / 0.8);
      const sw = Math.sin(p.phase) * 0.6 * k;
      const lim = (mesh, y, z, a) => {
        lm.makeTranslation(0, y, z);
        rz.makeRotationZ(a);
        lm.multiply(rz);
        mesh.setMatrixAt(i, lm.premultiply(m));
      };
      lim(P.legL, 0.82, 0.1, sw); lim(P.legR, 0.82, -0.1, -sw);
      lim(P.shoeL, 0.82, 0.1, sw); lim(P.shoeR, 0.82, -0.1, -sw);
      // arms swing against the legs, or shake in the air when shouting
      let aL = -sw * 0.9, aR = sw * 0.9;
      if (p.wave) { const w = Math.sin(this.time * 11 + p.phase); aL = 2.3 + 0.35 * w; aR = 1.1 + 0.5 * Math.sin(this.time * 9 + p.phase); }
      lim(P.armL, 1.35, 0.22, aL); lim(P.armR, 1.35, -0.22, aR);
      lim(P.handL, 1.35, 0.22, aL); lim(P.handR, 1.35, -0.22, aR);
    }
    for (const mesh of Object.values(this.parts)) { mesh.count = n + this.extras.length; mesh.instanceMatrix.needsUpdate = true; }
    for (const mesh of Object.values(this.parts)) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // true when a car rectangle (centre x,y, heading th, length L, width W) touches a pedestrian
  hit(x, y, th, L, W) {
    const c = Math.cos(th), s = Math.sin(th);
    for (const p of [...this.list, ...this.extras]) {
      const dx = p.x - x, dy = p.y - y;
      if (dx > 6 || dx < -6 || dy > 6 || dy < -6) continue;
      if (Math.abs(dx * c + dy * s) < L / 2 + 0.2 && Math.abs(-dx * s + dy * c) < W / 2 + 0.2) return true;
    }
    return false;
  }
}
