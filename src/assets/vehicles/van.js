import { bodyDetail } from './detail.js';
import { col, box, prism, Parts, WHITE, GLASS, HEAD, TAIL } from '../geo.js';

export function vanShape(o) {
  const { L, W, H, belt, cab: [rb, rr, fr, fb], wb, r = 0.3, window = true } = o;
  const hb = L / 2, t = new Parts();
  t.pb(L, belt - 0.2, W, 0, (belt + 0.2) / 2, 0);
  t.paint.push(prism([[rb, belt], [rr, H], [fr, H], [fb, belt]], W, WHITE));
  if (window) {
    t.d(box(fr - rr - 0.3, 0.55, W + 0.02, (fr + rr) / 2 - 0.1, belt + 0.45, 0, GLASS));
    t.d(box(0.05, 0.6, W * 0.8, (fr + fb) / 2 + 0.02, belt + 0.5, 0, GLASS));
  }
  t.db(0.14, 0.26, W * 0.98, hb - 0.05, 0.35, 0).db(0.14, 0.26, W * 0.98, -hb + 0.05, 0.35, 0);
  for (const s of [1, -1]) { t.db(0.06, 0.16, 0.3, hb + 0.005, belt - 0.15, s * W * 0.32, HEAD); t.db(0.06, 0.16, 0.3, -hb - 0.005, belt - 0.15, s * W * 0.32, TAIL); }
  bodyDetail(t, { L, W, H, belt, clr: 0.2, cab: [rb, rr, fr, fb], doors: 2, sliding: true, mirrorScale: 1.5 });
  t.db(0.014, H - belt - 0.3, 0.012, -hb - 0.005, (belt + H) / 2, 0, col('#3c3c3f')); // rear door split
  const fx = hb - (L - wb) * 0.3, rx = -hb + (L - wb) * 0.7, z = W / 2 - 0.12;
  t.wheel(fx, z, r, 0.22, true).wheel(fx, -z, r, 0.22, true).wheel(rx, z, r).wheel(rx, -z, r);
  return t;
}
