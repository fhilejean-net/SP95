import test from 'node:test';
import assert from 'node:assert/strict';
import { pickVisibleGrass } from '../src/render/grassLod.ts';

/** Une touffe sur l'axe des x, à la distance donnée. */
function line(count: number, step = 10): { x: number; z: number }[] {
  return Array.from({ length: count }, (_, i) => ({ x: i * step, z: 0 }));
}

test('herbe : seules les touffes proches sont dessinées, de la plus proche à la plus lointaine', () => {
  const spots = line(10);
  const out: number[] = [];
  const taken = pickVisibleGrass(spots, 0, 0, 35, 100, out);
  assert.equal(taken, 4, 'quatre touffes dans un rayon de 35 m');
  assert.deepEqual(out.slice(0, taken), [0, 1, 2, 3]);
});

test('herbe : le plafond garde les touffes les plus proches', () => {
  const spots = line(40, 2);
  const out: number[] = [];
  const taken = pickVisibleGrass(spots, 0, 0, 200, 5, out);
  assert.equal(taken, 5);
  assert.deepEqual(out.slice(0, taken), [0, 1, 2, 3, 4]);
});

test('herbe : le tri suit la voiture, pas l’origine du monde', () => {
  const spots = line(6);
  const out: number[] = [];
  const taken = pickVisibleGrass(spots, 52, 0, 25, 10, out);
  assert.equal(taken, 3);
  assert.deepEqual(out.slice(0, taken), [5, 4, 3]);
});

test('herbe : aucune touffe dessinée loin de tout', () => {
  const out: number[] = [];
  assert.equal(pickVisibleGrass(line(4), 10_000, 10_000, 58, 320, out), 0);
});

test('herbe : une liste vide ne remplit rien', () => {
  const out: number[] = [];
  assert.equal(pickVisibleGrass([], 0, 0, 58, 320, out), 0);
});
