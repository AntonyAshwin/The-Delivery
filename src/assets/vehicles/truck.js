import { mirror, CHROME, BLACK } from './detail.js';
import { col, prism, Parts, WHITE, GLASS, HEAD, TAIL } from '../geo.js';

export function truckShape(o) {
  const { L, W, H = 1.85, wb, r = 0.32 } = o, hb = L / 2, t = new Parts();
  t.pb(L, 0.15, W, 0, 0.55, 0); // chassis deck
  t.p(prism([[hb - 1.35, 0.6], [hb - 1.35, 1.35], [hb - 1.0, H], [hb - 0.1, H], [hb, 1.3], [hb, 0.6]], W, WHITE));
  t.d(prism([[hb - 1.3, 1.3], [hb - 1.0, H - 0.1], [hb - 0.15, H - 0.1], [hb - 0.05, 1.3]], W * 0.92, GLASS));
  t.pb(L - 1.5, 0.55, 0.06, -0.7, 0.9, W / 2 - 0.03).pb(L - 1.5, 0.55, 0.06, -0.7, 0.9, -W / 2 + 0.03).pb(0.06, 0.55, W, -hb + 0.03, 0.9, 0);
  t.db(0.12, 0.22, W, hb - 0.04, 0.45, 0);
  for (const s of [1, -1]) { t.db(0.06, 0.14, 0.28, hb + 0.005, 0.85, s * W * 0.3, HEAD); t.db(0.06, 0.14, 0.2, -hb - 0.005, 0.7, s * W * 0.4, TAIL); }
  // cab doors, handles, grille, mirrors, bed rails and corner posts
  for (const s of [1, -1]) {
    const zs = s * (W / 2 + 0.004);
    t.db(0.018, 0.6, 0.012, hb - 1.25, 1.0, zs, col('#3c3c3f')).db(0.018, 0.6, 0.012, hb - 0.12, 1.0, zs, col('#3c3c3f'));
    t.db(0.14, 0.035, 0.035, hb - 0.45, 1.1, s * (W / 2 + 0.02), CHROME);
    mirror(t, hb - 1.15, 1.45, s * (W / 2 + 0.17), 1.5);
    t.pb(L - 1.5, 0.05, 0.08, -0.7, 1.2, s * (W / 2 - 0.03)); // top rail
    for (const x of [hb - 1.45, -hb + 0.05]) t.pb(0.07, 0.65, 0.07, x, 0.88, s * (W / 2 - 0.03)); // posts
    t.db(0.05, 0.08, 0.12, -hb - 0.02, 1.0, s * 0.55, CHROME); // tailgate latch
    t.db(0.12, 0.04, 0.04, -hb - 0.05, 0.42, s * 0.6, CHROME); // exhaust
  }
  t.pb(0.07, 0.05, W - 0.06, -hb + 0.05, 1.2, 0);
  t.db(0.03, 0.3, W * 0.6, hb + 0.01, 0.95, 0, BLACK);
  t.db(0.03, 0.03, W * 0.6, hb + 0.012, 1.14, 0, CHROME);
  const fx = hb - 0.85, rx = fx - wb, z = W / 2 - 0.08;
  t.wheel(fx, z, r, 0.2, true).wheel(fx, -z, r, 0.2, true).wheel(rx, z, r).wheel(rx, -z, r);
  return t;
}
