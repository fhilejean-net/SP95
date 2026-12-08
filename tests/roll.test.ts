import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { NEUTRAL_INPUT, Vehicle, type VehicleSpec } from '../src/physics/vehicle.ts';
import { CARS } from '../src/game/cars.ts';
import { DEFAULT_SETUP, resolveSpec, type Setup } from '../src/game/tuning.ts';

/**
 * Le retournement en virage.
 *
 * Rapporté en jeu : « j'ai pris un virage normal et la voiture s'est retournée ».
 * Le seuil de basculement d'une caisse est (voie / 2) ÷ (hauteur du centre de
 * masse). Mesuré sur les fiches livrées : 1,38 g pour la Supra de série, dont
 * les pneus route produisent 1,30 g, et 1,66 g pour la F1 montée piste + slick
 * + appui, dont les pneus en produisent 2,78 g. Autrement dit : la voiture
 * demandait plus d'adhérence que sa voie ne pouvait en supporter. On mesure ici
 * les deux côtés — le seuil géométrique pour toutes les fiches, et le
 * comportement réel au braquage.
 */

const TICK = 1 / 120;

/** Les réglages qui changent le plus l'adhérence (donc le seuil). */
const SETUPS: { name: string; setup: Setup }[] = [
  { name: 'série', setup: DEFAULT_SETUP },
  { name: 'semi-slick', setup: { ...DEFAULT_SETUP, tires: 1 } },
  { name: 'piste + slick + appui', setup: { ...DEFAULT_SETUP, suspension: 2, tires: 4, aero: 2 } },
];

async function makeWorld(): Promise<RAPIER.World> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = TICK;
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(5000, 1, 5000).setFriction(1), ground);
  return world;
}

test('aucune voiture ne bascule sous l’adhérence de ses propres pneus', async () => {
  const world = await makeWorld();
  for (const def of CARS) {
    for (const { name, setup } of SETUPS) {
      const spec = resolveSpec(setup, def.spec);
      const car = new Vehicle(world, { x: 0, y: 1, z: 0, heading: 0 }, spec);
      // Hauteur du centre de masse **posée**, pas la cote de la fiche : la
      // géométrie du seuil dépend de l'endroit où la caisse s'arrête vraiment
      // sur ses ressorts. Un ressort qui s'enfonce de plus que prévu, ou une
      // butée qui pousse, déplacerait le centre de masse sans que la fiche
      // change — c'est ce que cette mesure surveille.
      for (let i = 0; i < Math.round(1.5 / TICK); i++) {
        car.step(TICK, NEUTRAL_INPUT, world);
        world.step();
      }
      const nominalRest = spec.wheelRadius + spec.rideHeight - 0.12;
      const settled = car.body.translation().y + car.comHeight - nominalRest;
      const grip = Math.max(spec.muFront, spec.muRear);
      const threshold = spec.track / 2 / settled;
      assert.ok(
        settled > 0.05,
        `${def.id} (${name}) : centre de masse à ${settled.toFixed(3)} m du sol`,
      );
      assert.ok(
        threshold >= 1.3 * grip * 0.97,
        `${def.id} (${name}) basculerait à ${threshold.toFixed(2)} g pour des pneus à ` +
          `${grip.toFixed(2)} g (centre de masse à ${settled.toFixed(3)} m)`,
      );
      world.removeRigidBody(car.body);
    }
  }
});

/** Virage à fond de volant à `entry` km/h : assiette minimale et roulis maximal. */
async function corner(
  spec: VehicleSpec,
  entry: number,
): Promise<{ minUp: number; rollDeg: number; kmh: number }> {
  const world = await makeWorld();
  const car = new Vehicle(world, { x: 0, y: 0.9, z: 0, heading: 0 }, spec);
  const run = (input: typeof NEUTRAL_INPUT) => {
    car.step(TICK, input, world);
    world.step();
  };
  for (let i = 0; i < Math.round(0.8 / TICK); i++) run(NEUTRAL_INPUT);
  while (car.telemetryState.speedKmh < entry && car.position.z > -600) {
    run({ throttle: 1, brake: 0, steer: 0, handbrake: false });
  }
  let minUp = 1;
  let roll = 0;
  for (let i = 0; i < Math.round(4 / TICK); i++) {
    run({ throttle: 0.6, brake: 0, steer: 1, handbrake: false });
    const q = car.rotation;
    minUp = Math.min(minUp, 1 - 2 * (q.x * q.x + q.z * q.z));
    roll = Math.max(roll, Math.abs((Math.asin(Math.max(-1, Math.min(1, -2 * q.z))) * 180) / Math.PI));
  }
  return { minUp, rollDeg: roll, kmh: car.telemetryState.speedKmh };
}

test('braquage à fond : la Supra et la F1 montées piste restent sur leurs roues', async () => {
  // Reproduit le cas mesuré : la F1 en slick + appui se retournait à 160 km/h
  // (up.y −0,08), et la Supra n'avait que quelques pour cent de marge.
  const supra = CARS.find((car) => car.id === 'supra')!;
  const f1 = CARS.find((car) => car.id === 'f1')!;
  const race: Setup = { ...DEFAULT_SETUP, suspension: 2, tires: 4, aero: 2 };

  for (const [def, setup, entry] of [
    [supra, DEFAULT_SETUP, 140],
    [supra, race, 160],
    [f1, race, 160],
  ] as const) {
    const result = await corner(resolveSpec(setup, def.spec), entry);
    assert.ok(
      result.minUp > 0.9,
      `${def.id} se couche au braquage à ${entry} km/h (up.y ${result.minUp.toFixed(2)}, ` +
        `roulis ${result.rollDeg.toFixed(0)}°)`,
    );
    assert.ok(
      result.kmh > entry * 0.5,
      `${def.id} s'arrête à ${result.kmh.toFixed(0)} km/h : il ne tourne pas, il laboure`,
    );
  }
});

test('un choc latéral ne couche pas la caisse', async () => {
  // Un vibreur pris de travers ne pousse pas la caisse progressivement : il la
  // fait tourner d'un coup. On rejoue ça — 2,6 rad/s de roulis en roulant — et
  // on exige qu'elle reste sur ses roues. Mesuré avant la correction du centre
  // de masse, 6 rad/s suffisaient à la coucher ; c'est le cas que ce test
  // surveille.
  const world = await makeWorld();
  const rx7 = CARS.find((car) => car.id === 'rx7')!;
  const car = new Vehicle(world, { x: 0, y: 0.9, z: 0, heading: 0 }, rx7.spec);
  for (let i = 0; i < Math.round(1.2 / TICK); i++) {
    car.step(TICK, NEUTRAL_INPUT, world);
    world.step();
  }
  car.body.setLinvel({ x: 6, y: 0, z: -18 }, true);
  car.body.setAngvel({ x: 0, y: 0, z: 2.6 }, true);
  let minUp = 1;
  for (let i = 0; i < Math.round(2.5 / TICK); i++) {
    car.step(TICK, NEUTRAL_INPUT, world);
    world.step();
    const q = car.rotation;
    minUp = Math.min(minUp, 1 - 2 * (q.x * q.x + q.z * q.z));
  }
  const q = car.rotation;
  const up = 1 - 2 * (q.x * q.x + q.z * q.z);
  assert.ok(minUp > 0.55, `la caisse passe sur le flanc (up.y min ${minUp.toFixed(2)})`);
  assert.ok(up > 0.9, `la caisse ne revient pas sur ses roues (up.y ${up.toFixed(2)})`);
});
