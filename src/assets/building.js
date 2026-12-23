// Building facade details: windows, balconies, ledges, shopfronts, compound walls, pots and rooftop clutter.
import * as THREE from 'three';
import { pointInPoly } from '../sim.js';
import { col as tc, pick } from './geo.js';
import { WALLS, ACCENTS, WINDOW_GLASS, TANKS } from './palettes.js';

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
export function buildingDetails(pts0, h, wall, roof, r, onMain = () => false) {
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
  const glass = tc(pick(r, WINDOW_GLASS)), frame = tc('#f1eee6'), ledge = tc(pick(r, ACCENTS)), railing = tc('#9db8c0');
  const par = [], pos = [], nor = [], col = [];
  const quad = (a, b, c, d, nx, nz, color) => {
    for (const p of [a, b, c, a, c, d]) { pos.push(p[0], p[1], p[2]); nor.push(nx, 0, nz); col.push(color.r, color.g, color.b); }
  };
  const OFF = 0.04;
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
      seg(gs - gw / 2, gs + gw / 2, 1.4, tc('#4b5157'), th, 0.06);
      seg(gs - gw / 2 - 0.12, gs - gw / 2, 1.5, wc, th, 0.3);
      seg(gs + gw / 2, gs + gw / 2 + 0.12, 1.5, wc, th, 0.3);
    }
    if (!com) for (let k = 0; k < 2; k++) if (r() < 0.5) {
      const s2 = r() * len, px = p[0] + ux * s2 + nx * 0.55, py = p[1] + uy * s2 + ny * 0.55;
      par.push(colored(new THREE.CylinderGeometry(0.2, 0.15, 0.35, 7).translate(px, 0.18, -py), tc('#a5593a')));
      par.push(colored(new THREE.IcosahedronGeometry(0.28, 0).translate(px, 0.55, -py), tc(pick(r, ['#3f7a2f', '#4d8a36', '#2f6a2a']))));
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
        winBudget--;
        if (f > 0 && r() < 0.35) par.push(boxAt(bx + nx * 0.45, by + ny * 0.45, lv(f) + 0.15, w + 0.9, 0.14, 0.9, th, ledge), boxAt(bx + nx * 0.88, by + ny * 0.88, lv(f) + 0.3, w + 0.9, 0.9, 0.06, th, railing));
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

