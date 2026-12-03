import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { Vehicle, type VehicleInput } from '../src/physics/vehicle.ts';
import { CARS } from '../src/game/cars.ts';
import { DEFAULT_SETUP, resolveSpec } from '../src/game/tuning.ts';

const TICK = 1 / 120;

async function makeWorld() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = TICK;
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(5000, 1, 5000).setFriction(1), ground);
  return world;
}

/** Roule à fond pendant `seconds`, renvoie la vitesse en km/h. */
function drive(world: RAPIER.World, car: Vehicle, seconds: number): number {
  const input: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false, riderLean: 0 };
  const steps = Math.round(seconds / TICK);
  for (let i = 0; i < steps; i++) {
    car.step(TICK, input, world);
    world.step();
  }
  return car.speed * 3.6;
}

function kartSpec() {
  const def = CARS.find((car) => car.id === 'kart');
  assert.ok(def, 'le kart doit rester au registre');
  return resolveSpec(DEFAULT_SETUP, def!.spec);
}

test('le kart tient sa fiche : 100 km/h en moins de 5 s', async () => {
  // Le kart a un premier rapport de 26:1 et des roues de 0,139 m : le volant
  // reflétait 7,8 tonnes à la roue et la caisse plafonnait à 17 km/h à fond.
  const world = await makeWorld();
  const car = new Vehicle(world, { x: 0, y: 1.2, z: 0, heading: 0 }, kartSpec());
  // Laisse la suspension se poser avant de mesurer.
  drive(world, car, 0.5);
  const before = car.speed * 3.6;
  const after = drive(world, car, 4);
  assert.ok(
    after > 100,
    `le kart plafonne à ${after.toFixed(0)} km/h après 4 s (départ ${before.toFixed(0)})`,
  );
});

test('le kart reste sous les 200 km/h annoncés', async () => {
  const world = await makeWorld();
  const car = new Vehicle(world, { x: 0, y: 1.2, z: 0, heading: 0 }, kartSpec());
  drive(world, car, 0.5);
  const top = drive(world, car, 12);
  assert.ok(top > 150, `le kart ne dépasse pas ${top.toFixed(0)} km/h`);
  assert.ok(top < 205, `le kart prend ${top.toFixed(0)} km/h, au-dessus de sa fiche`);
});
