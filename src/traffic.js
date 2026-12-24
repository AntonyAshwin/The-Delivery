import { rng } from './world.js';
import { createCar, stepCar, corners, obbOverlap } from './sim.js';
import { EXTRA_MAX } from './pedestrians.js';
import { pickWeighted } from './vehicles.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CELL = 12;
const ideal = (e, s) => [e.from.x + e.dx * s - e.dy * e.lane, e.from.y + e.dy * s + e.dx * e.lane];

// AI cars driven by the same vehicle model as the player (tyres, weight transfer, gearbox, inertia).
// A pure-pursuit steering controller follows the lane (left-hand traffic); a speed controller sets throttle/brake.
export function trafficTypes(count, seed = 4242) {
  const r = rng(seed);
  return Array.from({ length: count }, () => { const veh = pickWeighted(r, 'wTraffic'); return { veh, color: veh.colors[Math.floor(r() * veh.colors.length)] }; });
}

export class Traffic {
  // types: one vehicle per agent, chosen by the caller so the CarSet can be built to match
  constructor(world, types, carSet) {
    this.set = carSet;
    this.r = rng(555);
    this.world = world;
    this.starts = world.nodes.filter((n) => n.comp === world.mainComp && n.out.length);
    this.agents = [];
    this.drivers = []; // drivers who left their cars to argue; rendered by Pedestrians
    this.extra = []; // other AI cars (police): yielded to and never driven into
    this.grid = new Map();
    for (let i = 0; i < types.length; i++) {
      const veh = types[i].veh;
      const a = { veh, vmax: (5 + this.r() * 5) * veh.speed, still: 0, stuck: 0, hot: this.r() < 0.6, cool: 0, blocker: -1, driver: null, input: { throttle: 0, steer: 0, handbrake: false } };
      this.place(a, null);
      this.agents.push(a);
    }
  }

  get cars() { return this.agents.map((a) => a.car); } // for pedestrian lookups

  pickNext(edge) {
    let cand = edge.to.out.filter((o) => o.to !== edge.from);
    if (!cand.length) cand = edge.to.out;
    if (!cand.length) return null;
    let tot = 0;
    const w = cand.map((o) => { const v = 1 + Math.max(0, o.dx * edge.dx + o.dy * edge.dy) * 2; tot += v; return v; });
    let p = this.r() * tot, k = 0;
    while (k < cand.length - 1 && (p -= w[k]) > 0) k++;
    return cand[k];
  }

  // put an agent on a random lane position; if `avoid` is given, keep `radius` metres away from it
  place(a, avoid, radius = 0) {
    for (let tries = 0; tries < 80; tries++) {
      const n = this.starts[Math.floor(this.r() * this.starts.length)];
      const edge = n.out[Math.floor(this.r() * n.out.length)];
      if (edge.len < 12) continue;
      const s = 4 + this.r() * (edge.len - 8);
      const [x, y] = ideal(edge, s);
      const th = Math.atan2(edge.dy, edge.dx);
      if (avoid && Math.hypot(x - avoid.x, y - avoid.y) < radius) continue;
      if (this.world.obstacles.hitsStatic(x, y, th, a.veh.L, a.veh.W)) continue;
      a.edge = edge; a.s = s; a.next = this.pickNext(edge);
      a.car = createCar(x, y, th, a.veh);
      a.car.vx = a.vmax * 0.6;
      a.x = x; a.y = y; a.th = th;
      a.stuck = a.still = 0;
      this.dismiss(a);
      return;
    }
  }

  // Move any car found too close to a point (used so the player never starts inside traffic)
  clearArea(px, py, radius) {
    for (const a of this.agents) if (Math.hypot(a.x - px, a.y - py) < radius) this.place(a, { x: px, y: py }, radius);
  }

  dismiss(a) {
    if (!a.driver) return;
    const k = this.drivers.indexOf(a.driver);
    if (k >= 0) this.drivers.splice(k, 1);
    a.driver = null;
  }

  rebuildGrid() {
    const g = this.grid;
    g.clear();
    this.agents.forEach((a, i) => {
      const k = Math.floor(a.x / CELL) * 100003 + Math.floor(a.y / CELL);
      const l = g.get(k);
      if (l) l.push(i); else g.set(k, [i]);
    });
  }

  // indices of agents in the 3x3 cells around a point
  near(x, y, out = []) {
    out.length = 0;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = this.grid.get((cx + i) * 100003 + cy + j);
      if (l) for (const k of l) out.push(k);
    }
    return out;
  }

  // does a standing person at (x, y) overlap any car other than `skip`?
  inCar(x, y, skip) {
    for (const k of this.near(x, y, [])) {
      const a = this.agents[k];
      if (a === skip) continue;
      const c = a.car, cs = Math.cos(c.th), sn = Math.sin(c.th), dx = x - c.x, dy = y - c.y;
      if (Math.abs(dx * cs + dy * sn) < c.L / 2 + 0.3 && Math.abs(-dx * sn + dy * cs) < c.W / 2 + 0.3) return true;
    }
    return false;
  }

  startArgument(a, j) {
    const c = a.car, cs = Math.cos(c.th), sn = Math.sin(c.th), o = c.W / 2 + 0.45;
    const x = c.x + 0.2 * cs + o * sn, y = c.y + 0.2 * sn - o * cs; // driver's door (right-hand drive)
    if (this.world.obstacles.hitsStatic(x, y, 0, 0.5, 0.5) || this.inCar(x, y, a)) return;
    a.driver = { x, y, th: c.th, vx: 0, vy: 0, phase: this.r() * 6, wave: false, with: j, t: 0, back: false };
    this.drivers.push(a.driver);
  }

  // walk the driver towards the other car (or back to the door), shouting once there
  updateDriver(a, dt) {
    const d = a.driver, c = a.car, b = this.agents[d.with];
    d.t += dt;
    const bc = b.car;
    if (!d.back && (d.t > 30 || bc.vx > 1.5 || Math.hypot(bc.x - c.x, bc.y - c.y) > (bc.L + c.L) / 2 + 9)) d.back = true;
    let tx, ty;
    if (d.back) {
      const cs = Math.cos(c.th), sn = Math.sin(c.th), o = c.W / 2 + 0.45;
      tx = c.x + 0.2 * cs + o * sn; ty = c.y + 0.2 * sn - o * cs;
    } else {
      let ux = c.x - bc.x, uy = c.y - bc.y;
      const ul = Math.hypot(ux, uy) || 1;
      ux /= ul; uy /= ul;
      const rs = Math.cos(c.th), rc = Math.sin(c.th); // our right-hand side is (sin, -cos)
      tx = bc.x + ux * (bc.L / 2 + 0.9) + rc * 0.8; ty = bc.y + uy * (bc.L / 2 + 0.9) - rs * 0.8;
    }
    const dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy);
    d.wave = false; d.vx = d.vy = 0;
    if (dist > 0.6) {
      const st = Math.min(dist, 1.5 * dt);
      const nx = d.x + (dx / dist) * st, ny = d.y + (dy / dist) * st;
      if (this.free(nx, ny, a)) { d.vx = dx / dist * 1.5; d.vy = dy / dist * 1.5; d.x = nx; d.y = ny; }
      else if (this.free(nx, d.y, a)) { d.x = nx; d.vx = 1; }
      else if (this.free(d.x, ny, a)) { d.y = ny; d.vy = 1; }
      d.th = Math.atan2(dy, dx);
      d.phase += 1.5 * dt * 4.2;
    } else if (d.back) {
      a.cool = 25;
      this.dismiss(a);
    } else {
      d.th = Math.atan2(bc.y - d.y, bc.x - d.x);
      d.wave = true;
    }
  }

  free(x, y, own) { return !this.world.obstacles.hitsStatic(x, y, 0, 0.5, 0.5) && !this.inCar(x, y, own); }

  update(dt, player) {
    const ag = this.agents, obs = this.world.obstacles;
    this.rebuildGrid();
    const nb = [];
    for (let i = 0; i < ag.length; i++) {
      const a = ag[i], c = a.car;

      // progress along the current edge
      let e = a.edge;
      a.s = (c.x - e.from.x) * e.dx + (c.y - e.from.y) * e.dy;
      while (a.s >= e.len && a.next) {
        a.edge = e = a.next;
        a.next = this.pickNext(e);
        a.s = (c.x - e.from.x) * e.dx + (c.y - e.from.y) * e.dy;
      }
      const remain = e.len - a.s;

      // pure pursuit target
      const sp = Math.max(c.vx, 0);
      const Ld = 3.5 + 0.5 * sp;
      const sT = Math.max(a.s, 0) + Ld;
      // aim at the junction itself until nearly there, so corners are taken wide instead of cut
      const [tx, ty] = sT > e.len && a.next && remain < 2.5 ? ideal(a.next, sT - e.len) : ideal(e, Math.min(sT, e.len));
      const dx = tx - c.x, dy = ty - c.y;
      const cs = Math.cos(c.th), sn = Math.sin(c.th);
      const lx = dx * cs + dy * sn, ly = -dx * sn + dy * cs;
      const alpha = Math.atan2(ly, Math.max(lx, 0.01));
      const dist = Math.max(Math.hypot(dx, dy), 1);
      const delta = Math.atan2(2 * a.veh.wb * Math.sin(alpha), dist);
      const maxSt = a.veh.maxSteer / (1 + (sp / 14) ** 2);

      // target speed: cruise, slow for corners and junctions, yield to anything ahead
      const kappa = Math.abs((2 * Math.sin(alpha)) / dist);
      let target = Math.min(a.vmax, Math.max(3, Math.sqrt(3 / Math.max(kappa, 1e-3))));
      if (remain < 14 && a.next && Math.abs(a.next.dx * e.dy - a.next.dy * e.dx) > 0.35) target = Math.min(target, 3.2);
      else if (remain < 10) target = Math.min(target, 4.5);
      a.blocker = -1;
      if (a.cool > 0) a.cool -= dt;
      {
        let bestF = 99;
        const look = (ox, oy, j) => {
          const ddx = ox - c.x, ddy = oy - c.y;
          const fwd = ddx * cs + ddy * sn;
          if (fwd <= 0 || fwd > 18) return;
          if (Math.abs(-ddx * sn + ddy * cs) < 1.5 + a.veh.W * 0.35) {
            const t = Math.max(0, fwd - 3.5 - a.veh.L * 0.5) * 1.1;
            target = Math.min(target, t);
            if (j >= 0 && fwd < bestF) { bestF = fwd; a.blocker = j; }
          }
        };
        const cx = Math.floor(c.x / CELL), cy = Math.floor(c.y / CELL);
        for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) {
          const l = this.grid.get((cx + u) * 100003 + cy + v);
          if (l) for (const j of l) if (j !== i) look(ag[j].x, ag[j].y, j);
        }
        look(player.x, player.y, -1);
        for (const o of this.extra) {
          look(o.x, o.y, -1);
          // police close behind in our lane: make way by slowing down so it can overtake
          const ddx = o.x - c.x, ddy = o.y - c.y, fwd = ddx * cs + ddy * sn;
          if (fwd < 0 && fwd > -25 && Math.abs(-ddx * sn + ddy * cs) < 2) target = Math.min(target, 3);
        }
      }

      const inp = a.input;
      inp.steer = clamp(delta / maxSt, -1, 1);
      if (a.driver) { inp.throttle = c.vx > 0.4 ? -1 : 0; inp.steer = 0; inp.handbrake = true; }
      else if (c.vx > target) inp.throttle = c.vx > 0.4 ? -clamp((c.vx - target) * 0.5, 0, 1) : 0;
      else inp.throttle = clamp((target - c.vx) * 0.6, 0, 0.6);

      if (!a.driver) inp.handbrake = false;
      const px = c.x, py = c.y, pth = c.th;
      stepCar(c, inp, dt);

      // static obstacles stop the car where it touches (same contact rule as the player)
      if (obs.hitsStatic(c.x, c.y, c.th, c.L, c.W)) {
        let lo = 0, hi = 1;
        for (let k = 0; k < 8; k++) {
          const m = (lo + hi) / 2;
          if (obs.hitsStatic(px + (c.x - px) * m, py + (c.y - py) * m, pth + (c.th - pth) * m, c.L, c.W)) hi = m; else lo = m;
        }
        c.x = px + (c.x - px) * lo; c.y = py + (c.y - py) * lo; c.th = pth + (c.th - pth) * lo;
        c.vx *= 0.2; c.vy = c.w = 0;
      }

      // cars never pass through each other: if a move would create an overlap, undo it and stay put
      const cornersNow = corners(c.x, c.y, c.th, c.L, c.W);
      const blocks = (o) => {
        if (Math.hypot(o.x - c.x, o.y - c.y) > (c.L + o.L) / 2 + 0.5) return false;
        const oc = corners(o.x, o.y, o.th, o.L, o.W);
        return obbOverlap(cornersNow, oc) && !obbOverlap(corners(px, py, pth, c.L, c.W), oc); // already overlapping before: let it move apart
      };
      let undo = false;
      for (const j of this.near(c.x, c.y, nb)) if (j !== i && blocks(ag[j].car)) { undo = true; break; }
      if (!undo) for (const o of this.extra) if (blocks(o)) { undo = true; break; }
      if (undo) {
        c.x = px; c.y = py; c.th = pth;
        c.vx *= 0.1; c.vy = c.w = 0;
      }

      a.x = c.x; a.y = c.y; a.th = c.th;
      a.still = c.vx < 0.3 ? a.still + dt : 0;
      // stuck behind another stopped car: some drivers get out and shout at the other one
      const far = Math.hypot(a.x - player.x, a.y - player.y);
      if (!a.driver && a.hot && a.cool <= 0 && a.still > 3 && a.blocker >= 0 && ag[a.blocker].still > 2 && far < 160 && this.drivers.length < EXTRA_MAX) this.startArgument(a, a.blocker);
      if (a.driver) this.updateDriver(a, dt);
      // gridlocked for a very long time and out of sight: respawn elsewhere
      a.stuck = c.vx < 0.3 ? a.stuck + dt : 0;
      if (a.stuck > 45 && far > 70) this.place(a, player, 70);
      this.set.setPose(i, a.x, a.y, a.th);
    }
    this.set.commit();
  }
}
