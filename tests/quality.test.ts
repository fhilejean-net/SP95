import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { QualityGovernor } from '../src/render/quality.ts';

// Le gouverneur lit la taille de la fenêtre pour redimensionner le renderer :
// les tests tournent sous Node, sans DOM.
(globalThis as unknown as { window: { innerWidth: number; innerHeight: number } }).window = {
  innerWidth: 1280,
  innerHeight: 720,
};

function makeGovernor(initialRatio = 1) {
  const ratios: number[] = [];
  const shadowMap = { enabled: true };
  const shadow = {
    mapSize: new THREE.Vector2(2048, 2048),
    map: { dispose() {} } as object | null,
  };
  const renderer = {
    shadowMap,
    getPixelRatio: () => initialRatio,
    setPixelRatio: (ratio: number) => ratios.push(ratio),
    setSize: () => {},
  };
  const cuts: boolean[] = [];
  const governor = new QualityGovernor(
    renderer as unknown as THREE.WebGLRenderer,
    initialRatio,
    { shadow } as unknown as THREE.DirectionalLight,
    undefined,
    (cut) => cuts.push(cut),
  );
  return { governor, ratios, shadowMap, shadow, cuts };
}

/** Avance le gouverneur de `windows` fenêtres de mesure à la cadence donnée. */
function run(governor: QualityGovernor, fps: number, windows = 1): void {
  // Chaque fenêtre fait exactement 2,5 s : un reliquat de la fenêtre précédente
  // fausserait la moyenne mesurée (le gouverneur mesure une vraie fenêtre).
  const frames = Math.round(fps * 2.5);
  const step = 2.5 / frames + 1e-9;
  for (let w = 0; w < windows; w++) {
    for (let i = 0; i < frames; i++) governor.update(step);
  }
}

test('le gouverneur ne touche à rien au-delà de 48 images par seconde', () => {
  const h = makeGovernor();
  run(h.governor, 60, 6);

  assert.deepEqual(h.ratios, []);
  assert.equal(h.shadowMap.enabled, true);
  assert.deepEqual(h.cuts, []);
  assert.equal(h.governor.level, 0);
});

test('une machine à 40 images par seconde garde le décor', () => {
  const h = makeGovernor();
  run(h.governor, 40, 8);

  assert.deepEqual(h.ratios, [1, 0.75], 'résolution puis ombres, pas plus');
  assert.equal(h.shadowMap.enabled, false);
  assert.deepEqual(h.cuts, [], 'le décor reste à 40 images par seconde');
  assert.equal(h.governor.level, 3);
});

test('une machine à 20 images par seconde perd le décor, puis le retrouve', () => {
  const h = makeGovernor();
  run(h.governor, 20, 5);

  assert.equal(h.governor.level, 5);
  assert.deepEqual(h.ratios, [1, 0.75, 0.6]);
  assert.deepEqual(h.cuts, [true], 'le décor lourd est coupé');
  assert.equal(h.shadowMap.enabled, false);

  // Retour à 60 images par seconde : chaque palier remonte après deux fenêtres.
  run(h.governor, 60, 10);

  assert.equal(h.governor.level, 0);
  assert.deepEqual(h.ratios, [1, 0.75, 0.6, 0.75, 1]);
  assert.deepEqual(h.cuts, [true, false], 'le décor est remis en place');
  assert.equal(h.shadowMap.enabled, true);
  assert.equal(h.shadow.mapSize.x, 2048, 'la carte d’ombres retrouve sa taille');
});

test('un décor remis qui recoûte cher est verrouillé', () => {
  const h = makeGovernor();
  run(h.governor, 20, 5);
  run(h.governor, 60, 4);
  assert.equal(h.governor.level, 3, 'le décor est revenu');

  // La même machine retombe : on recoupe, et cette fois pour de bon.
  run(h.governor, 20, 1);
  assert.equal(h.governor.level, 4);
  assert.deepEqual(h.cuts, [true, false, true]);

  run(h.governor, 60, 10);
  assert.equal(h.governor.level, 4, 'le décor ne clignote plus');
  assert.deepEqual(h.cuts, [true, false, true]);
});

test('un départ en `fx=low` ne remonte jamais au-dessus de 0,7', () => {
  const h = makeGovernor(0.7);
  run(h.governor, 20, 5);

  assert.deepEqual(h.ratios, [0.7, 0.7, 0.6], 'aucun palier ne rajoute de pixels');
  run(h.governor, 60, 10);
  assert.equal(h.ratios.at(-1), 0.7, 'la remontée revient au départ, pas à 1');
});
