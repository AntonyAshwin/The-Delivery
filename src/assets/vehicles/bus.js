import { mirror, AMBER, CHROME, BLACK } from './detail.js';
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
  // window pillars, passenger door on the left, mirrors, destination board, wipers, skirt
  for (let x = -hb + 0.8; x < hb - 1.4; x += 1.15) t.pb(0.07, 1.45, W + 0.05, x, 1.7, 0);
  t.pb(L - 0.4, 0.06, W + 0.05, -0.1, 2.42, 0).pb(L - 0.4, 0.06, W + 0.05, -0.1, 0.98, 0);
  t.d(box(1.15, 1.95, 0.05, hb - 2.1, 1.35, -(W / 2 + 0.02), col('#1d2730')));
  t.db(0.04, 1.95, 0.05, hb - 2.1, 1.35, -(W / 2 + 0.045), col('#8a8d92'));
  t.db(0.06, 0.26, W * 0.7, hb + 0.01, H - 0.3, 0, col('#101010')).db(0.07, 0.1, W * 0.5, hb + 0.02, H - 0.3, 0, AMBER);
  t.db(0.03, 0.03, 1.0, hb + 0.02, 1.35, 0.5, BLACK).db(0.03, 0.03, 1.0, hb + 0.02, 1.35, -0.5, BLACK);
  t.db(0.04, 0.5, W * 0.55, hb + 0.01, 0.55, 0, BLACK); // grille
  t.db(L - 1, 0.1, W + 0.03, 0, 0.35, 0, col('#232325')); // skirt
  for (const s of [1, -1]) {
    mirror(t, hb - 0.35, 2.25, s * (W / 2 + 0.35), 2.2);
    t.db(0.3, 0.04, 0.04, hb - 2.4, 1.55, s * (W / 2 + 0.03), CHROME); // grab rail
    t.db(0.12, 0.05, 0.05, -hb - 0.06, 0.4, s * 0.8, CHROME); // exhaust
  }
  const fx = hb - 1.6, rx = fx - wb, z = W / 2 - 0.15;
  t.wheel(fx, z, r, 0.3, true).wheel(fx, -z, r, 0.3, true).wheel(rx, z, r, 0.3).wheel(rx, -z, r, 0.3);
  return t;
}
