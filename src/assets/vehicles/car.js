import { bodyDetail } from './detail.js';
import { prism, Parts, GLASS, HEAD, TAIL } from '../geo.js';

// generic passenger car: lower body + tapered glass cabin + roof slab
export function carShape(o) {
  const { L, W, H, belt, clr = 0.2, cab: [rb, rr, fr, fb], wb, r = 0.3, rails = false } = o;
  const hb = L / 2, t = new Parts();
  t.pb(L, belt - clr, W, 0, (clr + belt) / 2, 0);
  t.d(prism([[rb, belt], [rr, H - 0.08], [fr, H - 0.08], [fb, belt]], W * 0.9, GLASS));
  t.pb(fr - rr + 0.04, 0.08, W * 0.92, (fr + rr) / 2, H - 0.04, 0);
  t.db(0.14, 0.26, W * 0.98, hb - 0.05, clr + 0.15, 0).db(0.14, 0.26, W * 0.98, -hb + 0.05, clr + 0.15, 0);
  for (const s of [1, -1]) {
    t.db(0.06, 0.14, 0.34, hb + 0.005, belt - 0.12, s * W * 0.32, HEAD);
    t.db(0.06, 0.14, 0.34, -hb - 0.005, belt - 0.12, s * W * 0.32, TAIL);
  }
  if (rails) for (const s of [1, -1]) t.db(fr - rr, 0.05, 0.05, (fr + rr) / 2, H + 0.03, s * W * 0.38);
  bodyDetail(t, { L, W, H, belt, clr, cab: [rb, rr, fr, fb] });
  const fx = hb - (L - wb) * 0.42, rx = -hb + (L - wb) * 0.58, z = W / 2 - 0.12;
  t.wheel(fx, z, r, 0.22, true).wheel(fx, -z, r, 0.22, true).wheel(rx, z, r).wheel(rx, -z, r);
  return t;
}
