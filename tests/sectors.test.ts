import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTOR_COUNT, SectorTimer, formatDelta } from '../src/game/sectors.ts';
import {
  buildSuzukaProgress,
  SUZUKA_MAP_WAYPOINTS,
  SUZUKA_SECTOR_COUNT,
  SUZUKA_SECTOR_NAMES,
  SUZUKA_TRACK_MAP,
} from '../src/game/suzukaSectors.ts';
import {
  PIT_LANE_X,
  PIT_THROATS,
  PIT_WALL_OUTER,
  insidePit,
  pitWallGap,
  stallCentre,
} from '../src/world/pitLayout.ts';

/** Un tour de 3 000 m : frontières à 1 000 et 2 000 m. */
function lap(timer: SectorTimer, first: number, second: number, third: number): void {
  timer.arm();
  timer.update(first / 2, 400);
  timer.update(first / 2, 1000);
  timer.update(second / 2, 1500);
  timer.update(second / 2, 2000);
  timer.update(0, 2400);
  timer.completeLap(first + second + third);
}

test('un tour se découpe en trois secteurs dont la somme fait le tour', () => {
  const timer = new SectorTimer(3000, null);
  timer.arm();
  timer.update(15, 500);
  timer.update(15, 1000);
  timer.update(16, 1500);
  timer.update(15, 2000);
  timer.update(10, 2400);

  let snapshot = timer.snapshot();
  assert.equal(snapshot.count, SECTOR_COUNT);
  assert.equal(snapshot.running, 2);
  assert.equal(Number(snapshot.splits[0]!.time.toFixed(3)), 30);
  assert.equal(Number(snapshot.splits[1]!.time.toFixed(3)), 31);
  assert.equal(Number(snapshot.partial.toFixed(3)), 10);

  timer.completeLap(90);
  snapshot = timer.snapshot();
  const total = snapshot.splits.reduce((sum, split) => sum + (split?.time ?? 0), 0);
  assert.equal(Number(total.toFixed(6)), 90);
  assert.equal(Number(snapshot.splits[2]!.time.toFixed(3)), 29);
  assert.equal(snapshot.running, -1);
});

test('les écarts se comparent au meilleur tour, en vert ou en rouge', () => {
  const timer = new SectorTimer(3000, null);
  lap(timer, 30, 31, 29);
  let snapshot = timer.snapshot();
  assert.equal(snapshot.reference, 90);
  assert.equal(snapshot.splits[0]!.delta, 0);

  // Un tour plus rapide de 1 s par secteur devient la référence.
  lap(timer, 29, 30, 28);
  snapshot = timer.snapshot();
  assert.equal(snapshot.reference, 87);
  assert.equal(Number(snapshot.splits[0]!.delta!.toFixed(3)), 0);

  // Le tour suivant perd 2 s par secteur.
  lap(timer, 31, 32, 30);
  snapshot = timer.snapshot();
  for (const split of snapshot.splits) {
    assert.equal(Number(split!.delta!.toFixed(3)), 2);
  }
  assert.equal(formatDelta(2), '+2.000');
  assert.equal(formatDelta(-0.324), '−0.324');
});

test('un chrono peut avoir plus de trois secteurs', () => {
  const timer = SectorTimer.withSectorCount(9, null);
  timer.arm();
  for (let index = 0; index < 8; index++) {
    for (let step = 0; step < 4; step++) timer.tick(2.5);
    timer.closeSector();
  }
  assert.equal(Number(timer.snapshot().splits[0]!.time.toFixed(3)), 10);
  timer.update(8, 0);
  timer.completeLap(88);
  const snapshot = timer.snapshot();
  assert.equal(snapshot.count, 9);
  assert.equal(snapshot.splits.length, 9);
  const total = snapshot.splits.reduce((sum, split) => sum + (split?.time ?? 0), 0);
  assert.equal(Number(total.toFixed(3)), 88);
});

test('un tour avec un secteur perdu ne devient pas la référence', () => {
  const timer = SectorTimer.withSectorCount(9, null);
  timer.arm();
  timer.tick(5);
  timer.closeSector();
  timer.tick(10);
  timer.completeLap(100);
  const snapshot = timer.snapshot();
  assert.equal(snapshot.reference, null);
  assert.equal(snapshot.splits[0]!.time, 5);
  assert.equal(snapshot.splits[1], null);
  assert.equal(snapshot.splits[8], null);
});

test('le tracé de secours part de la grille et suit le sens de la course', () => {
  assert.equal(SUZUKA_TRACK_MAP.length, SUZUKA_MAP_WAYPOINTS.length + 1);
  assert.deepEqual(SUZUKA_TRACK_MAP[0], { x: 500, z: 430 });
  // La boucle s'arrête à la sortie du dernier virage ; la ligne droite de
  // départ est refermée par le dessin, car la grille n'a pas d'asphalte.
  assert.deepEqual(SUZUKA_TRACK_MAP[SUZUKA_TRACK_MAP.length - 1], { x: 486, z: 248.5 });
});

test('les secteurs partent de la ligne de départ, pas du premier nœud', () => {
  const loop = [
    { x: 50, z: 0 },
    { x: 400, z: 0 },
    { x: 400, z: 400 },
    { x: 0, z: 400 },
    { x: 0, z: 0 },
  ];
  // La boucle démarre à 50 m du coin ; la ligne est au coin. La boucle tournée
  // doit commencer sur la ligne et les frontières tomber à 1/9 du tour.
  const progress = buildSuzukaProgress(loop, { x: 0, z: 0 });
  assert.equal(Number(progress.total.toFixed(3)), 1600);
  assert.deepEqual(progress.points[0], { x: 0, y: 0, z: 0 });
  assert.equal(progress.boundaries.length, SUZUKA_SECTOR_COUNT - 1);
  assert.ok(Math.abs(progress.boundaries[0] - 1600 / 9) < 0.001);
  assert.ok(Math.abs(progress.markers[0].x - 1600 / 9) < 0.5);
  assert.ok(Math.abs(progress.markers[0].z) < 0.001);
  // La distance se mesure depuis la ligne, dans le sens de la course.
  assert.ok(Math.abs(progress.distanceAt(100, 0, 0) - 100) < 0.5);
  assert.ok(Math.abs(progress.distanceAt(0, 0, 10) - 1590) < 0.5);
  // Le passage sur la ligne donne zéro, pas la longueur du tour.
  assert.ok(Math.min(progress.distanceAt(0, 0, 0), 1600 - progress.distanceAt(0, 0, 0)) < 0.5);
});

test('les huit frontières sont à distance égale sur le tracé', () => {
  const radius = 300;
  const circle = Array.from({ length: 720 }, (_, index) => {
    const angle = (index / 720) * Math.PI * 2;
    return { x: Math.cos(angle) * radius, y: 0, z: Math.sin(angle) * radius };
  });
  const progress = buildSuzukaProgress(circle, { x: radius, z: 0 });
  assert.equal(progress.markers.length, SUZUKA_SECTOR_COUNT - 1);
  assert.equal(SUZUKA_SECTOR_NAMES.length, SUZUKA_SECTOR_COUNT);
  const expected = (2 * Math.PI * radius) / SUZUKA_SECTOR_COUNT;
  for (const [index, marker] of progress.markers.entries()) {
    assert.ok(Math.abs(Math.hypot(marker.x, marker.z) - radius) < 0.5);
    const distance = progress.distanceAt(marker.x, 0, marker.z);
    const target = expected * (index + 1);
    const gap = Math.min(Math.abs(distance - target), progress.total - Math.abs(distance - target));
    assert.ok(gap < 1, `frontière ${index + 1} à ${distance.toFixed(1)} m`);
  }
});

test('la voie des stands est derrière le muret et roulable', () => {
  // La voie est entièrement du côté extérieur du muret.
  assert.ok(PIT_LANE_X + 4.3 < PIT_WALL_OUTER);
  // Le centre de chaque box est du bitume de stands.
  for (let index = 0; index < 8; index++) {
    assert.equal(insidePit(PIT_LANE_X, stallCentre(index)), true);
  }
  // La piste elle-même n'en fait pas partie.
  assert.equal(insidePit(0, stallCentre(0)), false);
});

test('les ouvertures du muret tombent sur les raccordements', () => {
  for (const throat of PIT_THROATS) {
    assert.equal(pitWallGap(0, throat.outerFrom + 2, throat.outerTo - 2), true);
    // Entre les deux raccordements, le mur est continu.
    assert.equal(pitWallGap(0, -450, -447), false);
    // Les raccordements traversent le dégagement jusqu'au bord des vibreurs,
    // en biais : le milieu du quadrilatère est du bitume.
    const middle = (throat.innerFrom + throat.innerTo + throat.outerFrom + throat.outerTo) / 4;
    assert.equal(insidePit(-15, middle), true);
    // Le biais est réel : le bord piste et le bord voie ne sont pas au même z.
    assert.notEqual(throat.innerFrom, throat.outerFrom);
  }
});
