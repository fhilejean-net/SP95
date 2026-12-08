import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reflectionIntensity } from '../src/render/reflections.ts';

/** Compare deux intensités au bruit de virgule flottante près. */
function near(actual: number, expected: number, label: string): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${label} : ${actual} au lieu de ${expected}`,
  );
}

/**
 * Les reflets de la voiture suivent le ciel.
 *
 * Les valeurs de référence ont été mesurées sous `apres-midi` (0,3). La nuit
 * (`nuit-col`, 0,06) la scène ne reçoit presque plus rien : sans mise à
 * l'échelle, la peinture restait à 0,75, douze fois plus que le décor.
 */
test('les reflets de la voiture suivent l’intensité du ciel', () => {
  // Les nombres mesurés, sous le ciel de référence.
  near(reflectionIntensity('paint', 0.3), 0.75, 'peinture de jour');
  near(reflectionIntensity('metal', 0.3), 1.45, 'métal de jour');
  near(reflectionIntensity('glass', 0.3), 1.3, 'verre de jour');
  near(reflectionIntensity('matte', 0.3), 0.55, 'mat de jour');
  near(reflectionIntensity('tyre', 0.3), 0.3, 'pneu de jour');

  // La nuit, tout suit le ciel — et garde un reflet.
  near(reflectionIntensity('paint', 0.06), 0.15, 'peinture de nuit');
  near(reflectionIntensity('glass', 0.06), 0.26, 'verre de nuit');

  // Passé la référence, on ne pousse plus : le chrome ne doit pas devenir un
  // miroir sous un ciel couvert (0,42) ni sous un ciel impossible.
  near(reflectionIntensity('metal', 0.42), 1.45, 'métal sous ciel couvert');
  near(reflectionIntensity('metal', 5), 1.45, 'métal sous un ciel absurde');

  // Et l'échelle reste monotone entre les deux.
  assert.ok(
    reflectionIntensity('paint', 0.2) > reflectionIntensity('paint', 0.06),
    'la peinture doit s’éclaircir avec le ciel',
  );
});
