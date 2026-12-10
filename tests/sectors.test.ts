import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTOR_COUNT, SectorTimer, formatDelta } from '../src/game/sectors.ts';
import {
  SUZUKA_GATES,
  SUZUKA_SECTOR_NAMES,
  SUZUKA_TRACK_MAP,
  crossedSectorGate,
  nearSectorGate,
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

test('un circuit à portes peut avoir plus de trois secteurs', () => {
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

test('un tour avec une porte manquée ne devient pas la référence', () => {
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

test('le tracé de la mini-carte suit le départ puis les huit portes', () => {
  assert.equal(SUZUKA_TRACK_MAP.length, SUZUKA_GATES.length + 1);
  assert.deepEqual(SUZUKA_TRACK_MAP[0], { x: 500, z: 430 });
  for (let index = 0; index < SUZUKA_GATES.length; index++) {
    assert.equal(SUZUKA_TRACK_MAP[index + 1].x, SUZUKA_GATES[index].x);
    assert.equal(SUZUKA_TRACK_MAP[index + 1].z, SUZUKA_GATES[index].z);
  }
});

test('une porte se ferme aussi quand le cap ne correspond pas au vecteur', () => {
  // Le repli de proximité : le joueur traverse la porte dans l'autre sens, ou
  // la trajectoire coupe la ligne en biais. Tant qu'il est sur la porte et à
  // la bonne hauteur, le secteur avance.
  const gate = SUZUKA_GATES[0];
  assert.equal(nearSectorGate({ x: gate.x + 2, y: gate.y, z: gate.z + 2 }, gate), true);
  assert.equal(nearSectorGate({ x: gate.x + 30, y: gate.y, z: gate.z }, gate), false);
  assert.equal(nearSectorGate({ x: gate.x, y: gate.y + 12, z: gate.z }, gate), false);
  // 10 m avant la ligne, dans l'axe : le secteur ne doit pas se fermer là.
  assert.equal(
    nearSectorGate(
      { x: gate.x - gate.forwardX * 10, y: gate.y, z: gate.z - gate.forwardZ * 10 },
      gate,
    ),
    false,
  );
});

test('un tour complet ferme les huit portes, pas seulement la première', () => {
  const timer = SectorTimer.withSectorCount(SUZUKA_GATES.length + 1);
  timer.arm();
  for (let index = 0; index < SUZUKA_GATES.length; index++) {
    timer.tick(1.25);
    assert.equal(timer.closeSector(), index);
  }
  const snapshot = timer.snapshot();
  assert.equal(snapshot.running, SUZUKA_GATES.length);
  assert.equal(snapshot.splits.slice(0, SUZUKA_GATES.length).every((split) => split !== null), true);
  timer.completeLap(10.25);
  const complete = timer.snapshot();
  assert.equal(complete.running, -1);
  assert.equal(complete.splits[SUZUKA_GATES.length]?.time, 0.25);
});

test('les portes de Suzuka se ferment dans le sens de la course', () => {
  assert.equal(SUZUKA_SECTOR_NAMES.length, SUZUKA_GATES.length + 1);
  const gate = SUZUKA_GATES[0];
  const before = { x: gate.x, y: gate.y, z: gate.z + 5 };
  const after = { x: gate.x, y: gate.y, z: gate.z - 5 };
  assert.equal(crossedSectorGate(before, after, gate), true);
  // Le même segment à l'envers ne ferme rien.
  assert.equal(crossedSectorGate(after, before, gate), false);
  // Trop loin sur le côté, ou sur l'autre pont : aucune fermeture.
  assert.equal(crossedSectorGate({ ...before, x: gate.x + 30 }, { ...after, x: gate.x + 30 }, gate), false);
  assert.equal(crossedSectorGate({ ...before, y: gate.y + 12 }, { ...after, y: gate.y + 12 }, gate), false);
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
