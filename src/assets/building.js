// Building facade details: windows, balconies, ledges, shopfronts, compound walls, pots and rooftop clutter.
import * as THREE from 'three';
import { pointInPoly } from '../sim.js';
import { col as tc, pick } from './geo.js';
import { WALLS, ACCENTS, WINDOW_GLASS, TANKS } from './palettes.js';

export const detailStats = { stairs: 0, awnings: 0, boards: 0 };

export function colored(g, c) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// box centred at map (x,y) with base at height y0, rotated to heading th (map angle)
export function boxAt(x, y, y0, sx, sy, sz, th, c, tiltZ = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz).translate(0, sy / 2, 0);
  if (tiltZ) g.rotateZ(tiltZ);
  g.rotateY(th).translate(x, y0, -y);
  return colored(g, c);
}

// windows, floor ledges, balconies, parapet, water tank, stair room, solar panels
export function buildingDetails(pts0, h, wall, roof, r, onMain = () => false, roadDist = () => 99) {
  const out = [];
  let area = 0;
  for (let i = 0; i < pts0.length; i++) { const a = pts0[i], b = pts0[(i + 1) % pts0.length]; area += a[0] * b[1] - b[0] * a[1]; }
  area /= 2;
  const pts = area < 0 ? pts0.slice().reverse() : pts0;
  // every building gets its own storey height; many have a taller ground floor (shop level)
  const H = h - 0.3, floors = Math.max(1, Math.round(H / (2.7 + r() * 1.1)));
  const gnd = floors > 1 ? Math.min(H / floors * (r() < 0.5 ? 1 : 1.15 + r() * 0.35), H - 2.7 * (floors - 1)) : H;
  const fh = floors > 1 ? (H - gnd) / (floors - 1) : H;
  const lv = (f) => (f === 0 ? 0 : gnd + (f - 1) * fh); // bottom elevation of floor f
  const hasLedges = r() < 0.4; // floor-line ledges only on some buildings, so not every wall shows the same stripes
  const iron = tc('#23272c');
  const glass = tc(pick(r, WINDOW_GLASS)), frame = tc('#f1eee6'), ledge = tc(pick(r, ACCENTS)), railing = tc('#9db8c0');
  const par = [], pos = [], nor = [], col = [];
  const quad = (a, b, c, d, nx, nz, color) => {
    for (const p of [a, b, c, a, c, d]) { pos.push(p[0], p[1], p[2]); nor.push(nx, 0, nz); col.push(color.r, color.g, color.b); }
  };
  const OFF = 0.04;
  // corrugated sheet awning: alternating ridge strips sloping away from the wall
  const awning = (cx, cy, th, aw, y, colr, depth = 1.3) => {
    const ns = Math.max(2, Math.round(aw / 0.3));
    for (let i = 0; i < ns; i++) {
      const g = new THREE.BoxGeometry(aw / ns, 0.05, depth).translate(-aw / 2 + (i + 0.5) * (aw / ns), 0, depth / 2).rotateX(0.22).translate(0, y, 0).rotateY(th).translate(cx, 0, -cy);
      par.push(colored(g, i % 2 ? colr.clone().multiplyScalar(0.8) : colr));
    }
    detailStats.awnings++;
  };
  let winBudget = 160;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const ux = dx / len, uy = dy / len, nx = uy, ny = -ux;
    const th = Math.atan2(dy, dx);
    // parapet
    if (len > 1) par.push(boxAt((p[0] + q[0]) / 2 + nx * -0.12, (p[1] + q[1]) / 2 + ny * -0.12, h, len, 0.85, 0.2, th, wall));
    if (len < 2.6) continue;
    const mid = (p[0] + q[0]) / 2, mid2 = (p[1] + q[1]) / 2;
    // floor ledge
    if (hasLedges) for (let f = 1; f < floors; f++) par.push(boxAt(mid + nx * 0.06, mid2 + ny * 0.06, lv(f) + 0.15, len, 0.16, 0.12, th, ledge));
    const com = onMain(mid, mid2); // wall faces a main road: shopfronts, no compound wall or pots
    if (com) {
      const shop = tc(pick(r, ['#7d8489', '#8f969a', '#6f7a80', '#a9a39a']));
      const sign = tc(pick(r, ['#c8342b', '#1f5fa8', '#f0b429', '#2e8b57', '#f4f1ea', '#8a3fa0', '#e8742c']));
      const sh = Math.min(gnd, 3.2);
      const e0 = 0.35, e1 = len - 0.35;
      if (e1 - e0 > 1.5) {
        const n = Math.max(1, Math.floor((e1 - e0) / 3.2)), sw = (e1 - e0) / n;
        for (let k = 0; k < n; k++) {
          const a = e0 + sw * k + 0.12, b = e0 + sw * (k + 1) - 0.12, cm = (a + b) / 2;
          const bx = p[0] + ux * cm, by = p[1] + uy * cm;
          const P = (along, yy, off) => [bx + ux * along + nx * off, yy, -(by + uy * along + ny * off)];
          const hw2 = (b - a) / 2, open = r() < 0.5;
          quad(P(-hw2, 0.05, OFF + 0.03), P(hw2, 0.05, OFF + 0.03), P(hw2, sh - 0.75, OFF + 0.03), P(-hw2, sh - 0.75, OFF + 0.03), nx, -ny, open ? glass : shop);
          par.push(boxAt(bx + nx * 0.12, by + ny * 0.12, sh - 0.7, b - a, 0.6, 0.12, th, sign));
        }
      }
    }
    // compound wall with a gate and potted plants along the ground floor
    if (!com && len > 4.5 && r() < 0.45) {
      const gw = 2.2, gs = len * (0.25 + r() * 0.5), wc = tc(pick(r, WALLS)).multiplyScalar(0.9);
      const seg = (a, b, hgt, colr, th2 = th, thick = 0.15, base = 0) => {
        const l2 = b - a; if (l2 < 0.2) return;
        const cm = (a + b) / 2;
        par.push(boxAt(p[0] + ux * cm + nx * 0.3, p[1] + uy * cm + ny * 0.3, base, l2, hgt, thick, th2, colr));
      };
      seg(0.3, Math.max(0.3, gs - gw / 2), 1.2, wc);
      seg(gs + gw / 2, len - 0.3, 1.2, wc);
      seg(gs - gw / 2, gs + gw / 2, 1.7, tc(pick(r, ['#2a2f35', '#2a2f35', '#1f4e8c', '#2d6a4f', '#7a2e2e'])), th, 0.06);
      const gold = tc('#b8923c'); // gate bars with brass studs
      const PG = (al, yy, off) => [p[0] + ux * al + nx * off, yy, -(p[1] + uy * al + ny * off)];
      for (let g = 0; g <= 10; g++) {
        const al = gs - gw / 2 + 0.1 + (gw - 0.2) * (g / 10);
        quad(PG(al - 0.02, 0.1, 0.35), PG(al + 0.02, 0.1, 0.35), PG(al + 0.02, 1.65, 0.35), PG(al - 0.02, 1.65, 0.35), nx, -ny, gold);
      }
      for (const yy of [0.35, 1.2]) quad(PG(gs - gw / 2, yy - 0.03, 0.35), PG(gs + gw / 2, yy - 0.03, 0.35), PG(gs + gw / 2, yy + 0.03, 0.35), PG(gs - gw / 2, yy + 0.03, 0.35), nx, -ny, gold);
      seg(gs - gw / 2 - 0.2, gs - gw / 2, 1.9, wc, th, 0.34);
      seg(gs + gw / 2, gs + gw / 2 + 0.2, 1.9, wc, th, 0.34);
    }
    if (!com) for (let k = 0; k < 2; k++) if (r() < 0.5) {
      const s2 = r() * len, px = p[0] + ux * s2 + nx * 0.55, py = p[1] + uy * s2 + ny * 0.55;
      par.push(colored(new THREE.CylinderGeometry(0.2, 0.15, 0.35, 7).translate(px, 0.18, -py), tc('#a5593a')));
      par.push(colored(new THREE.IcosahedronGeometry(0.28, 0).translate(px, 0.55, -py), tc(pick(r, ['#3f7a2f', '#4d8a36', '#2f6a2a']))));
    }
    // exterior staircase (solid steps, wrought-iron railing) up to the first floor
    if (!com && floors > 1 && len > 6.5 && r() < 0.3) {
      const n = Math.ceil(gnd / 0.18), rise = gnd / n, tread = 0.28, run = n * tread, sgn = r() < 0.5 ? 1 : -1;
      const s0 = sgn > 0 ? 0.5 + r() * Math.max(0, len - run - 2.2) : run + 1.7 + r() * Math.max(0, len - run - 2.2);
      const at = (s, off) => [p[0] + ux * s + nx * off, p[1] + uy * s + ny * off];
      const e0 = at(s0, 0.5), e1 = at(s0 + sgn * (run + 0.6), 1.5);
      if (s0 > 0.4 && s0 + sgn * (run + 1.2) > 0.4 && s0 + sgn * (run + 1.2) < len - 0.4 && roadDist(e1[0], e1[1]) > 0.5) {
        detailStats.stairs++;
        const stepC = r() < 0.5 ? wall.clone().multiplyScalar(0.92) : tc(pick(r, ['#b5533c', '#9a9188', '#7fa6c9']));
        for (let k = 0; k < n; k++) {
          const c = at(s0 + sgn * (k + 0.5) * tread, 0.55);
          par.push(boxAt(c[0], c[1], 0, tread, (k + 1) * rise, 1.0, th, stepC));
        }
        const lc = at(s0 + sgn * (run + 0.6), 0.65);
        par.push(boxAt(lc[0], lc[1], gnd - 0.12, 1.2, 0.12, 1.3, th, stepC));
        for (let k = 0; k <= n; k += 2) {
          const c = at(s0 + sgn * k * tread, 1.02);
          par.push(boxAt(c[0], c[1], k * rise, 0.04, 0.95, 0.04, th, iron));
        }
        const mc = at(s0 + sgn * run / 2, 1.02), ang = Math.atan2(gnd, run) * sgn;
        par.push(boxAt(mc[0], mc[1], gnd / 2 + 0.95, Math.hypot(run, gnd), 0.05, 0.05, th, iron, ang));
        par.push(boxAt(mc[0], mc[1], gnd / 2 + 0.45, Math.hypot(run, gnd), 0.03, 0.03, th, iron, ang));
        const tc2 = at(s0 + sgn * (run + 0.6), 1.25);
        par.push(boxAt(tc2[0], tc2[1], gnd, 1.2, 0.95, 0.04, th, iron)); // landing balustrade
      }
    }
    // blue tin-sheet awning over the ground floor
    if (!com && len > 5 && r() < 0.14) {
      const aw = Math.min(len - 1, 3 + r() * 2.5), sc = len * (0.3 + r() * 0.4), c = [p[0] + ux * sc + nx * 0.1, p[1] + uy * sc + ny * 0.1];
      const outer = [c[0] + nx * 1.3, c[1] + ny * 1.3];
      if (roadDist(outer[0], outer[1]) > 1.0 && sc - aw / 2 > 0.2 && sc + aw / 2 < len - 0.2) {
        awning(c[0], c[1], th, aw, 2.9, tc(pick(r, ['#2f6fb0', '#2f6fb0', '#3a7bc0', '#2d7a5f', '#a5472f', '#a63a35'])));
        for (const sg of [-1, 1]) par.push(boxAt(c[0] + ux * sg * (aw / 2 - 0.1) + nx * 1.25, c[1] + uy * sg * (aw / 2 - 0.1) + ny * 1.25, 0, 0.05, 2.65, 0.05, th, iron));
      }
    }
    // hanging flex signboard, perpendicular to the wall
    if (len > 5 && r() < (com ? 0.35 : 0.07)) {
      const y0 = floors > 1 ? lv(1) + 0.2 : 2.6, sc = len * (0.12 + r() * 0.76);
      const bc = [p[0] + ux * sc + nx * 0.55, p[1] + uy * sc + ny * 0.55], out = [p[0] + ux * sc + nx * 1.1, p[1] + uy * sc + ny * 1.1];
      if (y0 + 2.4 < h && roadDist(out[0], out[1]) > 0.8) {
        detailStats.boards++;
        par.push(boxAt(bc[0], bc[1], y0, 0.06, 2.4, 1.0, th, tc(pick(r, ['#1f5fa8', '#1f5fa8', '#c8342b', '#f0b429', '#2e8b57']))));
        const white = tc('#f4f1ea');
        const PQ = (o, yy, sd) => [p[0] + ux * (sc + sd) + nx * o, yy, -(p[1] + uy * (sc + sd) + ny * o)];
        for (const sd of [0.035, -0.035]) for (const [ya, yb] of [[0.2, 0.55], [0.75, 1.0], [1.12, 1.32], [1.55, 2.2]]) {
          const a = PQ(0.1, y0 + ya, sd), b2 = PQ(0.95, y0 + ya, sd), c2 = PQ(0.95, y0 + yb, sd), d = PQ(0.1, y0 + yb, sd);
          quad(a, b2, c2, d, ux, -uy, white); quad(d, c2, b2, a, ux, -uy, white);
        }
      }
    }
    const nWin = Math.max(1, Math.floor((len - 0.8) / 3));
    const step = len / nWin;
    for (let f = com ? 1 : 0; f < floors && winBudget > 0; f++) {
      for (let k = 0; k < nWin; k++) {
        const s = step * (k + 0.5), w = Math.min(1.3, step * 0.5), y0 = lv(f) + 0.3 + 0.9, y1 = y0 + 1.25;
        // ground floor: leave a shutter/door every so often
        const isDoor = f === 0 && k === 0 && r() < 0.5;
        const bx = p[0] + ux * s, by = p[1] + uy * s;
        const P = (along, yy, off) => [bx + ux * along + nx * off, yy, -(by + uy * along + ny * off)];
        const dark = isDoor ? tc(r() < 0.6 ? '#8e9498' : '#5a4a3a') : glass;
        const lo = isDoor ? y0 - 0.9 : y0;
        quad(P(-w / 2 - 0.08, lo - 0.08, OFF), P(w / 2 + 0.08, lo - 0.08, OFF), P(w / 2 + 0.08, y1 + 0.08, OFF), P(-w / 2 - 0.08, y1 + 0.08, OFF), nx, -ny, frame);
        quad(P(-w / 2, lo, OFF + 0.02), P(w / 2, lo, OFF + 0.02), P(w / 2, y1, OFF + 0.02), P(-w / 2, y1, OFF + 0.02), nx, -ny, dark);
        if (!isDoor && !com && r() < 0.35) { // iron grille
          for (let g = 1; g <= 4; g++) { const a = -w / 2 + (w * g) / 5; quad(P(a - 0.02, lo, OFF + 0.05), P(a + 0.02, lo, OFF + 0.05), P(a + 0.02, y1, OFF + 0.05), P(a - 0.02, y1, OFF + 0.05), nx, -ny, iron); }
          for (const yy of [lo + (y1 - lo) * 0.33, lo + (y1 - lo) * 0.66]) quad(P(-w / 2, yy - 0.02, OFF + 0.05), P(w / 2, yy - 0.02, OFF + 0.05), P(w / 2, yy + 0.02, OFF + 0.05), P(-w / 2, yy + 0.02, OFF + 0.05), nx, -ny, iron);
        }
        winBudget--;
        if (f > 0 && r() < 0.35) {
          const L = lv(f), bw = w + 0.9, bc = [bx + nx * 0.88, by + ny * 0.88];
          par.push(boxAt(bx + nx * 0.45, by + ny * 0.45, L + 0.15, bw, 0.14, 0.9, th, ledge), boxAt(bc[0], bc[1], L + 0.29, bw, 0.45, 0.06, th, railing), boxAt(bc[0], bc[1], L + 1.28, bw, 0.04, 0.05, th, iron));
          const PB = (al, yy, off) => [bx + ux * al + nx * off, yy, -(by + uy * al + ny * off)];
          quad(PB(-0.18, L + 0.52, 0.92), PB(0, L + 0.34, 0.92), PB(0.18, L + 0.52, 0.92), PB(0, L + 0.7, 0.92), nx, -ny, tc('#d9b34a')); // diamond panel
          for (let g = 0; g <= Math.floor(bw / 0.2); g++) { const al = -bw / 2 + 0.05 + g * 0.2; quad(PB(al - 0.015, L + 0.74, 0.91), PB(al + 0.015, L + 0.74, 0.91), PB(al + 0.015, L + 1.28, 0.91), PB(al - 0.015, L + 1.28, 0.91), nx, -ny, iron); }
          if (r() < 0.3) awning(bx + nx * 0.1, by + ny * 0.1, th, bw, L + 2.7, tc('#a63a35'), 1.0); // red corrugated sheet over the window below
        }
      }
    }
  }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    out.push(g);
  }
  out.push(...par);
  // rooftop clutter, only on buildings big enough
  if (Math.abs(area) > 35) {
    let cx = 0, cy = 0;
    for (const p of pts) { cx += p[0]; cy += p[1]; }
    cx /= pts.length; cy /= pts.length;
    if (pointInPoly(cx, cy, pts)) {
      const th = Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]);
      const ox = Math.cos(th), oy = Math.sin(th);
      if (r() < 0.75) { // Sintex tank on a stand
        const tx = cx + ox * 1.2, ty = cy + oy * 1.2;
        out.push(boxAt(tx, ty, h, 1.4, 0.5, 1.4, th, tc('#8a8a86')));
        const tk = tc(pick(r, TANKS));
        for (let j = 0; j < 4; j++) out.push(colored(new THREE.CylinderGeometry(0.66 + (j % 2) * 0.05, 0.7 - (j % 2) * 0.03, 0.3, 12).translate(tx, h + 0.65 + j * 0.28, -ty), tk));
        out.push(colored(new THREE.CylinderGeometry(0.2, 0.62, 0.2, 12).translate(tx, h + 1.9, -ty), tk));
      }
      if (Math.abs(area) > 60 && r() < 0.6) out.push(boxAt(cx - ox * 1.5, cy - oy * 1.5, h, 2.4, 2.3, 2.4, th, wall.clone().multiplyScalar(0.95))); // stair head room
      if (Math.abs(area) > 80 && r() < 0.35) out.push(boxAt(cx + oy * 2.5, cy - ox * 2.5, h + 0.2, 2.2, 0.08, 1.2, th, tc('#26364d'), 0.5)); // solar panel
    }
  }
  return out;
}

