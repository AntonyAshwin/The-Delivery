import * as THREE from 'three';
import { weather } from './graphics.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { vehicleGeometry, pickWeighted, VEHICLE_BY_ID } from './vehicles.js';
import { col as tc, pick } from './assets/geo.js';
import { ROOFS, WALLS, TREE_GREENS, BUSH_GREENS } from './assets/palettes.js';
import { treeGeometry, bushGeometry, palmGeometry, TRUNK_COLOR } from './assets/tree.js';
import { poleGeometry, POLE_COLORS } from './assets/pole.js';
import { buildingDetails } from './assets/building.js';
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
      g.paint = new THREE.InstancedMesh(geo.paint, weather(new THREE.MeshPhysicalMaterial({ roughness: 0.28, metalness: 0.55, clearcoat: 0.8, clearcoatRoughness: 0.08 }), { grain: 0.05, patch: 0.06, grime: 0.22, scale: 5 }), n);
      g.dark = new THREE.InstancedMesh(geo.dark, weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }), { grain: 0.18, patch: 0.05, grime: 0.2, scale: 4 }), n);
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
  const m = new THREE.Mesh(g, weather(new THREE.MeshStandardMaterial({ color, roughness: 1 }), { grain: 0.25, patch: 0.2, scale: 0.8 }));
  m.receiveShadow = true;
  scene.add(m);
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
  const roadSegs = [];
  for (const rd of map.roads) for (let k = 0; k < rd.pts.length - 1; k++) roadSegs.push([rd.pts[k], rd.pts[k + 1], rd.w / 2]);
  const roadDist = (x, y) => {
    let best = Infinity;
    for (const [a, b, hw] of roadSegs) {
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      best = Math.min(best, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) - hw);
    }
    return best;
  };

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
    for (const eg of buildingDetails(b.pts, h, wall, roof, r, onMain, roadDist)) chunks.get(ck).push(eg);
  });
  const bMat = weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), { grain: 0.16, patch: 0.2, grime: 0.3, scale: 1.4, streak: 0.14 });
  for (const gs of chunks.values()) {
    const m = new THREE.Mesh(mergeGeometries(gs), bMat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }

  // ---------- ground + green areas ----------
  const groundSize = Math.max(4000, (map.radius || 800) * 5);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize).rotateX(-Math.PI / 2), weather(new THREE.MeshStandardMaterial({ color: '#b3a98f', roughness: 1 }), { grain: 0.18, patch: 0.2, scale: 0.7 }));
  ground.receiveShadow = true;
  scene.add(ground);
  const GREEN = { wood: '#4a7d3c', forest: '#4a7d3c', scrub: '#7b9150', grass: '#79a24b', recreation_ground: '#8fb35c', park: '#79a24b', garden: '#6f9a46', playground: '#a9a07f' };
  for (const gz of map.green) try { flatPoly(gz.pts, 0.03, GREEN[gz.kind] || '#79a24b', scene); } catch {}

  // ---------- roads ----------
  const shM = [], asM = [], ln = [], shS = [], asS = [];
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
    // side streets are worn concrete with paver edges; main roads are asphalt
    const main = rd.w >= 9.5 || /primary|secondary|tertiary|trunk/.test(rd.cls || '');
    const sh = main ? shM : shS, as = main ? asM : asS, ext = main ? 0.5 : 0.9;
    // distinct layer heights so overlapping main/side roads at junctions don't z-fight:
    // side edge < main edge < side surface < main asphalt
    const shY = main ? 0.05 : 0.04, asY = main ? 0.07 : 0.06;
    for (let k = 0; k < rd.pts.length; k++) {
      const p = rd.pts[k];
      disc(sh, p, hw + ext, shY); disc(as, p, hw, asY);
      if (k < rd.pts.length - 1) {
        const q = rd.pts[k + 1];
        ribbon(sh, p, q, hw + ext, shY); ribbon(as, p, q, hw, asY);
        if (rd.w >= 9.5) ribbon(ln, p, q, 0.08, 0.09);
        segs.push({ p, q, hw });
        roadGrid.add(segs.length - 1, Math.min(p[0], q[0]) - hw - 2, Math.min(p[1], q[1]) - hw - 2, Math.max(p[0], q[0]) + hw + 2, Math.max(p[1], q[1]) + hw + 2);
      }
    }
  }
  const mk = (arr, color, opts) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, weather(new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: opts.rough }), opts));
    m.receiveShadow = true;
    scene.add(m);
  };
  mk(shM, '#8f8a7c', { rough: 0.95, grain: 0.15, patch: 0.12, scale: 1.5 });
  mk(asM, '#4c4d52', { rough: 0.9, grain: 0.22, patch: 0.14, scale: 3 });
  mk(shS, '#a58f80', { rough: 0.95, grain: 0.2, patch: 0.15, scale: 2.5, tile: 0.45 });
  mk(asS, '#a7a398', { rough: 0.92, grain: 0.14, patch: 0.22, scale: 1.2 });
  mk(ln, '#d9d3a8', { rough: 0.9, grain: 0.1, patch: 0.1, scale: 2 });

  // potholes and repair patches
  {
    const pr = rng(9090), pg = [];
    for (const rd of map.roads) {
      if (rd.w < 3 || rd.cls === 'track') continue;
      const main = rd.w >= 9.5 || /primary|secondary|tertiary|trunk/.test(rd.cls || '');
      for (let k = 0; k < rd.pts.length - 1; k++) {
        const p = rd.pts[k], q = rd.pts[k + 1], dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
        if (len < 2) continue;
        const ux = dx / len, uy = dy / len, th = Math.atan2(uy, ux);
        for (let s = pr() * 14; s < len; s += 12 + pr() * 22) {
          if (pr() < 0.45) continue;
          const o = (pr() * 2 - 1) * (rd.w / 2 - 0.9), cx = p[0] + ux * s - uy * o, cy = p[1] + uy * s + ux * o;
          const patch = pr() < 0.55;
          const add = (rx, rz, c, y) => {
            const g = new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2).scale(rx, 1, rz).rotateY(th).translate(cx, y, -cy);
            const cc = tc(c), n = g.attributes.position.count, ca = new Float32Array(n * 3);
            for (let i = 0; i < n; i++) { ca[i * 3] = cc.r; ca[i * 3 + 1] = cc.g; ca[i * 3 + 2] = cc.b; }
            g.setAttribute('color', new THREE.BufferAttribute(ca, 3));
            pg.push(g);
          };
          if (patch) add(0.8 + pr() * 1.4, 0.6 + pr() * 0.9, main ? '#5d5d61' : '#6d675e', 0.078);
          else { const r1 = 0.3 + pr() * 0.45; add(r1 * 1.5, r1 * 1.25, '#8c8474', 0.078); add(r1, r1 * 0.8, '#3b342d', 0.082); }
        }
      }
    }
    if (pg.length) {
      const m = new THREE.Mesh(mergeGeometries(pg), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.receiveShadow = true;
      scene.add(m);
    }
  }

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
  const palmPts = [];
  for (let i = treePts.length - 1; i >= 0; i--) if (tr() < 0.07) palmPts.push(treePts.splice(i, 1)[0]);
  const { trunk: trunkG, crown: crownG } = treeGeometry();
  const trunks = new THREE.InstancedMesh(trunkG, weather(new THREE.MeshStandardMaterial({ color: TRUNK_COLOR, roughness: 1 }), { grain: 0.5, patch: 0.3, scale: 2, stretch: 0.1 }), treePts.length);
  const crowns = new THREE.InstancedMesh(crownG, weather(new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.85 }), { grain: 0.4, patch: 0.25, scale: 1.2 }), treePts.length);
  const Y = new THREE.Vector3(0, 1, 0), Q2 = new THREE.Quaternion();
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Pv = new THREE.Vector3();
  treePts.forEach(([x, y], i) => {
    const h = 5.5 + tr() * 3.5, cr = 2 + tr() * 1.4;
    M.compose(Pv.set(x, 0, -y), Q, S.set(1, h * 0.55, 1)); trunks.setMatrixAt(i, M);
    M.compose(Pv.set(x, h - cr * 0.5, -y), Q, S.set(cr, cr * 0.85, cr)); crowns.setMatrixAt(i, M);
    crowns.setColorAt(i, tc(pick(tr, TREE_GREENS)));
    obstacles.addTree(x, y, 0.35);
  });
  trunks.castShadow = crowns.castShadow = true;
  scene.add(trunks, crowns);
  const bushes = new THREE.InstancedMesh(bushGeometry(), weather(new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.85 }), { grain: 0.4, patch: 0.25, scale: 2 }), bushPts.length);
  bushPts.forEach(([x, y], i) => {
    const s = 0.6 + tr() * 0.6;
    M.compose(Pv.set(x, s * 0.55, -y), Q, S.set(s * 1.2, s * 0.8, s * 1.2)); bushes.setMatrixAt(i, M);
    bushes.setColorAt(i, tc(pick(tr, BUSH_GREENS)));
  });
  bushes.castShadow = true;
  scene.add(bushes);
  if (palmPts.length) {
    const { trunk: pt, crown: pc } = palmGeometry();
    const ptm = new THREE.InstancedMesh(pt, weather(new THREE.MeshStandardMaterial({ color: '#7a6a55', roughness: 1 }), { grain: 0.3, patch: 0.2, scale: 3, stretch: 0.15 }), palmPts.length);
    const pcm = new THREE.InstancedMesh(pc, new THREE.MeshStandardMaterial({ color: '#4c8a37', roughness: 0.8, side: THREE.DoubleSide }), palmPts.length);
    palmPts.forEach(([x, y], i) => {
      const h = 7 + tr() * 4, sc = 0.9 + tr() * 0.4;
      M.compose(Pv.set(x, 0, -y), Q, S.set(1, h, 1)); ptm.setMatrixAt(i, M);
      Q2.setFromAxisAngle(Y, tr() * 6.28);
      M.compose(Pv.set(x, h, -y), Q2, S.set(sc, sc, sc)); pcm.setMatrixAt(i, M);
      pcm.setColorAt(i, tc(pick(tr, ['#4c8a37', '#5a9a3e', '#3f7a31'])));
      obstacles.addTree(x, y, 0.3);
    });
    ptm.castShadow = pcm.castShadow = true;
    scene.add(ptm, pcm);
  }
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
      const narrow = rd.w < 7, bikeSide = Math.floor(rd.pts[0][0]) & 1 ? 1 : -1;
      for (let s = 3 + fr() * 4; s < len - 2; s += narrow ? 2.4 + fr() * 3.2 : 7 + fr() * 9) {
        const sd = narrow && fr() < 0.75 ? bikeSide : fr() < 0.5 ? 1 : -1, o = hw - 0.55;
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
    const { post: pg, arm: armG, lamp: lampG, head: headG, box: boxG } = poleGeometry();
    const pm = new THREE.InstancedMesh(pg, weather(new THREE.MeshStandardMaterial({ color: POLE_COLORS.post, roughness: 0.95 }), { grain: 0.45, patch: 0.2, scale: 2, stretch: 0.08, grime: 0.2 }), poles.length);
    const arm = new THREE.InstancedMesh(armG, weather(new THREE.MeshStandardMaterial({ color: POLE_COLORS.arm, roughness: 0.45, metalness: 0.8 }), { grain: 0.15, patch: 0.2, scale: 3 }), poles.length);
    poles.forEach(([x, y], i) => { const m = new THREE.Matrix4().makeTranslation(x, 0, -y); pm.setMatrixAt(i, m); arm.setMatrixAt(i, m); });
    pm.castShadow = true;
    scene.add(pm, arm);
    // street-light arms (pointing at the road) and meter boxes on some poles
    const lampIdx = [], boxIdx = [];
    poles.forEach((_, i) => { if (i % 3 === 0) lampIdx.push(i); if (i % 4 === 1) boxIdx.push(i); });
    const faceRoad = ([x, y]) => {
      let best = 0, bc = Infinity;
      for (let a = 0; a < 8; a++) { const an = (a / 8) * Math.PI * 2, c = clearance(x + Math.cos(an) * 3, y + Math.sin(an) * 3); if (c < bc) { bc = c; best = an; } }
      return best;
    };
    const metal = () => new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.5, metalness: 0.8 });
    const lampM = new THREE.InstancedMesh(lampG, metal(), lampIdx.length);
    const headM = new THREE.InstancedMesh(headG, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.8, 2.1) }), lampIdx.length);
    const boxM = new THREE.InstancedMesh(boxG, new THREE.MeshStandardMaterial({ color: '#8e9396', roughness: 0.6, metalness: 0.4 }), boxIdx.length);
    const place = (mesh, list, k) => list.forEach((pi, j) => {
      const [x, y] = poles[pi], an = faceRoad(poles[pi]), m = new THREE.Matrix4().makeRotationY(an).setPosition(x, 0, -y);
      mesh.setMatrixAt(j, m);
    });
    place(lampM, lampIdx); place(headM, lampIdx); place(boxM, boxIdx);
    lampM.castShadow = boxM.castShadow = true;
    scene.add(lampM, headM, boxM);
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
