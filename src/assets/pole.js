// Electricity pole: a 8 m post with a cross-arm for the wires.
import * as THREE from 'three';

export const poleGeometry = () => ({
  post: new THREE.CylinderGeometry(0.1, 0.14, 8, 6).translate(0, 4, 0),
  arm: new THREE.BoxGeometry(0.15, 0.12, 1.8).translate(0, 7.4, 0),
});
export const POLE_COLORS = { post: '#7d7a72', arm: '#5a5750' };
