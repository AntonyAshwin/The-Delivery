import * as THREE from 'three';
import { rng } from './world.js';

const SHIRTS = ['#c0392b', '#2f6fa8', '#e8e0cf', '#3f8f4a', '#e3b92a', '#7a4a9a', '#d9604f', '#1d1f22', '#e8801f', '#5a6a8a', '#f2c6c0', '#8a2f2a'];
const PANTS = ['#2f3340', '#1d1f22', '#4a4338', '#3b4a63', '#6b6f76', '#e8e0cf'];
const SKIN = ['#8d5a3c', '#a8714c', '#6f452c', '#c08a60', '#b9825a'];
const NARROW = 9; // most lanes here are ~8 m: narrow, no pavement // roads narrower than this have no real pavement: people walk on the street itself
const FOOT = 0.5; // footprint (m) used against buildings, parked vehicles, trees and poles
const SIM_RADIUS = 140; // pedestrians farther than this from the player are frozen (off screen anyway)
const CELL = 12;

const tc = (h) => new THREE.Color(h);
const pick = (r, a) => a[Math.floor(r() * a.length)];

export class Pedestrians {
  constructor(world, scene, count) {
    this.world = world;
    this.obs = world.obstacles;
    this.r = rng(8128);
    this.edges = world.nodes.filter((n) => n.comp === world.mainComp).flatMap((n) => n.out).filter((e) => e.len >= 6);
    this.list = [];
    this.grid = new Map();
    this.m = new THREE.Matrix4();
    this.lm = new THREE.Matrix4();
    this.rz = new THREE.Matrix4();

    const torso = new THREE.BoxGeometry(0.24, 0.6, 0.42).translate(0, 1.1, 0);
    const head = new THREE.SphereGeometry(0.12, 8, 6).translate(0, 1.52, 0);
    const leg = new THREE.BoxGeometry(0.16, 0.8, 0.17).translate(0, -0.4, 0); // pivot at the hip
    const mat = () => new THREE.MeshLambertMaterial();
    this.parts = {
      torso: new THREE.InstancedMesh(torso, mat(), count),
      head: new THREE.InstancedMesh(head, mat(), count),
      legL: new THREE.InstancedMesh(leg, mat(), count),
      legR: new THREE.InstancedMesh(leg, mat(), count),
    };
    this.parts.torso.castShadow = true;
    for (const m of Object.values(this.parts)) { m.frustumCulled = false; scene.add(m); }

    for (let i = 0; i < count; i++) {
      const p = {
        x: 0, y: 0, th: 0, vx: 0, vy: 0, speed: 0.9 + this.r() * 0.7, phase: this.r() * 6.28,
        side: this.r() < 0.5 ? 1 : -1, mag: 0.1 + this.r() * 0.3, stuck: 0, hold: false, flee: false,
      };
      this.place(p, null);
      this.list.push(p);
      const shirt = tc(pick(this.r, SHIRTS)), pants = tc(pick(this.r, PANTS));
      this.parts.torso.setColorAt(i, shirt);
      this.parts.head.setColorAt(i, tc(pick(this.r, SKIN)));
      this.parts.legL.setColorAt(i, pants);
      this.parts.legR.setColorAt(i, pants);
    }
    this.render(0);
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
        const room = (k) => this.free(p.x + th.nx * k * FOOT, p.y + th.ny * k * FOOT);
        if (!room(sd)) sd = -sd;
        if (room(sd)) { dx = th.nx * sd; dy = th.ny * sd; spd = 2.4; rate = 14; } else { spd = 0; p.hold = true; }
      }
      const d = Math.hypot(dx, dy) || 1;
      const tvx = spd ? (dx / d) * spd : 0, tvy = spd ? (dy / d) * spd : 0;
      const k = Math.min(1, dt * rate);
      p.vx += (tvx - p.vx) * k; p.vy += (tvy - p.vy) * k;

      // move with wall sliding; never step into a building, parked vehicle, tree or pole
      const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
      let moved = true;
      if (this.free(nx, ny)) { p.x = nx; p.y = ny; }
      else if (this.free(nx, p.y)) p.x = nx;
      else if (this.free(p.x, ny)) p.y = ny;
      else { moved = false; p.vx = p.vy = 0; }

      const sp = Math.hypot(p.vx, p.vy);
      p.stuck = !moved || (sp < 0.1 && !p.hold) ? p.stuck + dt : 0;
      if (p.stuck > 3 && !p.flee) {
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

  render() {
    const { torso, head, legL, legR } = this.parts;
    const m = this.m, lm = this.lm, rz = this.rz;
    for (let i = 0; i < this.list.length; i++) {
      const p = this.list[i];
      m.makeRotationY(p.th).setPosition(p.x, 0, -p.y);
      torso.setMatrixAt(i, m);
      head.setMatrixAt(i, m);
      const sw = Math.sin(p.phase) * 0.55 * Math.min(1, Math.hypot(p.vx, p.vy) / 0.8);
      for (const [mesh, z, a] of [[legL, 0.1, sw], [legR, -0.1, -sw]]) {
        lm.makeTranslation(0, 0.8, z);
        rz.makeRotationZ(a);
        lm.multiply(rz);
        mesh.setMatrixAt(i, lm.premultiply(m));
      }
    }
    for (const mesh of Object.values(this.parts)) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of Object.values(this.parts)) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // true when a car rectangle (centre x,y, heading th, length L, width W) touches a pedestrian
  hit(x, y, th, L, W) {
    const c = Math.cos(th), s = Math.sin(th);
    for (const p of this.list) {
      const dx = p.x - x, dy = p.y - y;
      if (dx > 6 || dx < -6 || dy > 6 || dy < -6) continue;
      if (Math.abs(dx * c + dy * s) < L / 2 + 0.2 && Math.abs(-dx * s + dy * c) < W / 2 + 0.2) return true;
    }
    return false;
  }
}
