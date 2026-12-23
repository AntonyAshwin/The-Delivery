import * as THREE from 'three';
import { AMBER, CHROME, BLACK } from './detail.js';
import { col, tint, limb, Parts, HEAD, TAIL } from '../geo.js';

export function bikeShape(o) {
  const { wb, rider = true, pillion = 0 } = o, t = new Parts();
  const metal = col('#1c1c1e'), shirt = col('#3b6fa0'), pants = col('#2f3340'), skin = col('#b9825a'), helmet = col('#d9d4c8');
  t.db(0.6, 0.28, 0.24, -0.05, 0.45, 0, metal); // engine
  t.pb(0.55, 0.2, 0.26, 0.28, 0.82, 0); // tank
  t.pb(0.7, 0.14, 0.22, -0.55, 0.66, 0); // tail section, reaches the tail light
  t.db(0.7, 0.1, 0.27, -0.2, 0.78, 0, col('#26262a')); // seat
  t.db(0.75, 0.05, 0.16, -0.3, 0.36, 0.0, metal); // swingarm
  t.db(0.6, 0.07, 0.07, -0.5, 0.33, 0.17, metal); // exhaust
  t.db(0.05, 0.12, 0.18, -0.91, 0.66, 0, TAIL); // tail light, on the tail section
  for (const z of [0.09, -0.09]) t.d(limb([0.6, 1.0, z], [wb / 2, 0.3, z], 0.05, metal)); // fork legs
  t.pb(0.4, 0.05, 0.14, wb / 2, 0.6, 0); // front mudguard
  t.db(0.08, 0.06, 0.62, 0.58, 1.04, 0, metal); // handlebar
  t.db(0.12, 0.17, 0.2, 0.7, 0.98, 0, HEAD); // headlight
  // finer detail: rear fender and number plate, mirrors, footrests, chain guard, brake disc, kickstand
  t.pb(0.5, 0.04, 0.17, -0.72, 0.5, 0);
  t.db(0.03, 0.12, 0.2, -0.93, 0.5, 0, col('#e8e4d0'));
  for (const s of [1, -1]) {
    t.d(limb([0.6, 1.06, s * 0.3], [0.5, 1.32, s * 0.36], 0.025, metal)); // mirror stalk
    t.db(0.05, 0.08, 0.14, 0.5, 1.34, s * 0.36, metal); // mirror
    t.db(0.18, 0.03, 0.08, 0.05, 0.3, s * 0.17, metal); // footrest
  }
  t.db(0.7, 0.03, 0.04, -0.3, 0.3, -0.12, metal); // chain guard
  t.db(0.03, 0.2, 0.2, wb / 2, 0.3, 0.07, col('#8a8d92')); // front brake disc
  t.d(limb([-0.1, 0.4, 0.14], [0.0, 0.06, 0.3], 0.03, metal)); // kickstand
  // indicators, instrument cluster, grab rail, rear shocks, engine fins, side panel
  for (const s of [1, -1]) {
    t.db(0.05, 0.05, 0.05, 0.62, 0.98, s * 0.33, AMBER).db(0.05, 0.05, 0.05, -0.86, 0.72, s * 0.14, AMBER);
    t.d(limb([-0.55, 0.78, s * 0.12], [-0.4, 0.38, s * 0.12], 0.04, CHROME)); // shock absorber
    t.pb(0.32, 0.2, 0.05, -0.12, 0.62, s * 0.14); // side panel
    for (let i = 0; i < 3; i++) t.db(0.5, 0.015, 0.03, -0.05, 0.38 + i * 0.045, s * 0.13, BLACK);
  }
  t.db(0.08, 0.07, 0.12, 0.5, 1.1, 0, BLACK);
  t.d(limb([-0.3, 0.84, 0.0], [-0.78, 0.84, 0.0], 0.035, CHROME));
  if (rider) {
    // rider: torso leaning forward, arms to the grips, thighs and shins to the footrests
    t.d(tint(new THREE.BoxGeometry(0.28, 0.58, 0.36).rotateZ(-0.35).translate(-0.12, 1.2, 0), shirt));
    t.d(tint(new THREE.IcosahedronGeometry(0.17, 1).translate(0.06, 1.62, 0), helmet));
  }
  for (const s of rider ? [1, -1] : []) {
    t.d(limb([-0.02, 1.4, s * 0.19], [0.58, 1.05, s * 0.29], 0.1, shirt)); // arm to the handlebar
    t.d(tint(new THREE.IcosahedronGeometry(0.06, 0).translate(0.58, 1.05, s * 0.29), skin)); // hand
    t.d(limb([-0.25, 0.88, s * 0.14], [0.22, 0.78, s * 0.2], 0.14, pants)); // thigh
    t.d(limb([0.22, 0.78, s * 0.2], [0.05, 0.36, s * 0.2], 0.11, pants)); // shin
  }
  if (rider && pillion >= 1) { // passenger on the rear seat, sitting upright behind the rider
    const top = col('#c4527a'), hair = col('#2a1d16');
    t.d(tint(new THREE.BoxGeometry(0.24, 0.55, 0.34).rotateZ(-0.08).translate(-0.58, 1.2, 0), top));
    t.d(tint(new THREE.IcosahedronGeometry(0.15, 1).translate(-0.56, 1.6, 0), skin));
    t.d(tint(new THREE.IcosahedronGeometry(0.155, 1).translate(-0.6, 1.62, 0), hair));
    for (const s of [1, -1]) {
      t.d(limb([-0.62, 0.86, s * 0.16], [-0.2, 0.8, s * 0.22], 0.13, pants));
      t.d(limb([-0.2, 0.8, s * 0.22], [-0.3, 0.36, s * 0.2], 0.1, pants));
      t.d(limb([-0.58, 1.4, s * 0.17], [-0.42, 1.1, s * 0.2], 0.08, top));
    }
  }
  if (rider && pillion >= 2) { // child standing in front of the rider
    t.d(tint(new THREE.BoxGeometry(0.18, 0.36, 0.24).translate(0.22, 1.12, 0), col('#f0c040')));
    t.d(tint(new THREE.IcosahedronGeometry(0.11, 1).translate(0.22, 1.42, 0), skin));
    for (const s of [1, -1]) t.d(limb([0.2, 0.96, s * 0.1], [0.34, 0.7, s * 0.12], 0.07, pants));
  }
  t.wheel(wb / 2, 0, 0.3, 0.12, true).wheel(-wb / 2, 0, 0.3, 0.12);
  return t;
}
