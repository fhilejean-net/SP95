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

test('le kart n’a pas de feux stop', () => {
  const def = CARS.find((car) => car.id === 'kart');
  assert.equal(def?.rearLamps?.mode, 'none');
});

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
  // 13 500 tr/min en sixième (0,84) avec 5,0 de couple final et une roue de
  // 0,139 m : environ 168 km/h. Le couple est relevé d'autant (990 Nm au lieu
  // de 900) pour que la poussée à la roue ne baisse pas : les rapports sont plus
  // longs sans que le kart devienne plus lent. Le limiteur écrêtait le régime
  // sans couper le couple en dernier rapport, et le kart montait à 190 km/h —
  // deux fois sa boîte, avec l'appui qui écrasait la caisse sur la piste.
  const world = await makeWorld();
  const car = new Vehicle(world, { x: 0, y: 1.2, z: 0, heading: 0 }, kartSpec());
  drive(world, car, 0.5);
  const top = drive(world, car, 16);
  assert.ok(top > 160, `le kart ne dépasse pas ${top.toFixed(0)} km/h`);
  assert.ok(top < 174, `le kart prend ${top.toFixed(0)} km/h, au-delà de sa boîte`);
  assert.ok(car.position.y > 0, 'le kart est passé sous la route');
});

test('à 100, 130 et 145 km/h le braquage maximal ne dépasse pas le pic du pneu', async () => {
  // À 130 km/h l'ancienne loi de braquage donnait encore 12° de volant : à
  // 1,02 m d'empattement cela demande 8 g, le pneu avant part au-delà de son pic
  // et la voiture laboure — le premier virage de Suzuka glissait. Le braquage
  // suit maintenant la géométrie du virage pour une accélération latérale que
  // les pneus peuvent tenir. Le test balaie les vitesses où le plancher de
  // l'ancienne formule reprenait la main (105-140) : à 145 seul, il passe même
  // avec un plancher de 0,03 rad qui force 1,7° de volant.
  const corner = async (entry: number) => {
    const world = await makeWorld();
    const car = new Vehicle(world, { x: 0, y: 1.2, z: 0, heading: 0 }, kartSpec());
    drive(world, car, 0.5);
    while (car.speed * 3.6 < entry) drive(world, car, 0.1);
    const input: VehicleInput = { throttle: 1, brake: 0, steer: 1, handbrake: false, riderLean: 0 };
    let peakSlip = 0;
    let peakBody = 0;
    let minUp = 1;
    let yaw = 0;
    // Le volant effectif : c'est lui qui distingue la loi géométrique d'un
    // plancher qui maintiendrait 1,7° de braquage à 130 km/h.
    let minLock = Infinity;
    for (let i = 0; i < Math.round(2 / TICK); i++) {
      car.step(TICK, input, world);
      world.step();
      const front = car.telemetryState.wheels.find((wheel) => wheel.name === 'FL');
      peakSlip = Math.max(peakSlip, Math.abs(front?.slipAngle ?? 0));
      peakBody = Math.max(peakBody, Math.abs(car.telemetryState.slipAngle));
      minLock = Math.min(minLock, Math.abs(front?.steer ?? 0));
      const q = car.rotation;
      minUp = Math.min(minUp, 1 - 2 * (q.x * q.x + q.z * q.z));
      yaw = Math.max(yaw, Math.abs(car.body.angvel().y));
    }
    return { peakSlip, peakBody, minUp, yaw, minLock };
  };
  for (const entry of [100, 130, 145]) {
    const result = await corner(entry);
    assert.ok(
      result.peakSlip < 0.12,
      `à ${entry} km/h le pneu avant glisse de ${((result.peakSlip * 180) / Math.PI).toFixed(1)}°, au-delà de son pic`,
    );
    assert.ok(
      result.peakBody < (4 * Math.PI) / 180,
      `à ${entry} km/h la caisse part de ${((result.peakBody * 180) / Math.PI).toFixed(1)}°`,
    );
    // L'ancien plancher de 0,03 rad gardait 1,7° de volant à 130 : ce test-là
    // passait (< 0,17 rad de glissement) et laissait le T1 glisser.
    assert.ok(
      result.minLock < 0.02,
      `le volant reste à ${(result.minLock * 1000).toFixed(0)} mrad à ${entry} km/h : plancher trop haut`,
    );
    assert.ok(result.yaw > 0.3, `à ${entry} km/h le kart ne tourne pas : ${result.yaw.toFixed(2)} rad/s`);
    assert.ok(
      result.minUp > 0.9,
      `à ${entry} km/h le kart se retourne au braquage (up.y ${result.minUp.toFixed(2)})`,
    );
  }
});

type Road = (x: number, z: number) => number;

/** Le vibreur des tests : une marche en travers de la piste à z = KERB_Z. */
const KERB_Z = -300;

/** Ajoute une dalle plate `[x0,x1] × [z0,z1]` à la cote `y`, au mètre. */
function addSlab(
  verts: number[],
  index: number[],
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
): void {
  const cols = Math.max(2, Math.round(Math.abs(x1 - x0)) + 1);
  const rows = Math.max(2, Math.round(Math.abs(z1 - z0)) + 1);
  const base = verts.length / 3;
  for (let i = 0; i < rows; i++) {
    const z = z0 + ((z1 - z0) * i) / (rows - 1);
    for (let j = 0; j < cols; j++) verts.push(x0 + ((x1 - x0) * j) / (cols - 1), y, z);
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = base + i * cols + j;
      index.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
    }
  }
}

/** Un monde sur un sol en trimesh, dans GROUP_GROUND comme celui du jeu : la
 *  boîte du châssis ne collisionne qu'avec les murs, ce sont les rayons de
 *  roue qui portent la voiture. Sans le groupe, le test mesurerait une
 *  voiture posée sur sa boîte, roues pendantes. */
function groundWorld(verts: number[], index: number[]): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = TICK;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(index))
      .setFriction(1)
      .setCollisionGroups((GROUP_GROUND << 16) | 0xffff),
    body,
  );
  return world;
}

/** Vibreur de `height` m en travers de la piste, ou piste plate. */
function kerbWorld(height: number | null): { world: RAPIER.World; road: Road } {
  const verts: number[] = [];
  const index: number[] = [];
  // Deux dalles jointives à l'arête : une grille unique relierait les deux
  // cotes par une rampe d'un mètre, et le kart la monterait sans jamais
  // toucher la marche qu'on veut lui faire avaler.
  addSlab(verts, index, -20, 20, 80, height === null ? -900 : KERB_Z, 0);
  if (height !== null) addSlab(verts, index, -20, 20, KERB_Z, -900, height);
  return {
    world: groundWorld(verts, index),
    road: (_x, z) => (height !== null && z <= KERB_Z ? height : 0),
  };
}

/** Bosse de `width` × `length` m et `height` m au milieu de la piste : trop
 *  étroite pour les roues (1,01 m de voie), assez large pour le pan. C'est le
 *  cas que quatre coins ne voient pas. */
function bumpWorld(
  width: number,
  length: number,
  height: number,
): { world: RAPIER.World; road: Road } {
  const verts: number[] = [];
  const index: number[] = [];
  addSlab(verts, index, -20, 20, 80, -900, 0);
  addSlab(
    verts,
    index,
    -width / 2,
    width / 2,
    KERB_Z + length / 2,
    KERB_Z - length / 2,
    height + 0.001,
  );
  const onBump = (x: number, z: number): boolean =>
    Math.abs(x) <= width / 2 && Math.abs(z - KERB_Z) <= length / 2;
  return { world: groundWorld(verts, index), road: (x, z) => (onBump(x, z) ? height : 0) };
}

/** Pénétration du plancher dessiné : la grille 3×3 que sonde la garde. */
function floorPenetration(car: Vehicle, road: Road): number {
  const floor = car.spec.bodyFloor;
  assert.ok(floor, 'le kart doit déclarer le plancher de sa caisse');
  const midZ = (floor.zMin + floor.zMax) / 2;
  let deepest = 0;
  for (const sx of [-floor.halfX, 0, floor.halfX]) {
    for (const sz of [floor.zMin, midZ, floor.zMax]) {
      const point = add(car.position, rotate(car.rotation, vec3(sx, floor.y, sz)));
      deepest = Math.max(deepest, road(point.x, point.z) - point.y);
    }
  }
  return deepest;
}

/** Roule jusqu'au vibreur — en freinant depuis `brakeFrom` mètres s'il le
 *  faut — et renvoie la traversée la plus profonde et la vitesse au vibreur. */
function crossKerb(
  world: RAPIER.World,
  car: Vehicle,
  road: Road,
  brakeFrom: number | null,
): { deepest: number; speedAtKerb: number } {
  const full: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false, riderLean: 0 };
  const brake: VehicleInput = { throttle: 0, brake: 1, steer: 0, handbrake: false, riderLean: 0 };
  let deepest = 0;
  let speedAtKerb = 0;
  for (let i = 0; i < Math.round(24 / TICK); i++) {
    const diving = brakeFrom !== null && car.position.z < KERB_Z + brakeFrom;
    car.step(TICK, diving ? brake : full, world);
    world.step();
    if (car.position.z < KERB_Z - 8) break;
    deepest = Math.max(deepest, floorPenetration(car, road));
    if (Math.abs(car.position.z - KERB_Z) < 2) speedAtKerb = Math.max(speedAtKerb, car.speed * 3.6);
  }
  return { deepest, speedAtKerb };
}

function spawnKart(world: RAPIER.World): Vehicle {
  return new Vehicle(world, { x: 0, y: 0.6, z: 0, heading: 0 }, kartSpec());
}

test('le plancher du kart ne traverse pas un vibreur de 5 cm à 135 km/h', async () => {
  // Le vibreur est une marche de 5 cm en travers de la piste. La roue monte la
  // marche, la suspension se comprime, mais la caisse est un solide rigide
  // tenu par quatre rayons : son plancher n'a aucun contact avec le sol et
  // passe donc sous la marche pendant que la suspension rattrape. On mesure le
  // point le plus bas du plancher **dessiné** (spec.bodyFloor, relevé sur le
  // maillage du kart) contre le dessus du vibreur, à chaque pas de calcul.
  const { world, road } = kerbWorld(0.05);
  const { deepest, speedAtKerb } = crossKerb(world, spawnKart(world), road, null);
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
  // 10 cm mesure 23 mm de traversée sans la garde : c'est le cas qui prouve
  // que la correction n'est pas seulement un réglage de hauteur.
  const { world, road } = kerbWorld(0.1);
  const { deepest, speedAtKerb } = crossKerb(world, spawnKart(world), road, null);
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
  // plancher — 87 mm sous le bitume au moment de la marche. Les roues sont des
  // rayons ; seul le plancher peut porter.
  const { world, road } = kerbWorld(0.05);
  const { deepest, speedAtKerb } = crossKerb(world, spawnKart(world), road, 15);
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

test('le plancher du kart ne traverse pas une bosse étroite sous son pan', async () => {
  // Une bosse de 30 cm de large, 30 cm de long et 10 cm de haut au milieu de la
  // piste : les roues (x ±0,505) passent de chaque côté, le plancher non.
  // Quatre coins à x ±0,47 ne la voient pas — 31 mm de traversée, zéro touche —
  // une grille 3×3 la sonde au centre.
  const { world, road } = bumpWorld(0.3, 0.3, 0.1);
  const car = spawnKart(world);
  const { deepest, speedAtKerb } = crossKerb(world, car, road, null);
  assert.ok(speedAtKerb > 125, `le kart arrive à ${speedAtKerb.toFixed(0)} km/h, pas 135`);
  assert.ok(
    deepest <= 0.0005,
    `le plancher passe ${(deepest * 1000).toFixed(0)} mm à travers la bosse de 10 cm ` +
      `à ${speedAtKerb.toFixed(0)} km/h`,
  );
  assert.ok(car.floorStrikes > 0, 'la bosse doit toucher le plancher : sinon le test ne prouve rien');
});

test('un trottoir sous le débord de la caisse ne soulève pas le kart', async () => {
  // Le kart fait 1,24 m de large pour 1,01 m de voie : ses pods débordent de
  // 11 cm au-delà des roues. Protéger ce débord faisait monter la caisse — le
  // roulis la posait sur le trottoir, la garde la relevait, et les deux se
  // renvoyaient la balle jusqu'à 0,6 m de haut, kart sur le flanc à 3 km/h.
  // Le plancher protégé est celui du pan, entre les roues (x ±0,47 m).
  const verts: number[] = [];
  const index: number[] = [];
  // Route jusqu'à x = 0,6 m, trottoir à +10 cm au-delà : le pod (0,62) est
  // au-dessus, le pneu (0,589) non.
  addSlab(verts, index, -20, 0.6, 80, -900, 0);
  addSlab(verts, index, 0.6, 20, 80, -900, 0.1);
  const world = groundWorld(verts, index);
  const car = spawnKart(world);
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
    if (i > 240) {
      const q = car.rotation;
      tilt = Math.min(tilt, 1 - 2 * (q.x * q.x + q.z * q.z));
    }
  }
  assert.ok(tilt > 0.99, `le kart se couche contre le trottoir (up.y ${tilt.toFixed(2)})`);
  assert.ok(car.speed * 3.6 > 130, `le kart n'avance plus : ${(car.speed * 3.6).toFixed(0)} km/h`);
  assert.equal(car.floorStrikes, 0, 'longer le trottoir ne doit pas relever la caisse');
});
