import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  VERGE_FLAT,
  VERGE_GRADE,
  createSurfaceQuery,
  vergeHeight,
} from '../src/world/circuit.ts';
import type { RoadSurface } from '../src/world/roadSurface.ts';

/**
 * Le bas-côté de Suzuka était posé 18 cm sous le bord de l'asphalte, et les
 * talus de plus d'un mètre étaient laissés tels quels : la roue extérieure
 * tombait d'une marche à chaque sortie de virage. La zone d'élargissement est
 * maintenant plate au niveau du bord, puis bornée à une pente maximale.
 */

test('le bas-côté est au niveau du bord sur les premiers mètres', () => {
  const level = 12;
  // Une bosse d'un mètre à un mètre de la piste est ramenée au niveau du bord.
  assert.ok(Math.abs(vergeHeight(level + 1, level, 1) - level) < 0.03);
  assert.ok(Math.abs(vergeHeight(level - 1, level, 1) - level) < 0.03);
  assert.ok(Math.abs(vergeHeight(level + 0.4, level, VERGE_FLAT) - level) < 0.03);
});

function triangle(vertices: number[], indices: number[]): RoadSurface {
  return {
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    triangles: indices.length / 3,
    maxGrade: 0,
    decks: 1,
    dropped: 0,
  };
}

test('la requête de cote rejette les points hors du triangle, quel que soit son sens', () => {
  // Le triangle (0,0) (3,0) (0,3), plat à la cote 1.
  const a = [0, 1, 0];
  const b = [3, 1, 0];
  const c = [0, 1, 3];
  for (const order of [[0, 1, 2], [0, 2, 1], [2, 1, 0]]) {
    const query = createSurfaceQuery(triangle([...a, ...b, ...c], order));
    assert.equal(query(0.5, 0.5), 1, `intérieur, ordre ${order.join('')}`);
    assert.equal(query(1, 1), 1, `intérieur, ordre ${order.join('')}`);
    // Hors du triangle, à 20 cm du bord : l'ancienne requête rendait la cote
    // d'une cellule voisine jusqu'à 3 m dehors, d'où l'herbe au-dessus du bitume.
    assert.equal(query(3.2, 0.2), null, `dehors, ordre ${order.join('')}`);
    assert.equal(query(-0.2, 0.2), null, `dehors, ordre ${order.join('')}`);
    assert.equal(query(1, -0.2), null, `dehors, ordre ${order.join('')}`);
  }
});

test('la requête interpole la cote du triangle et respecte la référence', () => {
  // Un triangle incliné : 1 m en (0,0), 2 m en (3,0), 3 m en (0,3).
  const low = [0, 1, 0, 3, 2, 0, 0, 3, 3];
  const query = createSurfaceQuery(triangle(low, [0, 1, 2]));
  assert.ok(Math.abs(query(0, 0)! - 1) < 1e-6);
  assert.ok(Math.abs(query(1.5, 0)! - 1.5) < 1e-6);
  // Une plaque au-dessus (un pont) ne doit être lue que si la référence est
  // au-dessus d'elle ; sinon la roue qui passe dessous lit bien la route basse.
  const high = [0, 5, 0, 3, 5, 0, 0, 5, 3];
  const both = triangle([...low, ...high], [0, 1, 2, 3, 4, 5]);
  const stacked = createSurfaceQuery(both);
  assert.equal(stacked(0.5, 0.5), 5, 'sans référence : la plaque du dessus');
  assert.equal(stacked(0.5, 0.5, 3), 1.5, 'sous le pont : la route basse');
});

test('la zone d’élargissement ne dépasse jamais sa pente maximale', () => {
  const level = 20;
  // Un talus de cinq mètres à huit mètres de la piste est rabattu : la cote
  // autorisée vaut (8 - VERGE_FLAT) * VERGE_GRADE.
  const raised = vergeHeight(level + 5, level, 8);
  const allowed = (8 - VERGE_FLAT) * VERGE_GRADE;
  assert.ok(raised <= level + allowed + 0.02, `bosse à ${(raised - level).toFixed(2)} m`);
  // Et la contrainte est symétrique : un fossé ne devient pas une falaise.
  const lowered = vergeHeight(level - 5, level, 8);
  assert.ok(lowered >= level - allowed - 0.02, `fossé à ${(lowered - level).toFixed(2)} m`);
});

test('le relief du modèle reprend au-delà de la zone d’élargissement', () => {
  const level = 30;
  assert.equal(vergeHeight(level + 3, level, 16), level + 3);
  // Le raccord est continu : aucun saut entre dix et quatorze mètres.
  let previous = vergeHeight(level + 3, level, 0);
  for (let distance = 0.5; distance <= 18; distance += 0.5) {
    const height = vergeHeight(level + 3, level, distance);
    assert.ok(Math.abs(height - previous) < 0.6, `saut de ${(height - previous).toFixed(2)} m à ${distance} m`);
    previous = height;
  }
});
