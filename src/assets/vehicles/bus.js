import { col, box, Parts, GLASS, HEAD, TAIL } from '../geo.js';

export function busShape(o) {
  const { L, W, H, wb, r = 0.5 } = o, hb = L / 2, t = new Parts();
  t.pb(L, 0.95, W, 0, 0.7, 0);
  t.pb(L - 0.1, H - 2.45, W - 0.04, 0, H - (H - 2.45) / 2, 0);
  t.d(box(L - 0.6, 1.4, W + 0.03, -0.1, 1.7, 0, GLASS));
  t.d(box(0.06, 1.3, W - 0.3, hb + 0.01, 1.75, 0, GLASS));
  t.db(0.14, 0.3, W, hb - 0.05, 0.5, 0).db(0.14, 0.3, W, -hb + 0.05, 0.5, 0);
  for (const s of [1, -1]) { t.db(0.06, 0.2, 0.4, hb + 0.01, 0.95, s * W * 0.34, HEAD); t.db(0.06, 0.2, 0.4, -hb - 0.01, 1.0, s * W * 0.34, TAIL); }
  t.db(0.5, 0.18, 1.2, 0.5, H + 0.09, 0, col('#d8d8d4')); // roof AC unit
  const fx = hb - 1.6, rx = fx - wb, z = W / 2 - 0.15;
  t.wheel(fx, z, r, 0.3, true).wheel(fx, -z, r, 0.3, true).wheel(rx, z, r, 0.3).wheel(rx, -z, r, 0.3);
  return t;
}
