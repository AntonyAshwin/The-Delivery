// Vehicle physics + collision helpers. World frame: x = east (m), y = north (m), heading 0 = +x, CCW positive.

export const CAR = { L: 4.2, W: 1.75 };

const G = 9.81;
export const BASE_PHYSICS = {
  m: 1250, Iz: 1800, a: 1.2, b: 1.4, h: 0.55, // mass (kg), yaw inertia, CG->front axle, CG->rear axle, CG height (m)
  Cf: 90000, Cr: 100000,                       // cornering stiffness (N/rad)
  mu: 1.0,                                     // tyre grip
  power: 80000,                                // engine power limit (W)
  gearForce: [6200, 4000, 2800, 2100, 1650],   // max drive force per gear (N), rear-wheel drive
  gearUp: [7, 12, 18, 25],                     // upshift speeds (m/s)
  brake: 10500, brakeFront: 0.65,
  maxSteer: 0.6,
};

export function createCar(x, y, heading, veh) {
  return { p: veh ? veh.phys : BASE_PHYSICS, L: veh ? veh.L : CAR.L, W: veh ? veh.W : CAR.W, x, y, th: heading, vx: 0, vy: 0, w: 0, steer: 0, speed: 0, ax: 0, ay: 0, gear: 0, shift: 0 };
}

// input: {throttle: -1..1, steer: -1..1 (left +), handbrake: bool}
export function stepCar(c, input, dt) {
  const n = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / n;
  for (let i = 0; i < n; i++) sub(c, input, h);
  c.speed = c.vx;
}

const clampv = (f, lim) => Math.max(-lim, Math.min(lim, f));

function sub(c, inp, dt) {
  const P = c.p;
  const { a, b, m, Iz } = P, L = a + b;
  const v = Math.hypot(c.vx, c.vy);
  const maxSt = P.maxSteer / (1 + (v / 14) ** 2);
  const target = inp.steer * maxSt;
  const rate = 2.2 * dt * (1 + 2 / (1 + v / 6));
  c.steer += clampv(target - c.steer, rate);
  const d = c.steer;

  // axle loads with longitudinal weight transfer
  const Nf = clampv((m * G * b) / L - (m * c.ax * P.h) / L, m * G * 0.9) || 0;
  const Nr = m * G - Nf;

  // tyre slip. Lateral force fades to zero at standstill, so a parked car cannot pivot on the spot
  const sgn = c.vx >= 0 ? 1 : -1;
  const vxs = sgn * Math.max(Math.abs(c.vx), 1.5);
  const aF = Math.atan((c.vy + a * c.w) / vxs) - d * sgn;
  const aR = Math.atan((c.vy - b * c.w) / vxs);
  const fade = Math.min(1, Math.abs(c.vx) / 2.5);

  // longitudinal: drive on rear axle, brakes split front/rear
  const t = inp.throttle;
  let drive = 0, brake = 0;
  if (t !== 0) {
    const opposing = (t > 0 && c.vx < -0.4) || (t < 0 && c.vx > 0.4);
    if (opposing) brake = P.brake * Math.abs(t);
    else if (t > 0) {
      const sp = Math.abs(c.vx);
      let g = c.gear;
      while (g < 4 && sp > P.gearUp[g]) g++;
      while (g > 0 && sp < P.gearUp[g - 1] * 0.7) g--; // downshift well below the upshift speed (hysteresis)
      if (g > c.gear) c.shift = 0.22; // torque cut on upshift only
      c.gear = g;
      const fmax = c.shift > 0 ? 0 : P.gearForce[g];
      drive = Math.min(fmax, P.power / Math.max(sp, 3)) * t;
      if (P.vmax) drive *= Math.max(0, Math.min(1, (P.vmax - sp) / 2)); // low top speed: thrust fades out near vmax
    } else drive = -(P.reverse || 2600) * -t;
  }
  if (c.shift > 0) c.shift -= dt;
  if (t <= 0 && c.vx < 3) c.gear = 0;
  const hb = inp.handbrake ? P.brake * 0.6 : 0;
  const bs = Math.sign(c.vx);
  const Fxf = -bs * brake * P.brakeFront;
  const Fxr = clampv(drive - bs * (brake * (1 - P.brakeFront) + hb), P.mu * Nr);
  const FxfC = clampv(Fxf, P.mu * Nf);

  // friction circle: braking / traction eats into available cornering grip
  const limF = Math.sqrt(Math.max(0, (P.mu * Nf) ** 2 - FxfC ** 2));
  const limR = Math.sqrt(Math.max(0, (P.mu * Nr * (inp.handbrake ? 0.45 : 1)) ** 2 - Fxr ** 2));
  const Fyf = clampv(-P.Cf * aF, limF) * fade;
  const Fyr = clampv(-P.Cr * aR, limR) * fade;

  const drag = -(P.drag || 0.9) * c.vx * Math.abs(c.vx);
  const roll = -clampv(c.vx * 4, 1) * 0.015 * m * G;
  const cd = Math.cos(d), sd = Math.sin(d);
  const ax = (FxfC * cd - Fyf * sd + Fxr + drag + roll) / m;
  const ay = (Fyf * cd + FxfC * sd + Fyr) / m;
  const aw = (a * (Fyf * cd + FxfC * sd) - b * Fyr) / Iz;

  c.vx += (ax + c.vy * c.w) * dt;
  c.vy += (ay - c.vx * c.w) * dt;
  c.w += aw * dt;
  const k = Math.min(1, dt * 6);
  c.ax += (ax - c.ax) * k; c.ay += (ay - c.ay) * k; // smoothed, used for weight transfer and body lean

  // blend toward kinematic steering at low speed (slip model is ill-conditioned there)
  if (Math.abs(c.vx) < 5) {
    const bl = (1 - Math.abs(c.vx) / 5) * Math.min(1, dt * 25);
    c.w += (c.vx * Math.tan(d) / L - c.w) * bl;
    c.vy -= c.vy * bl;
  }
  if (t === 0 && !inp.handbrake && Math.abs(c.vx) < 0.12 && Math.abs(c.vy) < 0.12) { c.vx = c.vy = c.w = 0; }
  if (inp.handbrake && Math.abs(c.vx) < 0.3 && t === 0) { c.vx = 0; c.vy *= 0.9; }
  // pressing brake/reverse at a near-stop must not oscillate around zero speed
  if (t < 0 && Math.abs(c.vx) < 0.4 && c.vx > 0) c.vx = 0;

  const cs = Math.cos(c.th), sn = Math.sin(c.th);
  c.x += (c.vx * cs - c.vy * sn) * dt;
  c.y += (c.vx * sn + c.vy * cs) * dt;
  c.th += c.w * dt;
}

// ---------- geometry ----------
export function corners(x, y, th, L = CAR.L, W = CAR.W) {
  const c = Math.cos(th), s = Math.sin(th), hl = L / 2, hw = W / 2;
  return [
    [x + c * hl - s * hw, y + s * hl + c * hw],
    [x + c * hl + s * hw, y + s * hl - c * hw],
    [x - c * hl + s * hw, y - s * hl - c * hw],
    [x - c * hl - s * hw, y - s * hl + c * hw],
  ];
}

export function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segInt(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1x = bx - ax, d1y = by - ay, d2x = dx - cx, d2y = dy - cy;
  const den = d1x * d2y - d1y * d2x;
  if (den === 0) return false;
  const t = ((cx - ax) * d2y - (cy - ay) * d2x) / den;
  const u = ((cx - ax) * d1y - (cy - ay) * d1x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

// Separating Axis Theorem for two rectangles given as 4 corners
export function obbOverlap(A, B) {
  for (const poly of [A, B]) {
    for (let i = 0; i < 4; i++) {
      const p = poly[i], q = poly[(i + 1) % 4];
      const nx = -(q[1] - p[1]), ny = q[0] - p[0];
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const r of A) { const d = r[0] * nx + r[1] * ny; if (d < minA) minA = d; if (d > maxA) maxA = d; }
      for (const r of B) { const d = r[0] * nx + r[1] * ny; if (d < minB) minB = d; if (d > maxB) maxB = d; }
      if (maxA < minB || maxB < minA) return false;
    }
  }
  return true;
}

// ---------- spatial index ----------
const CELL = 24;
const key = (cx, cy) => cx * 100003 + cy;

export class Grid {
  constructor() { this.m = new Map(); }
  add(id, minx, miny, maxx, maxy) {
    for (let cx = Math.floor(minx / CELL); cx <= Math.floor(maxx / CELL); cx++)
      for (let cy = Math.floor(miny / CELL); cy <= Math.floor(maxy / CELL); cy++) {
        const k = key(cx, cy);
        let a = this.m.get(k);
        if (!a) this.m.set(k, (a = []));
        a.push(id);
      }
  }
  query(minx, miny, maxx, maxy, out = new Set()) {
    for (let cx = Math.floor(minx / CELL); cx <= Math.floor(maxx / CELL); cx++)
      for (let cy = Math.floor(miny / CELL); cy <= Math.floor(maxy / CELL); cy++) {
        const a = this.m.get(key(cx, cy));
        if (a) for (const id of a) out.add(id);
      }
    return out;
  }
}

export function bbox(pts) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
}

// Static obstacle world: buildings (polygons), parked cars (rects), trees (circles)
export class Obstacles {
  constructor(buildings) {
    this.buildings = buildings; // [{pts, bb}]
    this.bGrid = new Grid();
    buildings.forEach((b, i) => { b.bb = bbox(b.pts); this.bGrid.add(i, ...b.bb); });
    this.rects = []; this.rGrid = new Grid();
    this.trees = []; this.tGrid = new Grid();
  }
  addRect(cs) {
    const bb = bbox(cs);
    this.rGrid.add(this.rects.length, ...bb);
    this.rects.push(cs);
  }
  addTree(x, y, r) {
    this.tGrid.add(this.trees.length, x - r, y - r, x + r, y + r);
    this.trees.push([x, y, r]);
  }
  inBuilding(x, y) {
    for (const i of this.bGrid.query(x, y, x, y)) {
      const b = this.buildings[i];
      if (x >= b.bb[0] && x <= b.bb[2] && y >= b.bb[1] && y <= b.bb[3] && pointInPoly(x, y, b.pts)) return true;
    }
    return false;
  }
  hitsBuilding(cs) {
    const bb = bbox(cs);
    for (const i of this.bGrid.query(bb[0], bb[1], bb[2], bb[3])) {
      const b = this.buildings[i];
      if (b.bb[0] > bb[2] || b.bb[2] < bb[0] || b.bb[1] > bb[3] || b.bb[3] < bb[1]) continue;
      const p = b.pts;
      for (let k = 0, n = p.length; k < n; k++) {
        const e0 = p[k], e1 = p[(k + 1) % n];
        for (let j = 0; j < 4; j++) {
          const c0 = cs[j], c1 = cs[(j + 1) % 4];
          if (segInt(e0[0], e0[1], e1[0], e1[1], c0[0], c0[1], c1[0], c1[1])) return true;
        }
      }
      if (pointInPoly(cs[0][0], cs[0][1], p) || pointInPoly((cs[0][0] + cs[2][0]) / 2, (cs[0][1] + cs[2][1]) / 2, p)) return true;
    }
    return false;
  }
  hitsRect(cs) {
    const bb = bbox(cs);
    for (const i of this.rGrid.query(bb[0], bb[1], bb[2], bb[3])) if (obbOverlap(cs, this.rects[i])) return true;
    return false;
  }
  hitsTree(th, cx, cy, L = CAR.L, W = CAR.W) {
    const cos = Math.cos(th), sin = Math.sin(th);
    for (const i of this.tGrid.query(cx - 4, cy - 4, cx + 4, cy + 4)) {
      const [tx, ty, r] = this.trees[i];
      const dx = tx - cx, dy = ty - cy;
      const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
      const qx = Math.max(-L / 2, Math.min(L / 2, lx)), qy = Math.max(-W / 2, Math.min(W / 2, ly));
      if ((lx - qx) ** 2 + (ly - qy) ** 2 < r * r) return true;
    }
    return false;
  }
  hitsStatic(x, y, th, L = CAR.L, W = CAR.W) {
    const cs = corners(x, y, th, L, W);
    return this.hitsBuilding(cs) || this.hitsRect(cs) || this.hitsTree(th, x, y, L, W);
  }
}
