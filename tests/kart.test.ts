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
  const after = drive(world, car, 4.2);
  assert.ok(
    after > 100,
    `le kart plafonne à ${after.toFixed(0)} km/h après 4,2 s (départ ${before.toFixed(0)})`,
  );
});

test('le kart passe un washboard de 3 cm sans labourer la route', async () => {
  // Le plancher du collider tombait à 7 cm du sol : sur 3 cm de bosses il
  // frappait la route, le kart rebondissait et retombait à 1 km/h alors que la
  // Supra passait. Le plancher est maintenant à 18 cm.
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = TICK;
  const verts: number[] = [];
  const index: number[] = [];
  const rows = 221;
  const cols = 41;
  for (let i = 0; i < rows; i++) {
    const z = 10 - i * 0.5;
    // 3 cm de bosses, 4 m de longueur d'onde : bien plus dur que l'asphalte.
    for (let j = 0; j < cols; j++) verts.push(-20 + j, 0.03 * Math.sin((z * Math.PI) / 2), z);
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(index)).setFriction(1),
    ground,
  );

  const car = new Vehicle(world, { x: 0, y: 0.24, z: 5, heading: 0 }, kartSpec());
  drive(world, car, 0.6);
  const speed = drive(world, car, 3);
  assert.ok(speed > 60, `le kart se bloque à ${speed.toFixed(0)} km/h sur les bosses`);
  assert.ok(car.position.y > 0, 'le kart est passé sous la route');
});

test('le kart plafonne à la vitesse de pointe de sa boîte', async () => {
  // 13 500 tr/min en sixième (0,84) avec 6,2 de couple final et une roue de
  // 0,139 m : 136 km/h. Le limiteur écrêtait le régime sans couper le couple en
  // dernier rapport, et le kart montait à 190 km/h — deux fois sa boîte, avec
  // l'appui qui écrasait la caisse sur la piste.
  const world = await makeWorld();
  const car = new Vehicle(world, { x: 0, y: 1.2, z: 0, heading: 0 }, kartSpec());
  drive(world, car, 0.5);
  const top = drive(world, car, 16);
  assert.ok(top > 125, `le kart ne dépasse pas ${top.toFixed(0)} km/h`);
  assert.ok(top < 142, `le kart prend ${top.toFixed(0)} km/h, au-delà de sa boîte`);
  assert.ok(car.position.y > 0, 'le kart est passé sous la route');
});
