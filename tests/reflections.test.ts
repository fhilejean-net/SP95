import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reflectionScale } from '../src/render/reflections.ts';

/**
 * Les reflets de la voiture suivent le ciel.
 *
 * Les intensités par famille (peinture, jantes, verre) sont mesurées sous le
 * preset `apres-midi`. Elles sont attachées à la matière pour échapper à
 * `scene.environmentIntensity`, qui les écrasait — mais attachées *en dur*,
 * elles ne suivent plus le preset du tout. La nuit, la voiture renvoyait alors
 * douze fois plus de lumière que le décor : une lampe sur roues.
 */
test('les reflets de la voiture suivent l’intensité du ciel', () => {
  // La référence est la valeur sous laquelle les constantes ont été mesurées.
  assert.equal(reflectionScale(0.3), 1);

  // `nuit-col` : presque plus de ciel. La voiture doit s'éteindre avec lui,
  // sans devenir un miroir noir.
  const night = reflectionScale(0.06);
  assert.ok(night <= 0.25, `nuit : les reflets restent à ${night.toFixed(2)}× le jour`);
  assert.ok(night >= 0.2, `nuit : les reflets tombent à ${night.toFixed(2)}×, peinture morte`);

  // Un ciel plus fort que la référence ne doit pas dépasser la mesure non plus.
  assert.ok(reflectionScale(0.42) > 1);
  assert.ok(reflectionScale(5) <= 1.5);
});
