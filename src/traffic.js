import { rng } from './world.js';
import { createCar, stepCar } from './sim.js';
import { pickWeighted } from './vehicles.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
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
    for (let i = 0; i < types.length; i++) {
      const veh = types[i].veh;
      const a = { veh, vmax: (5 + this.r() * 5) * veh.speed, ghost: 0, still: 0, stuck: 0, input: { throttle: 0, steer: 0, handbrake: false } };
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
      a.stuck = a.still = a.ghost = 0;
      return;
    }
  }

  // Move any car found too close to a point (used so the player never starts inside traffic)
  clearArea(px, py, radius) {
    for (const a of this.agents) if (Math.hypot(a.x - px, a.y - py) < radius) this.place(a, { x: px, y: py }, radius);
  }

  update(dt, player) {
    const ag = this.agents, obs = this.world.obstacles;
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
      if (a.ghost > 0) a.ghost -= dt;
      else {
        const look = (ox, oy) => {
          const ddx = ox - c.x, ddy = oy - c.y;
          const fwd = ddx * cs + ddy * sn;
          if (fwd <= 0 || fwd > 18) return;
          if (Math.abs(-ddx * sn + ddy * cs) < 1.5 + a.veh.W * 0.35) target = Math.min(target, Math.max(0, fwd - 3.5 - a.veh.L * 0.5) * 1.1);
        };
        for (let j = 0; j < ag.length; j++) if (j !== i) look(ag[j].x, ag[j].y);
        look(player.x, player.y);
      }

      const inp = a.input;
      inp.steer = clamp(delta / maxSt, -1, 1);
      if (c.vx > target) inp.throttle = c.vx > 0.4 ? -clamp((c.vx - target) * 0.5, 0, 1) : 0;
      else inp.throttle = clamp((target - c.vx) * 0.6, 0, 0.6);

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

      a.x = c.x; a.y = c.y; a.th = c.th;
      a.still = c.vx < 0.3 ? a.still + dt : 0;
      if (a.still > 4 && a.ghost <= 0) a.ghost = 4;
      // wedged for a long time: respawn away from the player
      a.stuck = c.vx < 0.3 && target > 1 ? a.stuck + dt : 0;
      if (a.stuck > 3 && Math.hypot(a.x - player.x, a.y - player.y) > 55) this.place(a, player, 60);
      else if (a.stuck > 10) a.ghost = 0, a.stuck = 6;
      this.set.setPose(i, a.x, a.y, a.th);
    }
    this.set.commit();
  }
}
