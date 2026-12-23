// Tree and bush parts: unit-size geometry, scaled per instance by the world builder.
import * as THREE from 'three';

export const treeGeometry = () => ({
  trunk: new THREE.CylinderGeometry(0.18, 0.3, 1, 6).translate(0, 0.5, 0),
  crown: new THREE.IcosahedronGeometry(1, 1),
});
export const bushGeometry = () => new THREE.IcosahedronGeometry(1, 1);
export const TRUNK_COLOR = '#5b4330';
