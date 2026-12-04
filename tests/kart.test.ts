import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { GROUP_GROUND, Vehicle, type VehicleInput } from '../src/physics/vehicle.ts';
import { add, rotate, vec3 } from '../src/physics/math.ts';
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
  // Le sol du jeu est dans GROUP_GROUND : la boîte de collision du châssis ne
  // collisionne qu'avec les murs, ce sont les rayons de roue qui portent la
  // voiture. Sans ce groupe, le cuboid du châssis repose sur la piste et les
  // roues pendent — le test mesurerait une voiture posée sur sa boîte.
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(index))
      .setFriction(1)
      .setCollisionGroups((GROUP_GROUND << 16) | 0xffff),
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


/** Un sol en trimesh, avec une marche optionnelle de `height` à z = -300. */
function stepWorld(stepHeight: number | null) {
  const step = stepHeight !== null;
  const STEP_Z = -300;
  const STEP_H = stepHeight ?? 0;
  const verts: number[] = [];
  const index: number[] = [];
  const slab = (zFrom: number, zTo: number, y: number): void => {
    const cols = 41;
    const rows = Math.round(zFrom - zTo) + 1;
    const base = verts.length / 3;
    for (let i = 0; i < rows; i++) {
      const z = zFrom - i;
      for (let j = 0; j < cols; j++) verts.push(-20 + j, y, z);
    }
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = base + i * cols + j;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        index.push(a, c, b, b, c, d);
      }
    }
  };
  // Deux dalles jointives à l'arête : une grille unique relierait les deux
  // cotes par une rampe d'un mètre, et le kart la monterait sans jamais
  // toucher la marche qu'on veut lui faire avaler.
  slab(80, step ? STEP_Z : -900, 0);
  if (step) slab(STEP_Z, -900, STEP_H);
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = TICK;
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  // Le sol du jeu est dans GROUP_GROUND : la boîte de collision du châssis ne
  // collisionne qu'avec les murs, ce sont les rayons de roue qui portent la
  // voiture. Sans ce groupe, le cuboid du châssis repose sur la piste et les
  // roues pendent — le test mesurerait une voiture posée sur sa boîte.
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(index))
      .setFriction(1)
      .setCollisionGroups((GROUP_GROUND << 16) | 0xffff),
    ground,
  );
  const road = (z: number): number => (step && z <= STEP_Z ? STEP_H : 0);
  return { world, road, STEP_Z, STEP_H };
}

/** Point le plus bas du plancher dessiné, et sa pénétration dans le sol. */
function floorPenetration(car: Vehicle, road: (z: number) => number): number {
  const floor = car.spec.bodyFloor;
  assert.ok(floor, 'le kart doit déclarer le plancher de sa caisse');
  const p = car.position;
  const q = car.rotation;
  let deepest = 0;
  for (const sx of [-floor.halfX, floor.halfX]) {
    for (const sz of [floor.zMin, floor.zMax]) {
      const point = add(p, rotate(q, vec3(sx, floor.y, sz)));
      deepest = Math.max(deepest, road(point.z) - point.y);
    }
  }
  return deepest;
}

test('le plancher du kart ne traverse pas un vibreur de 5 cm à 135 km/h', async () => {
  // Le vibreur est une marche de 5 cm en travers de la piste. La roue monte la
  // marche, la suspension se comprime, mais la caisse est un solide rigide
  // tenu par quatre rayons : son plancher n'a aucun contact avec le sol et
  // passe donc sous la marche pendant que la suspension rattrape. On mesure le
  // point le plus bas du plancher **dessiné** (spec.bodyFloor, relevé sur le
  // maillage du kart) contre le dessus du vibreur, à chaque pas de calcul.
  const { world, road, STEP_Z } = stepWorld(0.05);
  const spec = kartSpec();
  const car = new Vehicle(world, { x: 0, y: 0.6, z: 0, heading: 0 }, spec);
  const input: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false, riderLean: 0 };

  let deepest = 0;
  let speedAtKerb = 0;
  for (let i = 0; i < Math.round(24 / TICK); i++) {
    car.step(TICK, input, world);
    world.step();
    if (car.position.z < STEP_Z - 8) break;
    deepest = Math.max(deepest, floorPenetration(car, road));
    if (Math.abs(car.position.z - STEP_Z) < 2) speedAtKerb = Math.max(speedAtKerb, car.speed * 3.6);
  }

  assert.ok(
    speedAtKerb > 125,
    `le kart doit arriver au vibreur à sa vitesse de pointe, pas à ${speedAtKerb.toFixed(0)} km/h`,
  );
  assert.ok(
    deepest <= 0.0005,
    `le plancher passe ${(deepest * 1000).toFixed(0)} mm sous le vibreur à ${speedAtKerb.toFixed(0)} km/h`,
  );
});

test('le plancher du kart ne traverse pas un vibreur plus haut que sa garde au sol', async () => {
  // À 135 km/h la caisse a 69 mm de garde : un vibreur de 5 cm passe sous le
  // plancher, un de 10 cm non. « Ne traverse plus jamais un vibreur » veut donc
  // dire que la garde ne dépend plus de la hauteur de la marche. Le vibreur de
  // 10 cm mesure 21 mm de traversée sans la garde : c'est le cas qui prouve
  // que la correction n'est pas seulement un réglage de hauteur.
  const { world, road, STEP_Z } = stepWorld(0.1);
  const car = new Vehicle(world, { x: 0, y: 0.6, z: 0, heading: 0 }, kartSpec());
  const input: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false, riderLean: 0 };

  let deepest = 0;
  let speedAtKerb = 0;
  for (let i = 0; i < Math.round(24 / TICK); i++) {
    car.step(TICK, input, world);
    world.step();
    if (car.position.z < STEP_Z - 8) break;
    deepest = Math.max(deepest, floorPenetration(car, road));
    if (Math.abs(car.position.z - STEP_Z) < 2) speedAtKerb = Math.max(speedAtKerb, car.speed * 3.6);
  }

  assert.ok(speedAtKerb > 125, `le kart arrive à ${speedAtKerb.toFixed(0)} km/h, pas 135`);
  assert.ok(
    deepest <= 0.0005,
    `le plancher passe ${(deepest * 1000).toFixed(0)} mm sous un vibreur de 10 cm à ` +
      `${speedAtKerb.toFixed(0)} km/h`,
  );
});

test('le plancher du kart ne traverse pas un vibreur freiné à 135 km/h', async () => {
  // Le cas qui cassait vraiment le plancher : le kart arrive à 135 km/h, freine
  // pour le virage et avale le vibreur de 5 cm en pleine plongée. La caisse
  // pique du nez, la suspension avant se comprime, et rien ne retenait le
  // plancher — 41 mm sous le bitume sur le plat, bien plus sous la marche.
  // Les roues sont des rayons ; seul le plancher peut porter.
  const { world, road, STEP_Z } = stepWorld(0.05);
  const car = new Vehicle(world, { x: 0, y: 0.6, z: 0, heading: 0 }, kartSpec());
  const full: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false, riderLean: 0 };
  const brake: VehicleInput = { throttle: 0, brake: 1, steer: 0, handbrake: false, riderLean: 0 };

  let deepest = 0;
  let speedAtKerb = 0;
  for (let i = 0; i < Math.round(24 / TICK); i++) {
    const diving = car.position.z < STEP_Z + 15;
    car.step(TICK, diving ? brake : full, world);
    world.step();
    if (car.position.z < STEP_Z - 8) break;
    deepest = Math.max(deepest, floorPenetration(car, road));
    if (Math.abs(car.position.z - STEP_Z) < 2) speedAtKerb = Math.max(speedAtKerb, car.speed * 3.6);
  }

  assert.ok(
    speedAtKerb > 110,
    `le kart franchit le vibreur à ${speedAtKerb.toFixed(0)} km/h, trop lentement pour le cas`,
  );
  assert.ok(
    deepest <= 0.0005,
    `le plancher passe ${(deepest * 1000).toFixed(0)} mm sous le vibreur en freinant, ` +
      `à ${speedAtKerb.toFixed(0)} km/h`,
  );
});

test('un trottoir sous le débord de la caisse ne soulève pas le kart', async () => {
  // Le kart fait 1,24 m de large pour 1,01 m de voie : ses pods débordent de
  // 11 cm au-delà des roues. Protéger ce débord faisait monter la caisse — le
  // roulis la posait sur le trottoir, la garde la relevait, et les deux se
  // renvoyaient la balle jusqu'à 0,6 m de haut, kart sur le flanc à 3 km/h.
  // Le plancher protégé est celui du pan, entre les roues (x ±0,47 m).
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = TICK;
  const verts: number[] = [];
  const index: number[] = [];
  // Route jusqu'à x = 0,6 m, trottoir à +10 cm au-delà : le pod (0,62) est
  // au-dessus, le pneu (0,589) non.
  const slab = (xFrom: number, xTo: number, y: number): void => {
    const rows = 981;
    const cols = 41;
    const base = verts.length / 3;
    for (let i = 0; i < rows; i++) {
      const z = 80 - i;
      for (let j = 0; j < cols; j++) verts.push(xFrom + ((xTo - xFrom) * j) / (cols - 1), y, z);
    }
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = base + i * cols + j;
        index.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      }
    }
  };
  slab(-20, 0.6, 0);
  slab(0.6, 20, 0.1);
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(index))
      .setFriction(1)
      .setCollisionGroups((GROUP_GROUND << 16) | 0xffff),
    ground,
  );

  const car = new Vehicle(world, { x: 0, y: 0.6, z: 0, heading: 0 }, kartSpec());
  const idle: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, riderLean: 0 };
  for (let i = 0; i < Math.round(4 / TICK); i++) {
    car.step(TICK, idle, world);
    world.step();
  }
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < Math.round(2 / TICK); i++) {
    car.step(TICK, idle, world);
    world.step();
    low = Math.min(low, car.position.y);
    high = Math.max(high, car.position.y);
  }
  assert.ok(
    high - low < 0.001,
    `à l'arrêt au-dessus du trottoir, la caisse oscille de ${((high - low) * 1000).toFixed(1)} mm`,
  );
  assert.equal(car.floorStrikes, 0, 'un trottoir sous le débord ne doit pas toucher le plancher');

  const full: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false, riderLean: 0 };
  let tilt = 1;
  for (let i = 0; i < Math.round(16 / TICK); i++) {
    car.step(TICK, full, world);
    world.step();
    if (car.position.z < -300) break;
    const q = car.rotation;
    if (i > 240) tilt = Math.min(tilt, 1 - 2 * (q.x * q.x + q.z * q.z));
  }
  assert.ok(tilt > 0.99, `le kart se couche contre le trottoir (up.y ${tilt.toFixed(2)})`);
  assert.ok(car.speed * 3.6 > 130, `le kart n'avance plus : ${(car.speed * 3.6).toFixed(0)} km/h`);
  assert.equal(car.floorStrikes, 0, 'longer le trottoir ne doit pas relever la caisse');
});
