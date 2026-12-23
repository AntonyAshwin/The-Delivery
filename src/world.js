import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { vehicleGeometry, pickWeighted, VEHICLE_BY_ID } from './vehicles.js';
import { Obstacles, Grid, corners, bbox, pointInPoly, CAR, obbOverlap } from './sim.js';

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const tc = (hex) => new THREE.Color(hex);

// Palettes approximating what Bengaluru neighbourhoods look like from above (grey/terracotta/pastel)
const ROOFS = ['#9a9a95', '#8a8a86', '#a8a49b', '#b5573b', '#a65c42', '#d6d1c4', '#7e8a92', '#5f86ad', '#a2674a', '#c9c3b2', '#6f8f6a'];
const WALLS = ['#e8e0cf', '#d9c9a8', '#cfd8d9', '#e6c7b8', '#f0ebe0', '#c9b08a', '#b9c7b0', '#d8d0c8', '#e2d2a0', '#f3efe6', '#f3efe6', '#f2e3a6', '#efc9c4', '#c9dfc2', '#bcd3e6', '#e8c9a0', '#f0dfa8'];
const ACCENTS = ['#e0703f', '#d9604f', '#8a2f2a', '#6e9b3a', '#b8442f', '#e0703f', '#5a6a8a'];
export const CAR_COLORS = ['#f2f2f0', '#f2f2f0', '#f2f2f0', '#c9ccd1', '#c9ccd1', '#6b6f76', '#1d1f22', '#a82a2a', '#2f4e86', '#cdbfa0', '#e9b42c'];

// Instanced vehicles of many types. list[i] = {veh, color}; setPose(i, ...) keeps the same API for every type.
export class CarSet {
  constructor(scene, list) {
    this.n = list.length;
    this.groups = new Map();
    this.slot = new Array(list.length);
    list.forEach((it, i) => {
      let g = this.groups.get(it.veh.id);
      if (!g) this.groups.set(it.veh.id, (g = { veh: it.veh, items: [] }));
      this.slot[i] = [g, g.items.length];
      g.items.push(it.color);
    });
    this.m = new THREE.Matrix4();
    for (const g of this.groups.values()) {
      const geo = vehicleGeometry(g.veh), n = g.items.length;
      g.paint = new THREE.InstancedMesh(geo.paint, new THREE.MeshLambertMaterial(), n);
      g.dark = new THREE.InstancedMesh(geo.dark, new THREE.MeshLambertMaterial({ vertexColors: true }), n);
      g.items.forEach((c, k) => g.paint.setColorAt(k, tc(c)));
      for (const m of [g.paint, g.dark]) { m.castShadow = true; m.frustumCulled = false; scene.add(m); }
    }
  }
  setPose(i, x, y, th) {
    this.m.makeRotationY(th).setPosition(x, 0, -y);
    const [g, k] = this.slot[i];
    g.paint.setMatrixAt(k, this.m);
    g.dark.setMatrixAt(k, this.m);
  }
  commit() {
    for (const g of this.groups.values()) g.paint.instanceMatrix.needsUpdate = g.dark.instanceMatrix.needsUpdate = true;
  }
}

function flatPoly(pts, y, color, scene) {
  const shape = new THREE.Shape(pts.map(([x, yy]) => new THREE.Vector2(x, yy)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color }));
  m.receiveShadow = true;
  scene.add(m);
}

const GLASS = ['#3d5163', '#34495a', '#4a6275', '#2f4050'];
const TANKS = ['#1c1c1e', '#1c1c1e', '#e8e0cc', '#e8e0cc', '#2a62b0', '#2a62b0', '#e3b92a', '#e3b92a'];

function colored(g, c) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// box centred at map (x,y) with base at height y0, rotated to heading th (map angle)
function boxAt(x, y, y0, sx, sy, sz, th, c, tiltZ = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz).translate(0, sy / 2, 0);
  if (tiltZ) g.rotateZ(tiltZ);
  g.rotateY(th).translate(x, y0, -y);
  return colored(g, c);
}

// windows, floor ledges, balconies, parapet, water tank, stair room, solar panels
function buildingDetails(pts0, h, wall, roof, r, onMain = () => false) {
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
  const glass = tc(pick(r, GLASS)), frame = tc('#f1eee6'), ledge = tc(pick(r, ACCENTS)), railing = tc('#9db8c0');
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

export function buildWorld(map, scene) {
  const r = rng(20240607);
  const world = { map };

  // ---------- buildings ----------
  const bs = map.buildings.map((b) => ({ pts: b.pts, h: b.h }));
  const obstacles = new Obstacles(bs);
  world.obstacles = obstacles;

  const mainSegs = [];
  for (const rd of map.roads) {
    if (!(rd.cls === 'secondary' || rd.cls === 'tertiary' || rd.w >= 10)) continue;
    for (let k = 0; k < rd.pts.length - 1; k++) mainSegs.push([rd.pts[k], rd.pts[k + 1], rd.w / 2]);
  }
  const onMain = (x, y) => {
    for (const [a, b, hw] of mainSegs) {
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      if (Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) - hw < 9) return true;
    }
    return false;
  };
  world.onMain = onMain;

  const CH = 150;
  const chunks = new Map();
  bs.forEach((b, i) => {
    const floors = pick(r, [1, 2, 2, 3, 3, 3, 4]);
    const h = Math.min(16, b.h || floors * 3.1 + 0.3);
    const roof = tc(pick(r, ROOFS)), wall = tc(pick(r, WALLS));
    let g;
    try {
      const shape = new THREE.Shape(b.pts.map(([x, y]) => new THREE.Vector2(x, y)));
      g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    } catch { return; }
    g.rotateX(-Math.PI / 2);
    g.deleteAttribute('uv');
    const n = g.attributes.normal, col = new Float32Array(n.count * 3);
    for (let k = 0; k < n.count; k++) {
      const c = n.getY(k) > 0.5 ? roof : wall;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const [x0, y0] = b.bb;
    const ck = Math.floor(x0 / CH) + ',' + Math.floor(y0 / CH);
    if (!chunks.has(ck)) chunks.set(ck, []);
    chunks.get(ck).push(g);
    for (const eg of buildingDetails(b.pts, h, wall, roof, r, onMain)) chunks.get(ck).push(eg);
  });
  const bMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const gs of chunks.values()) {
    const m = new THREE.Mesh(mergeGeometries(gs), bMat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }

  // ---------- ground + green areas ----------
  const groundSize = Math.max(4000, (map.radius || 800) * 5);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#b3a98f' }));
  ground.receiveShadow = true;
  scene.add(ground);
  const GREEN = { wood: '#4a7d3c', forest: '#4a7d3c', scrub: '#7b9150', grass: '#79a24b', recreation_ground: '#8fb35c', park: '#79a24b', garden: '#6f9a46', playground: '#a9a07f' };
  for (const gz of map.green) try { flatPoly(gz.pts, 0.03, GREEN[gz.kind] || '#79a24b', scene); } catch {}

  // ---------- roads ----------
  const sh = [], as = [], ln = [];
  const tri = (arr, a, b, c, d, y) => {
    arr.push(a[0], y, -a[1], b[0], y, -b[1], c[0], y, -c[1], a[0], y, -a[1], c[0], y, -c[1], d[0], y, -d[1]);
  };
  const ribbon = (arr, p, q, hw, y) => {
    const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * hw, ny = (dx / l) * hw;
    tri(arr, [p[0] + nx, p[1] + ny], [p[0] - nx, p[1] - ny], [q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny], y);
  };
  const disc = (arr, p, rad, y) => {
    const N = 10;
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
      arr.push(p[0], y, -p[1], p[0] + Math.cos(a0) * rad, y, -(p[1] + Math.sin(a0) * rad), p[0] + Math.cos(a1) * rad, y, -(p[1] + Math.sin(a1) * rad));
    }
  };
  const roadGrid = new Grid(), segs = [];
  for (const rd of map.roads) {
    const hw = rd.w / 2;
    for (let k = 0; k < rd.pts.length; k++) {
      const p = rd.pts[k];
      disc(sh, p, hw + 0.5, 0.05); disc(as, p, hw, 0.07);
      if (k < rd.pts.length - 1) {
        const q = rd.pts[k + 1];
        ribbon(sh, p, q, hw + 0.5, 0.05); ribbon(as, p, q, hw, 0.07);
        if (rd.w >= 9.5) ribbon(ln, p, q, 0.08, 0.09);
        segs.push({ p, q, hw });
        roadGrid.add(segs.length - 1, Math.min(p[0], q[0]) - hw - 2, Math.min(p[1], q[1]) - hw - 2, Math.max(p[0], q[0]) + hw + 2, Math.max(p[1], q[1]) + hw + 2);
      }
    }
  }
  const mk = (arr, color) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
    m.receiveShadow = true;
    scene.add(m);
  };
  mk(sh, '#8f8a7c'); mk(as, '#4c4d52'); mk(ln, '#d9d3a8');

  // signed clearance from the nearest road edge (negative = on a road)
  const clearance = (x, y) => {
    let best = Infinity;
    for (const i of roadGrid.query(x, y, x, y)) {
      const { p, q, hw } = segs[i];
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t) - hw);
    }
    return best;
  };
  world.clearance = clearance;

  // ---------- road graph (for traffic and mission points) ----------
  const nodes = new Map();
  const node = (id, p) => { let n = nodes.get(id); if (!n) nodes.set(id, (n = { id, x: p[0], y: p[1], out: [], deg: 0 })); return n; };
  const parent = new Map();
  const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
  for (const rd of map.roads) {
    if (rd.cls === 'track') continue;
    const lane = rd.w >= 7.5 ? (rd.w / 2) * 0.31 : 0;
    for (let k = 0; k < rd.pts.length - 1; k++) {
      const A = node(rd.ids[k], rd.pts[k]), B = node(rd.ids[k + 1], rd.pts[k + 1]);
      const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      A.deg++; B.deg++;
      if (!parent.has(A.id)) parent.set(A.id, A.id);
      if (!parent.has(B.id)) parent.set(B.id, B.id);
      parent.set(find(A.id), find(B.id));
      if (rd.one >= 0) A.out.push({ from: A, to: B, len, dx: dx / len, dy: dy / len, lane, w: rd.w });
      if (rd.one <= 0) B.out.push({ from: B, to: A, len, dx: -dx / len, dy: -dy / len, lane, w: rd.w });
    }
  }
  const comp = new Map();
  for (const n of nodes.values()) { const c = find(n.id); comp.set(c, (comp.get(c) || 0) + 1); n.comp = c; }
  let big = null;
  for (const [c, k] of comp) if (!big || k > comp.get(big)) big = c;
  world.nodes = [...nodes.values()];
  world.mainComp = big;

  // ---------- parked cars ----------
  const parked = [];
  const rr = rng(99);
  for (const rd of map.roads) {
    if (rd.w < 6 || rd.cls === 'track') continue;
    const hw = rd.w / 2, off = hw - 0.95;
    for (let k = 0; k < rd.pts.length - 1; k++) {
      const p = rd.pts[k], q = rd.pts[k + 1];
      const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
      if (len < 10) continue;
      const ux = dx / len, uy = dy / len;
      for (let s = 7 + rr() * 2; s < len - 7; s += 4.9 + rr() * 1.2) {
        for (const side of [1, -1]) {
          if (rr() > 0.85) continue;
          const cx = p[0] + ux * s + -uy * off * side, cy = p[1] + uy * s + ux * off * side;
          // side=+1 is the left of travel, where cars face along travel (left-hand traffic)
          const th = Math.atan2(uy, ux) + (side > 0 ? 0 : Math.PI) + (rr() - 0.5) * 0.06;
          const v = pickWeighted(rr, 'wParked');
          const cs = corners(cx, cy, th, v.L + 0.3, v.W + 0.2);
          if (obstacles.hitsBuilding(cs) || obstacles.hitsRect(cs)) continue;
          obstacles.addRect(corners(cx, cy, th, v.L, v.W));
          parked.push([cx, cy, th, v, v.colors[Math.floor(rr() * v.colors.length)]]);
        }
      }
    }
  }
  world.parkedCount = parked.length;
  world.parkedSet = new CarSet(scene, parked.map((p) => ({ veh: p[3], color: p[4] })));
  parked.forEach(([x, y, th], i) => world.parkedSet.setPose(i, x, y, th));
  world.parkedSet.commit();

  // ---------- trees and bushes ----------
  const tr = rng(7);
  const treePts = [], bushPts = [];
  const free = (x, y, m, clr) => {
    if (clearance(x, y) < clr) return false;
    for (const [dx, dy] of [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]]) if (obstacles.inBuilding(x + dx, y + dy)) return false;
    return true;
  };
  for (const rd of map.roads) {
    if (rd.w < 4 || rd.cls === 'track') continue;
    const hw = rd.w / 2;
    for (let k = 0; k < rd.pts.length - 1; k++) {
      const p = rd.pts[k], q = rd.pts[k + 1];
      const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len, uy = dy / len;
      for (let s = tr() * 6; s < len; s += 8 + tr() * 8)
        for (const side of [1, -1]) {
          const o = hw + 1.4 + tr() * 2.2;
          const x = p[0] + ux * s - uy * o * side, y = p[1] + uy * s + ux * o * side;
          if (tr() < 0.4 && free(x, y, 2.5, 1.2)) treePts.push([x, y, 0]);
          const ob = hw + 0.9 + tr() * 1.5;
          const bx = p[0] + ux * (s + 3) - uy * ob * side, by = p[1] + uy * (s + 3) + ux * ob * side;
          if (tr() < 0.3 && !world.onMain(bx, by) && free(bx, by, 0.8, 0.5)) bushPts.push([bx, by]);
        }
    }
  }
  const R = (map.radius || 800) + 20;
  for (let i = 0; i < 9000; i++) {
    const a = tr() * Math.PI * 2, d = Math.sqrt(tr()) * R;
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    if (tr() < 0.6) { if (free(x, y, 2.5, 1.5)) treePts.push([x, y, 0]); }
    else if (!onMain(x, y) && free(x, y, 0.8, 0.5)) bushPts.push([x, y]);
  }
  for (const gz of map.green) {
    const [x0, y0, x1, y1] = bbox(gz.pts);
    const dens = gz.kind === 'wood' || gz.kind === 'forest' ? 1 / 45 : gz.kind === 'scrub' ? 1 / 70 : 1 / 160;
    const area = (x1 - x0) * (y1 - y0);
    for (let i = 0; i < Math.min(900, area * dens * 1.5); i++) {
      const x = x0 + tr() * (x1 - x0), y = y0 + tr() * (y1 - y0);
      if (!pointInPoly(x, y, gz.pts) || !free(x, y, 2.2, 1.2)) continue;
      if (gz.kind === 'scrub' && tr() < 0.7) bushPts.push([x, y]); else treePts.push([x, y, 0]);
    }
  }
  const trunkG = new THREE.CylinderGeometry(0.18, 0.3, 1, 6).translate(0, 0.5, 0);
  const crownG = new THREE.IcosahedronGeometry(1, 1).translate(0, 0, 0);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({ color: '#5b4330' }), treePts.length);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ flatShading: true }), treePts.length);
  const GREENS = ['#3f7a2f', '#4d8a36', '#2f6a2a', '#5f9a3c', '#386f32', '#6f9d3a'];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Pv = new THREE.Vector3();
  treePts.forEach(([x, y], i) => {
    const h = 5.5 + tr() * 3.5, cr = 2 + tr() * 1.4;
    M.compose(Pv.set(x, 0, -y), Q, S.set(1, h * 0.55, 1)); trunks.setMatrixAt(i, M);
    M.compose(Pv.set(x, h - cr * 0.5, -y), Q, S.set(cr, cr * 0.85, cr)); crowns.setMatrixAt(i, M);
    crowns.setColorAt(i, tc(pick(tr, GREENS)));
    obstacles.addTree(x, y, 0.35);
  });
  trunks.castShadow = crowns.castShadow = true;
  scene.add(trunks, crowns);
  const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ flatShading: true }), bushPts.length);
  bushPts.forEach(([x, y], i) => {
    const s = 0.6 + tr() * 0.6;
    M.compose(Pv.set(x, s * 0.55, -y), Q, S.set(s * 1.2, s * 0.8, s * 1.2)); bushes.setMatrixAt(i, M);
    bushes.setColorAt(i, tc(pick(tr, ['#34692c', '#46803a', '#5a8f3a', '#2d5c2a', '#7a9c3d'])));
  });
  bushes.castShadow = true;
  scene.add(bushes);
  // ---------- street furniture: poles + overhead wires, parked two-wheelers ----------
  const fr = rng(555);
  const poles = [], wires = [], cross = [], bikes = [], autos = [];
  let noPole = 0;
  // a wire may only run between two poles if its whole length (and the width of the bundle) is outside every building
  const wireClear = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    for (let d = 0.3; d < l - 0.3; d += 0.4) {
      const x = a[0] + dx * (d / l), y = a[1] + dy * (d / l);
      for (const o of [-0.3, 0, 0.3]) if (obstacles.inBuilding(x + nx * o, y + ny * o)) return false;
    }
    return true;
  };
  for (const rd of map.roads) {
    if (rd.w < 3 || rd.cls === 'track') continue;
    const hw = rd.w / 2, side = fr() < 0.5 ? 1 : -1;
    let prev = null; const before = poles.length;
    for (let k = 0; k < rd.pts.length - 1; k++) {
      const p = rd.pts[k], q = rd.pts[k + 1];
      const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len, uy = dy / len;
      const last = k === rd.pts.length - 2;
      const stations = [];
      for (let s = k === 0 ? Math.min(1.5, len / 2) : 2 + fr() * 4; s < len; s += 11 + fr() * 4) stations.push(s);
      if (last && len > 3) stations.push(len - 1.5);
      for (const s0 of stations) {
        let x = 0, y = 0, ok = false, usd = side, s = s0;
        const ok1 = (px, py) => clearance(px, py) > 0.2 && !obstacles.inBuilding(px, py) && !obstacles.hitsRect(corners(px, py, 0, 1, 1));
        // try the station, then nearby positions along the road
        for (const ds of [0, 1.5, -1.5, 3, -3, 5, -5]) {
          s = Math.max(0, Math.min(len, s0 + ds));
          const at = (sd, d) => [p[0] + ux * s - uy * d * sd, p[1] + uy * s + ux * d * sd];
          // hug the building wall: first free spot whose outer neighbour is inside a building
          for (const sd of [side, -side]) {
            for (let d = hw + 0.15; d < hw + 4 && !ok; d += 0.15) {
              const [px, py] = at(sd, d), [qx, qy] = at(sd, d + 0.4);
              if (ok1(px, py) && obstacles.inBuilding(qx, qy)) { x = px; y = py; usd = sd; ok = true; }
            }
            if (ok) break;
          }
          // no wall nearby: fall back to the kerb
          for (const [sd, off] of [[side, 0.9], [-side, 0.9], [side, 0.4], [-side, 0.4], [side, 0.1], [-side, 0.1], [side, 1.6], [-side, 1.6], [side, 2.5], [-side, 2.5]]) {
            if (ok) break;
            const [px, py] = at(sd, hw + off);
            if (ok1(px, py)) { x = px; y = py; usd = sd; ok = true; }
          }
          if (ok) break;
        }
        if (!ok) continue;
        poles.push([x, y]); obstacles.addTree(x, y, 0.18);
        if (prev && Math.hypot(prev[0] - x, prev[1] - y) < 34 && wireClear(prev, [x, y])) wires.push([prev, [x, y]]);
        // cross-street span to the opposite kerb
        if (fr() < 0.6) {
          const ox = x + uy * (rd.w + 1.8) * usd, oy = y - ux * (rd.w + 1.8) * usd;
          if (clearance(ox, oy) > 0.2 && !obstacles.inBuilding(ox, oy) && !obstacles.hitsRect(corners(ox, oy, 0, 1, 1))) {
            if (wireClear([x, y], [ox, oy])) {
              poles.push([ox, oy]); obstacles.addTree(ox, oy, 0.18);
              cross.push([[x, y], [ox, oy]]);
            }
          }
        }
        prev = [x, y];
      }
      for (let s = 3 + fr() * 4; s < len - 2; s += 7 + fr() * 9) {
        const sd = fr() < 0.5 ? 1 : -1, o = hw - 0.55;
        const x = p[0] + ux * s - uy * o * sd, y = p[1] + uy * s + ux * o * sd;
        const th = Math.atan2(uy, ux) + (fr() < 0.5 ? 0 : Math.PI);
        const cs = corners(x, y, th, 2.0, 0.8);
        if (obstacles.hitsBuilding(cs) || obstacles.hitsRect(cs)) continue;
        obstacles.addRect(corners(x, y, th, 1.9, 0.6));
        bikes.push([x, y, th]);
      }
      if (rd.w >= 6) for (let s = 8 + fr() * 12; s < len - 4; s += 30 + fr() * 40) {
        const sd = fr() < 0.5 ? 1 : -1, o = hw - 0.95;
        const x = p[0] + ux * s - uy * o * sd, y = p[1] + uy * s + ux * o * sd;
        const th = Math.atan2(uy, ux) + (sd > 0 ? 0 : Math.PI);
        const cs = corners(x, y, th, 2.8, 1.5);
        if (obstacles.hitsBuilding(cs) || obstacles.hitsRect(cs)) continue;
        obstacles.addRect(corners(x, y, th, 2.6, 1.35));
        autos.push([x, y, th]);
      }
    }
    if (poles.length === before) noPole++;
  }
  world.noPoleRoads = noPole;
  world.poles = poles; world.wires = wires; world.crossWires = cross;
  if (poles.length) {
    const pg = new THREE.CylinderGeometry(0.1, 0.14, 8, 6).translate(0, 4, 0);
    const pm = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial({ color: '#7d7a72' }), poles.length);
    const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.12, 1.8).translate(0, 7.4, 0), new THREE.MeshLambertMaterial({ color: '#5a5750' }), poles.length);
    poles.forEach(([x, y], i) => { const m = new THREE.Matrix4().makeTranslation(x, 0, -y); pm.setMatrixAt(i, m); arm.setMatrixAt(i, m); });
    pm.castShadow = true;
    scene.add(pm, arm);
    const lp = [];
    const span = (a, b, h0, ox, oy, sag) => {
      let px = a[0] + ox, py = a[1] + oy, pz = h0;
      const N = 4;
      for (let i = 1; i <= N; i++) {
        const t = i / N, x = a[0] + (b[0] - a[0]) * t + ox, y = a[1] + (b[1] - a[1]) * t + oy, z = h0 - sag * 4 * t * (1 - t);
        lp.push(px, pz, -py, x, z, -y);
        px = x; py = y; pz = z;
      }
    };
    // every wire starts and ends exactly on a pole, at the same attach height on both ends
    for (const [a, b] of wires) {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
      for (let j = 0; j < 9; j++) {
        const o = (j % 3 - 1) * 0.14;
        span([a[0] + nx * o, a[1] + ny * o], [b[0] + nx * o, b[1] + ny * o], 7.4 - j * 0.28, 0, 0, 0.25 + (j % 4) * 0.12);
      }
    }
    for (const [a, b] of cross) {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
      for (let j = 0; j < 4; j++) {
        const o = (j % 2 ? 0.1 : -0.1);
        span([a[0] + nx * o, a[1] + ny * o], [b[0] + nx * o, b[1] + ny * o], 7.1 - j * 0.3, 0, 0, 0.3 + (j % 3) * 0.1);
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#1e1e1e' })));
  }
  if (bikes.length) {
    const veh = VEHICLE_BY_ID.parkedbike, fr2 = rng(77);
    const set = new CarSet(scene, bikes.map(() => ({ veh, color: veh.colors[Math.floor(fr2() * veh.colors.length)] })));
    bikes.forEach(([x, y, th], i) => set.setPose(i, x, y, th));
    set.commit();
  }
  if (autos.length) {
    const veh = VEHICLE_BY_ID.auto, fr3 = rng(78);
    const set = new CarSet(scene, autos.map(() => ({ veh, color: veh.colors[Math.floor(fr3() * veh.colors.length)] })));
    autos.forEach(([x, y, th], i) => set.setPose(i, x, y, th));
    set.commit();
  }
  world.stats = { buildings: bs.length, roads: map.roads.length, trees: treePts.length, bushes: bushPts.length, parked: parked.length };
  return world;
}
