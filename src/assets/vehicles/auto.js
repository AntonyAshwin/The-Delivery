import { mirror, AMBER, CHROME, BLACK } from './detail.js';
import { col, box, Parts, GLASS, HEAD, TAIL } from '../geo.js';

export function autoShape(o) {
  const t = new Parts(), canvas = col('#1b1b1d'), seat = col('#2c2c30');
  t.db(2.3, 0.1, 1.0, -0.05, 0.38, 0, canvas); // chassis
  t.pb(1.55, 0.5, 1.3, -0.45, 0.65, 0); // passenger body below the seat
  t.pb(0.1, 1.0, 1.3, -1.25, 0.95, 0); // rear panel
  t.db(0.55, 0.22, 1.15, -0.8, 0.98, 0, seat); // seat
  t.db(0.1, 0.5, 1.15, -1.12, 1.3, 0, seat); // seat back
  for (const z of [0.6, -0.6]) { t.db(0.06, 0.75, 0.06, 0.2, 1.35, z, canvas); t.db(0.06, 0.75, 0.06, -1.2, 1.35, z, canvas); } // roof posts
  t.db(1.6, 0.07, 1.34, -0.5, 1.75, 0, canvas); // canvas roof
  t.pb(0.9, 0.55, 0.8, 0.55, 0.7, 0); // nose / front body
  t.d(box(0.05, 0.55, 1.1, 0.25, 1.28, 0, GLASS)); // windscreen
  t.db(0.06, 0.06, 0.6, 0.58, 1.05, 0, canvas); // handlebar
  t.db(0.05, 0.14, 0.2, 1.01, 0.85, 0, HEAD).db(0.05, 0.1, 0.2, -1.31, 0.9, 0, TAIL);
  // front mudguard, mirrors, wiper, meter box, rolled side curtains, rear indicators, exhaust
  t.pb(0.55, 0.04, 0.3, 0.95, 0.56, 0);
  t.db(0.04, 0.04, 0.5, 0.3, 1.0, 0, BLACK); // wiper
  t.db(0.1, 0.08, 0.16, 0.45, 1.12, 0, canvas); // meter box
  for (const s of [1, -1]) {
    mirror(t, 0.28, 1.2, s * 0.72, 1.1);
    t.db(1.2, 0.09, 0.05, -0.55, 1.62, s * 0.65, col('#2a2a2d')); // rolled curtain
    t.db(0.04, 0.05, 0.08, -1.32, 0.95, s * 0.5, AMBER);
    t.db(0.1, 0.05, 0.05, -1.3, 0.45, s * 0.35, CHROME);
  }
  t.wheel(0.95, 0, 0.26, 0.14, true).wheel(-0.85, 0.62, 0.26, 0.14).wheel(-0.85, -0.62, 0.26, 0.14);
  return t;
}
