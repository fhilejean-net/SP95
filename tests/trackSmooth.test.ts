import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smoothTrackHeights } from '../src/world/trackSmooth.ts';

/**
 * Le relevé de Suzuka range ses cotes sur une grille de 18 cm. Le kart, lui, ne
 * peut pas absorber une marche de 18 cm à 135 km/h : le plancher saute, les
 * pneus perdent l'adhérence et le premier virage glisse. Le lissage ajuste un
 * plan local sur chaque sommet ; ces tests vérifient qu'il enlève bien les
 * marches, qu'il laisse intacte une pente régulière et qu'il ne mélange jamais
 * deux tabliers superposés.
 */

/** Grille `nx × nz` de pas `step`, avec une cote par nœud. */
function grid(nx: number, nz: number, step: number, height: (x: number, z: number) => number): Float32Array {
  const positions: number[] = [];
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) positions.push(ix * step, height(ix * step, iz * step), iz * step);
  }
  return new Float32Array(positions);
}

test('le lissage ramène les marches de 18 cm à une pente continue', () => {
  // Une route en escalier : 18 cm tous les 2 m, exactement la quantification du
  // modèle de Suzuka. On mesure la **courbure** (différence seconde) le long de
  // la route, pas la différence entre deux nœuds : sur une pente à 9 % et un pas
  // de 1 m, deux nœuds voisins diffèrent de 9 cm même parfaitement lisses. La
  // courbure, elle, est ce que la suspension encaisse : une marche de 18 cm sur
  // 1 m vaut une secousse, une rampe lisse vaut zéro.
  const nx = 81;
  const positions = grid(nx, 5, 1, (x) => 0.18 * Math.round(x / 2));
  const curvature = (values: Float32Array): number => {
    let worst = 0;
    for (let x = 3; x <= nx - 4; x++) {
      const i = (2 * nx + x) * 3 + 1;
      worst = Math.max(
        worst,
        Math.abs(values[i - 3] + values[i + 3] - 2 * values[i]),
      );
    }
    return worst;
  };
  const before = curvature(positions);
  assert.ok(before > 0.15, `la grille de départ doit être en escalier (${(before * 100).toFixed(0)} cm)`);

  const smoothed = smoothTrackHeights(positions, { radius: 8, passes: 2 });
  const after = curvature(smoothed);
  assert.ok(
    after < 0.03,
    `la route lissée garde une courbure de ${(after * 100).toFixed(1)} cm par mètre`,
  );
  // La moyenne ne bouge pas : on ne rabaisse pas la piste sous les roues.
  let sum = 0;
  let n = 0;
  for (let v = 0; v < smoothed.length / 3; v++) {
    sum += smoothed[v * 3 + 1] - positions[v * 3 + 1];
    n++;
  }
  assert.ok(Math.abs(sum / n) < 0.02, `le relief dérive de ${(sum / n).toFixed(3)} m`);
});

test('le lissage laisse une pente régulière intacte', () => {
  const nx = 41;
  const positions = grid(nx, 7, 2, (x) => 0.05 * x);
  const smoothed = smoothTrackHeights(positions, { radius: 8, passes: 2 });
  let worst = 0;
  for (let v = 0; v < smoothed.length / 3; v++) {
    const x = positions[v * 3];
    worst = Math.max(worst, Math.abs(smoothed[v * 3 + 1] - 0.05 * x));
  }
  assert.ok(worst < 0.005, `une rampe à 5 % est déformée de ${(worst * 100).toFixed(1)} cm`);
});

test('deux tabliers superposés ne se mélangent pas', () => {
  // Deux plaques au même X/Z, à 6 m l'une de l'autre : le pont de Suzuka.
  const lower = grid(11, 11, 2, () => 0);
  const upper = grid(11, 11, 2, () => 6);
  const positions = new Float32Array([...lower, ...upper]);
  const smoothed = smoothTrackHeights(positions, { radius: 8, passes: 2 });
  for (let v = 0; v < smoothed.length / 3; v++) {
    assert.ok(
      Math.abs(smoothed[v * 3 + 1] - positions[v * 3 + 1]) < 0.001,
      'un tablier a été tiré vers l’autre',
    );
  }
});

test('aucun sommet ne bouge de plus que le déplacement maximal', () => {
  const nx = 31;
  const positions = grid(nx, 7, 2, (x, z) => 0.18 * Math.round(x / 3) + 0.4 * Math.sin(z));
  const limit = 0.06;
  const smoothed = smoothTrackHeights(positions, { radius: 12, passes: 3, maxShift: limit });
  for (let v = 0; v < smoothed.length / 3; v++) {
    assert.ok(
      Math.abs(smoothed[v * 3 + 1] - positions[v * 3 + 1]) <= limit + 1e-6,
      'le lissage a dépassé son déplacement maximal',
    );
  }
});

test('le bord de l’asphalte ne bouge presque pas', () => {
  // Une plaque de 9 m de large : le rang de bord n'a de voisins que d'un côté.
  // Il doit rester quasi en place, sinon une marche s'ouvre entre l'asphalte et
  // l'herbe, qui n'est pas re-stampée.
  const nx = 31;
  const nz = 7;
  const positions = grid(nx, nz, 1, (x) => 0.18 * Math.round(x / 2));
  const smoothed = smoothTrackHeights(positions, { radius: 8, passes: 2 });
  let worst = 0;
  for (let z = 0; z < nz; z++) {
    for (const x of [0, nx - 1]) {
      const i = (z * nx + x) * 3 + 1;
      worst = Math.max(worst, Math.abs(smoothed[i] - positions[i]));
    }
  }
  assert.ok(worst <= 0.051, `le bord a glissé de ${(worst * 100).toFixed(1)} cm`);
});
