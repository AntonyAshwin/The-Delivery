// Tree and bush parts: unit-size geometry, scaled per instance by the world builder.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const treeGeometry = () => ({
  trunk: new THREE.CylinderGeometry(0.18, 0.3, 1, 6).translate(0, 0.5, 0),
  crown: new THREE.IcosahedronGeometry(1, 1),
});
export const bushGeometry = () => new THREE.IcosahedronGeometry(1, 1);
export const TRUNK_COLOR = '#5b4330';

// Coconut palm: slim trunk (unit height) and a crown of drooping fronds centred on the origin
export const palmGeometry = () => {
  const fronds = [];
  for (let i = 0; i < 9; i++) {
    const f = new THREE.BoxGeometry(2.4, 0.03, 0.5).translate(1.2, 0, 0).rotateZ(-0.4 - (i % 3) * 0.12).rotateY((i / 9) * Math.PI * 2 + (i % 2) * 0.2);
    fronds.push(f.index ? f.toNonIndexed() : f);
  }
  return {
    trunk: new THREE.CylinderGeometry(0.11, 0.2, 1, 6).translate(0, 0.5, 0),
    crown: mergeGeometries(fronds),
  };
};
