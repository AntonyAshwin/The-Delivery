// Shared fine detail for road vehicles: door lines, handles, pillars, mirrors, grille, skirts, exhausts.
// Positive z is the right-hand side of the vehicle; x is forward.
import { col, limb, WHITE, TRIM } from '../geo.js';

const LINE = col('#3c3c3f'), CHROME = col('#b9bcc0'), AMBER = col('#e8a317'), BLACK = col('#0c0c0c'), SKIRT = col('#232325');
export { CHROME, AMBER, BLACK };

// mirror on a short arm: paint-coloured housing, dark glass facing the rear
export function mirror(t, x, y, z, s = 1) {
  const sd = Math.sign(z);
  t.d(limb([x, y - 0.02, z - sd * 0.08 * s], [x, y, z], 0.03 * s, TRIM));
  t.pb(0.1 * s, 0.11 * s, 0.07 * s, x, y + 0.03 * s, z + sd * 0.03 * s);
  t.db(0.012, 0.09 * s, 0.05 * s, x - 0.052 * s, y + 0.03 * s, z + sd * 0.03 * s, BLACK);
}

// cars, vans: o = { L, W, H, belt, clr, cab: [rb, rr, fr, fb], doors: 4|2|0, sliding }
export function bodyDetail(t, o) {
  const { L, W, H, belt, clr = 0.2, cab: [rb, rr, fr, fb], doors = 4, sliding = false, mirrorScale = 1 } = o;
  const hb = L / 2, mid = (rb + fb) / 2, midTop = (rr + fr) / 2, top = H - 0.08, zs = W / 2 + 0.004;
  const low = clr + 0.1, dh = belt - low;
  const cuts = sliding ? [fb - 0.12, mid + 0.1] : doors === 4 ? [fb - 0.12, mid, rb + 0.12] : [fb - 0.12, rb + 0.12];
  for (const s of [1, -1]) {
    for (const x of cuts) t.db(0.018, dh, 0.012, x, (low + belt) / 2, s * zs, LINE);
    t.db(Math.abs(fb - rb) + 0.2, 0.012, 0.012, (fb + rb) / 2, belt - 0.02, s * zs, LINE); // shoulder line
    t.db(Math.abs(fb - rb) + 0.35, 0.08, 0.02, (fb + rb) / 2, clr + 0.05, s * (W / 2 + 0.006), SKIRT); // side skirt
    if (doors) {
      t.db(0.15, 0.035, 0.035, mid + 0.22, belt - 0.12, s * (zs + 0.012), CHROME);
      if (doors === 4 && !sliding) t.db(0.15, 0.035, 0.035, rb + 0.4, belt - 0.12, s * (zs + 0.012), CHROME);
    }
    // B pillar and window sill trim
    t.paint.push(limb([mid, belt, s * W * 0.46], [midTop, top, s * W * 0.46], 0.06, WHITE));
    t.db(Math.abs(fb - rb) * 0.85, 0.02, 0.02, (fb + rb) / 2, belt + 0.01, s * W * 0.46, CHROME);
    mirror(t, fb - 0.12, belt + 0.1, s * (W / 2 + 0.11 * mirrorScale), mirrorScale);
    t.db(0.12, 0.035, 0.02, fb + 0.3, belt - 0.14, s * zs, AMBER); // side indicator
    t.db(0.1, 0.05, 0.05, -hb - 0.05, clr + 0.07, s * W * 0.3, CHROME); // exhaust tip
  }
  // grille and bumper vents
  t.db(0.02, 0.15, W * 0.46, hb + 0.005, belt - 0.4, 0, BLACK);
  t.db(0.02, 0.012, W * 0.46, hb + 0.012, belt - 0.33, 0, CHROME);
  for (const s of [1, -1]) t.db(0.02, 0.09, W * 0.2, hb + 0.03, clr + 0.17, s * W * 0.32, BLACK);
  t.db(0.014, 0.012, W * 0.9, fb + 0.005, belt + 0.004, 0, LINE); // hood line
}
