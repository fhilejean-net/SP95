import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { WELD, buildRoadMesh, smoothRoadSurface } from '../src/world/roadSurface.ts';

/**
 * Le lissage déplace la trame du collider, puis doit reposer **la même cote**
 * dans les sommets du rendu. Une voiture qui flotte au-dessus de sa propre piste
 * serait pire que les bosses : c'est cet accord que ces tests surveillent.
 */

/** Grille `nx × nz` de pas `step`, avec une cote par nœud. */
function steppedGrid(
  nx: number,
  nz: number,
  step: number,
  height: (x: number, z: number) => number,
): THREE.Mesh {
  const positions: number[] = [];
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) positions.push(ix * step, height(ix * step, iz * step), iz * step);
  }
  const index: number[] = [];
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iz * nx + ix;
      index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld(true);
  return mesh;
}

/** Cote de la trame au X/Z donné, ou `null`. Une seule plaque dans ces tests. */
function roadHeightAt(road: ReturnType<typeof buildRoadMesh>, x: number, z: number): number | null {
  for (let v = 0; v < road.vertices.length / 3; v++) {
    if (Math.abs(road.vertices[v * 3] - x) > WELD / 2) continue;
    if (Math.abs(road.vertices[v * 3 + 2] - z) > WELD / 2) continue;
    return road.vertices[v * 3 + 1];
  }
  return null;
}

test('le lissage de la trame repose la même cote dans le rendu', () => {
  const mesh = steppedGrid(31, 7, 1, (x) => 0.18 * Math.round(x / 2));
  const road = buildRoadMesh([mesh]);
  assert.ok(road.triangles > 100, `la trame de test est vide (${road.triangles} triangles)`);

  const result = smoothRoadSurface(road, [mesh]);
  assert.ok(result.moved > 0, 'aucun nœud de la trame n’a bougé');
  assert.ok(result.maxShift > 0.02, `déplacement max ${(result.maxShift * 100).toFixed(0)} cm`);

  // Chaque sommet du rendu doit être à la cote de la trame, au même X/Z.
  const attribute = mesh.geometry.attributes.position as THREE.BufferAttribute;
  let checked = 0;
  for (let i = 0; i < attribute.count; i++) {
    const x = attribute.getX(i);
    const y = attribute.getY(i);
    const z = attribute.getZ(i);
    const floor = roadHeightAt(road, x, z);
    if (floor === null) continue;
    checked++;
    assert.ok(
      Math.abs(y - floor) < 1e-3,
      `le sommet (${x.toFixed(1)}, ${z.toFixed(1)}) est à ${((y - floor) * 100).toFixed(1)} cm de la trame`,
    );
  }
  assert.ok(
    checked > attribute.count * 0.95,
    `seuls ${checked}/${attribute.count} sommets sont sur la trame`,
  );
});

test('un sommet décalé d’une case de soudure est quand même stampé', () => {
  const mesh = steppedGrid(31, 7, 1, (x) => 0.18 * Math.round(x / 2));
  const road = buildRoadMesh([mesh]);
  const attribute = mesh.geometry.attributes.position as THREE.BufferAttribute;
  // Un sommet du milieu, décalé de 6 mm : sa clé X/Z tombe dans la case voisine.
  const vertex = 3 * 31 + 15;
  const x = attribute.getX(vertex);
  const z = attribute.getZ(vertex);
  const y = attribute.getY(vertex);
  const floorBefore = roadHeightAt(road, x, z);
  assert.ok(floorBefore !== null, 'le sommet de test n’est pas sur la trame');
  attribute.setX(vertex, x + WELD * 0.6);

  smoothRoadSurface(road, [mesh]);
  const floorAfter = roadHeightAt(road, x, z);
  assert.ok(floorAfter !== null);
  assert.ok(
    Math.abs(floorAfter - y) > 0.01,
    'le nœud de test n’a pas bougé, le test ne prouve rien',
  );
  assert.ok(
    Math.abs(attribute.getY(vertex) - floorAfter) < 1e-3,
    `le sommet décalé a gardé ${((attribute.getY(vertex) - floorAfter) * 100).toFixed(1)} cm d’écart`,
  );
});
