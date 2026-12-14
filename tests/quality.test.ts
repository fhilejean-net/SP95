import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as THREE from 'three';
import { QualityGovernor } from '../src/render/quality.ts';

// Le gouverneur lit la taille de la fenêtre pour redimensionner le renderer :
// les tests tournent sous Node, sans DOM.
(globalThis as unknown as { window: { innerWidth: number; innerHeight: number } }).window = {
  innerWidth: 1280,
  innerHeight: 720,
};

interface Harness {
  governor: QualityGovernor;
  ratios: number[];
  shadowMap: { enabled: boolean };
  shadow: { mapSize: { x: number; y: number }; map: object | null };
  sceneryCuts: number;
}

function makeGovernor(): Harness {
  const ratios: number[] = [];
  const shadowMap = { enabled: true };
  const shadow = {
    mapSize: {
      x: 2048,
      y: 2048,
      set(x: number, y: number) {
        this.x = x;
        this.y = y;
      },
    },
    map: { dispose() {} } as object | null,
  };
  const renderer = {
    shadowMap,
    getPixelRatio: () => 1,
    setPixelRatio: (ratio: number) => ratios.push(ratio),
    setSize: () => {},
  };
  const sun = { shadow };
  let sceneryCuts = 0;
  const governor = new QualityGovernor(
    renderer as unknown as THREE.WebGLRenderer,
    1,
    sun as unknown as THREE.DirectionalLight,
    undefined,
    () => {
      sceneryCuts++;
    },
  );
  return {
    governor,
    ratios,
    shadowMap,
    shadow: shadow as unknown as Harness['shadow'],
    get sceneryCuts() {
      return sceneryCuts;
    },
  } as Harness;
}

/** Avance le gouverneur d'une fenêtre de mesure à la cadence donnée. */
function runWindow(governor: QualityGovernor, fps: number): void {
  const step = 1 / fps;
  // Une image de marge : la somme des pas tombe parfois juste sous les 2,5 s.
  for (let i = 0; i < Math.ceil(fps * 2.6); i++) governor.update(step);
}

test('le gouverneur ne touche à rien au-delà de 48 images par seconde', () => {
  const h = makeGovernor();
  for (let i = 0; i < 6; i++) runWindow(h.governor, 60);

  assert.deepEqual(h.ratios, []);
  assert.equal(h.shadowMap.enabled, true);
  assert.equal(h.sceneryCuts, 0);
  assert.equal(h.governor.settled, false);
});

test('une machine à 40 images par seconde garde les ombres puis le décor', () => {
  const h = makeGovernor();
  for (let i = 0; i < 8; i++) runWindow(h.governor, 40);

  assert.equal(h.shadowMap.enabled, false, 'les ombres finissent coupées');
  assert.deepEqual(h.ratios, [1, 0.75], 'résolution puis ombres, pas plus');
  assert.equal(h.sceneryCuts, 0, 'le décor reste à 40 images par seconde');
  assert.equal(h.governor.level, 3);
  assert.equal(h.governor.settled, false);
});

test('une machine à 20 images par seconde perd le décor et la résolution', () => {
  const h = makeGovernor();
  runWindow(h.governor, 20);
  assert.equal(h.governor.level, 1);
  assert.deepEqual(h.ratios, [1]);

  runWindow(h.governor, 20);
  assert.equal(h.shadow.mapSize.x, 1024, 'la carte d’ombres passe à 1024²');
  assert.equal(h.shadow.map, null, 'l’ancienne carte est libérée');

  runWindow(h.governor, 20);
  assert.equal(h.shadowMap.enabled, false);
  assert.deepEqual(h.ratios, [1, 0.75]);

  runWindow(h.governor, 20);
  assert.equal(h.sceneryCuts, 1, 'le décor lourd est coupé une seule fois');
  assert.equal(h.governor.level, 4);

  runWindow(h.governor, 20);
  assert.equal(h.governor.level, 5);
  assert.equal(h.governor.settled, true);
  assert.deepEqual(h.ratios, [1, 0.75, 0.6]);

  // Une fois au dernier palier, plus rien ne bouge.
  runWindow(h.governor, 5);
  assert.equal(h.sceneryCuts, 1);
  assert.deepEqual(h.ratios, [1, 0.75, 0.6]);
});
