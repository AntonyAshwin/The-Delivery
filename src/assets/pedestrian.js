// Pedestrian model parts. Limbs pivot at the hip / shoulder so they can be swung. Local frame: x = forward, y = up.
import * as THREE from 'three';

export function pedestrianGeometry() {
  return {
    torso: new THREE.BoxGeometry(0.2, 0.56, 0.34).translate(0, 1.1, 0),
    head: new THREE.SphereGeometry(0.11, 8, 6).translate(0, 1.5, 0),
    hair: new THREE.SphereGeometry(0.115, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(-0.01, 1.51, 0),
    leg: new THREE.BoxGeometry(0.14, 0.82, 0.14).translate(0, -0.41, 0), // pivot at the hip
    shoe: new THREE.BoxGeometry(0.26, 0.08, 0.15).translate(0.05, -0.78, 0),
    arm: new THREE.BoxGeometry(0.09, 0.3, 0.09).translate(0, -0.15, 0), // pivot at the shoulder
    hand: new THREE.BoxGeometry(0.08, 0.3, 0.08).translate(0, -0.45, 0),
  };
}
