// Electricity pole: a 8 m post with a cross-arm for the wires.
import * as THREE from 'three';

export const poleGeometry = () => ({
  post: new THREE.CylinderGeometry(0.1, 0.14, 8, 6).translate(0, 4, 0),
  arm: new THREE.BoxGeometry(0.15, 0.12, 1.8).translate(0, 7.4, 0),
  lamp: new THREE.BoxGeometry(1.5, 0.08, 0.08).translate(0.75, 7.7, 0), // street-light arm, points along +x
  head: new THREE.BoxGeometry(0.55, 0.1, 0.28).translate(1.45, 7.62, 0),
  box: new THREE.BoxGeometry(0.3, 0.55, 0.22).translate(0.2, 1.4, 0), // utility / meter box
});
export const POLE_COLORS = { post: '#74502f', arm: '#5a5750' };
