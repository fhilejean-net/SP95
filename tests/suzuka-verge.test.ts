import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VERGE_FLAT, VERGE_GRADE, vergeHeight } from '../src/world/circuit.ts';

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
