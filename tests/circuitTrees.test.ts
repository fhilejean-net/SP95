import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  buildSuzukaTrees,
  extractTreeSpots,
  mergeTreeSpots,
} from '../src/world/circuitTrees.ts';

/** Une plaque verticale de largeur donnée, base à y = 0. */
function plaque(x: number, z: number, width = 6, height = 8, yaw = 0): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(width, height);
  geometry.rotateY(yaw);
  geometry.translate(x, height / 2, z);
  return geometry;
}

function mergedMesh(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const merged = mergeGeometries(parts, false);
  assert.ok(merged);
  const mesh = new THREE.Mesh(merged);
  mesh.updateMatrixWorld(true);
  return mesh;
}

test('un arbre à deux plaques croisées ne compte qu’une fois', () => {
  const mesh = mergedMesh([
    plaque(0, 0),
    plaque(0, 0, 6, 8, Math.PI / 2),
    plaque(30, 0),
  ]);
  const spots = extractTreeSpots(mesh);
  assert.equal(spots.length, 3);

  const merged = mergeTreeSpots(spots);
  assert.equal(merged.length, 2);
  assert.equal(Number(merged[0].height.toFixed(3)), 8);
  assert.ok(merged.some((spot) => Math.abs(spot.x - 30) < 0.01));
});

test('les plaques basses ou larges sont écartées', () => {
  const flat = new THREE.PlaneGeometry(40, 0.2);
  flat.rotateX(-Math.PI / 2);
  const mesh = mergedMesh([plaque(0, 0), flat]);
  const spots = extractTreeSpots(mesh);
  assert.equal(spots.length, 1);
  assert.equal(Number(spots[0].height.toFixed(3)), 8);
});

test('le remplacement masque le maillage source et garde son collider', () => {
  const source = mergedMesh([plaque(0, 0), plaque(50, 0)]);
  source.name = 'suzuka_2001_293';
  source.material = new THREE.MeshStandardMaterial({ name: 'TREE09' });
  const root = new THREE.Group();
  root.add(source);
  root.updateMatrixWorld(true);
  const scene = new THREE.Scene();

  const result = buildSuzukaTrees(scene, root);
  assert.ok(result);
  assert.equal(result.trees, 2);
  assert.equal(source.visible, false);
  assert.ok(scene.children.length >= 1);
  assert.ok(scene.children.every((child) => child instanceof THREE.InstancedMesh));
});
