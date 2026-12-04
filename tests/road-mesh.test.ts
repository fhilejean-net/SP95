import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildRoadMesh } from '../src/world/roadSurface.ts';
import { createSurfaceQuery } from '../src/world/circuit.ts';

/**
 * La piste est maintenant collisionnée par ses propres triangles d'asphalte.
 * La trame de 3 m qui les remplaçait laissait des trous (la voiture tombait
 * dessous) et inventait des rampes entre deux tuiles (les bosses au volant).
 */

function asphalt(triangles: [number, number, number][][]): THREE.Mesh {
  const positions: number[] = [];
  for (const triangle of triangles) for (const vertex of triangle) positions.push(...vertex);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.Mesh(geometry);
}

/** Un carré de 3 m de côté, à la cote `y`, orienté vers le ciel. */
function quad(x0: number, z0: number, y: number, size = 3): [number, number, number][][] {
  const x1 = x0 + size;
  const z1 = z0 + size;
  return [
    [
      [x0, y, z0],
      [x0, y, z1],
      [x1, y, z0],
    ],
    [
      [x1, y, z0],
      [x0, y, z1],
      [x1, y, z1],
    ],
  ];
}

test('la roue lit les triangles de l’asphalte, pas une trame inventée', () => {
  const surface = buildRoadMesh([asphalt(quad(0, 0, 3))]);
  assert.equal(surface.triangles, 2);
  const query = createSurfaceQuery(surface);
  assert.equal(query(1.5, 1.5), 3);
  assert.equal(query(0.2, 2.8), 3);
});

test('les faces verticales ne sont pas roulables', () => {
  // Un mur de 3 m collé au bord de la piste : la roue ne doit pas le lire.
  const wall: [number, number, number][] = [
    [3, 0, 0],
    [3, 3, 0],
    [3, 0, 3],
  ];
  const surface = buildRoadMesh([asphalt([...quad(0, 0, 0), wall])]);
  assert.equal(surface.triangles, 2);
  assert.equal(surface.dropped, 1);
});

test('une face authorée à l’envers est retournée vers le ciel', () => {
  // Même carré, mais enroulé dans l'autre sens : la normale géométrique pointe
  // vers le bas. Sans redressement, la suspension pousserait dans le sol.
  const reversed = quad(0, 0, 2).map((triangle) => [triangle[0], triangle[2], triangle[1]]);
  const surface = buildRoadMesh([asphalt(reversed as [number, number, number][][])]);
  const { vertices, indices } = surface;
  const a = indices[0];
  const b = indices[1];
  const c = indices[2];
  const ux = vertices[b * 3] - vertices[a * 3];
  const uz = vertices[b * 3 + 2] - vertices[a * 3 + 2];
  const vx = vertices[c * 3] - vertices[a * 3];
  const vz = vertices[c * 3 + 2] - vertices[a * 3 + 2];
  const ny = uz * vx - ux * vz;
  assert.ok(ny > 0, `normale verticale ${ny.toFixed(2)} : la face regarde encore le sol`);
});

test('les coutures entre tuiles sont soudées', () => {
  // Deux tuiles voisines qui ne partagent pas leurs indices : 8 sommets bruts,
  // 6 après soudure. Une couture ouverte laissait passer le rayon de roue.
  const surface = buildRoadMesh([asphalt(quad(0, 0, 0)), asphalt(quad(3, 0, 0))]);
  assert.equal(surface.vertices.length / 3, 6);
  assert.equal(surface.triangles, 4);
});

test('une marche entre deux tuiles ne crée plus de trou', () => {
  // Deux tuiles à 1 m et 1,4 m de cote : l'ancienne trame écartait le quad dont
  // les coins s'écartaient de plus de 1,6 m et laissait 9 m² sans collision.
  const surface = buildRoadMesh([asphalt(quad(0, 0, 1)), asphalt(quad(3, 0, 1.4))]);
  const query = createSurfaceQuery(surface);
  for (let x = 0.1; x < 5.9; x += 0.2) {
    for (let z = 0.1; z < 3; z += 0.5) {
      assert.notEqual(query(x, z), null, `aucune collision en (${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
  }
  assert.ok(Math.abs(query(1, 1)! - 1) < 1e-6);
  assert.ok(Math.abs(query(5, 1)! - 1.4) < 1e-6);
});
