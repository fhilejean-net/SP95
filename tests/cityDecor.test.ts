import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROADS, SAMPLED_ROADS, nearestRoad } from '../src/world/layout.ts';
import {
  CAR_COLORS,
  CAR_STYLES,
  SHOP_NAMES,
  isStreetRoad,
  planParkedCars,
  planTraffic,
  roadRoute,
  routePose,
  trafficLaneOffset,
} from '../src/world/cityDecor.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Carrefours de la grille, recalculés ici pour contrôler les emplacements. */
function gridCrossings(): { x: number; z: number }[] {
  const straight = ROADS.filter((road) => road.kind === 'city' && road.points.length === 2 && !road.surface);
  const vertical = straight.filter((r) => Math.abs(r.points[0][0] - r.points[1][0]) < 0.01);
  const horizontal = straight.filter((r) => Math.abs(r.points[0][1] - r.points[1][1]) < 0.01);
  const out: { x: number; z: number }[] = [];
  for (const ns of vertical) {
    for (const ew of horizontal) {
      const x = ns.points[0][0];
      const z = ew.points[0][1];
      const xMin = Math.min(ew.points[0][0], ew.points[1][0]);
      const xMax = Math.max(ew.points[0][0], ew.points[1][0]);
      const zMin = Math.min(ns.points[0][1], ns.points[1][1]);
      const zMax = Math.max(ns.points[0][1], ns.points[1][1]);
      if (x >= xMin && x <= xMax && z >= zMin && z <= zMax) out.push({ x, z });
    }
  }
  return out;
}

test('le décor de rue offre un catalogue varié', () => {
  assert.ok(SHOP_NAMES.length >= 24, 'au moins 24 enseignes de commerces');
  assert.equal(new Set(SHOP_NAMES).size, SHOP_NAMES.length, 'chaque enseigne est unique');
  for (const name of SHOP_NAMES) {
    assert.match(name, /^[A-ZÀ-ÖØ-Þ0-9 ·'-]+$/, `${name} est écrit en capitales`);
  }
  assert.ok(CAR_STYLES.length >= 4, 'au moins quatre silhouettes de voiture');
  assert.equal(new Set(CAR_STYLES.map((style) => style.name)).size, CAR_STYLES.length);
  assert.ok(new Set(CAR_COLORS).size >= 12, 'au moins douze teintes de carrosserie');
  for (const style of CAR_STYLES) {
    assert.ok(style.L > 3.5 && style.L < 5.4, `${style.name} a une longueur plausible`);
    assert.ok(style.W > 1.6 && style.W < 2.1, `${style.name} a une largeur plausible`);
    // Les essieux restent dans l'empattement et les roues touchent le sol.
    assert.ok(style.axleF < 0 && style.axleR > 0);
    assert.ok(Math.abs(style.axleF) + style.wheelR < style.L / 2 + 0.15);
    assert.ok(style.axleR + style.wheelR < style.L / 2 + 0.15);
  }
});

test('les voitures garées restent dans la bande de stationnement, hors carrefours', () => {
  const spawn = { x: -60, z: 62, r: 11 };
  const parked = planParkedCars(SAMPLED_ROADS, mulberry32(11), [spawn]);
  assert.ok(parked.length >= 60 && parked.length <= 170, `${parked.length} voitures garées`);
  const crossings = gridCrossings();
  assert.ok(crossings.length >= 12, 'la grille compte ses carrefours');
  for (const car of parked) {
    const sampled = SAMPLED_ROADS.find((road) => road.def.id === car.roadId);
    assert.ok(sampled, 'la voiture est le long d’une rue');
    const route = roadRoute(sampled);
    // Distance du centre de la voiture au tracé de sa rue : bande de
    // stationnement = demi-largeur moins une demi-voiture et la bordure.
    let lateral = Infinity;
    let poseNear = { tx: 0, tz: 0 };
    for (let i = 0; i < route.road.points.length; i++) {
      const a = route.road.points[i];
      const b = route.road.points[(i + 1) % route.road.points.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz;
      if (len2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((car.x - a.x) * dx + (car.z - a.z) * dz) / len2));
      const d = Math.hypot(car.x - (a.x + dx * t), car.z - (a.z + dz * t));
      if (d < lateral) {
        lateral = d;
        const len = Math.sqrt(len2);
        poseNear = { tx: dx / len, tz: dz / len };
      }
    }
    const halfWidth = sampled.def.width / 2;
    const middle = halfWidth - 0.9 - 0.16;
    assert.ok(
      Math.abs(lateral - middle) < 0.08,
      `latéral ${lateral.toFixed(2)} m pour une voie de ${sampled.def.width} m`,
    );
    assert.ok(lateral + 0.9 < halfWidth, 'la voiture ne déborde pas sur le trottoir');
    assert.ok(lateral - 0.9 >= 1.6, 'la voie de circulation reste large');
    // Le cap suit la rue : garée dans le sens du tracé ou à contresens selon le côté.
    const alignment = Math.abs(Math.sin(car.yaw - Math.atan2(-poseNear.tx, -poseNear.tz)));
    assert.ok(alignment < 0.1, 'la voiture est garée parallèlement à la chaussée');
    assert.ok(Math.hypot(car.x - spawn.x, car.z - spawn.z) > spawn.r, 'départ du joueur dégagé');
    for (const c of crossings) {
      assert.ok(Math.hypot(car.x - c.x, car.z - c.z) > 15, 'aucune voiture dans un carrefour');
    }
    assert.ok(car.length === CAR_STYLES[car.style].L);
  }
  // Déterminisme : même graine, même parc.
  const again = planParkedCars(SAMPLED_ROADS, mulberry32(11), [spawn]);
  assert.deepEqual(again, parked);
});

test('la circulation roule sur les rues, une voie par sens, hors ceinture', () => {
  const routes = SAMPLED_ROADS.map(roadRoute).filter((route) => isStreetRoad(route.road));
  assert.ok(routes.length >= 8, 'la grille et les avenues sont desservies');
  const spawn = { x: -60, z: 62, r: 14 };
  const cars = planTraffic(routes, mulberry32(4), [spawn]);
  assert.ok(cars.length >= 10 && cars.length <= 24, `${cars.length} voitures en circulation`);
  const directions = new Set<number>();
  const crossings = gridCrossings();
  for (const car of cars) {
    const route = routes[car.routeIndex];
    assert.ok(route, 'la voiture a un tracé');
    assert.notEqual(route.road.def.id, 'ring', 'la ceinture de course reste libre');
    assert.ok(isStreetRoad(route.road));
    directions.add(car.dir);
    assert.ok(car.speed >= 8 && car.speed <= 14, 'vitesse urbaine');
    // Simule 6 s : la voiture reste dans sa voie, à droite du sens de marche.
    const travelled = (car.s + car.dir * car.speed * 6 + route.total * 2) % route.total;
    const pose = routePose(route, travelled);
    const tx = pose.tx * car.dir;
    const tz = pose.tz * car.dir;
    const rx = -tz;
    const rz = tx;
    const lane = route.road.def.width * 0.24;
    const x = pose.x + rx * lane;
    const z = pose.z + rz * lane;
    const halfWidth = route.road.def.width / 2;
    assert.ok(Math.abs(Math.hypot(rx, rz) - 1) < 1e-6, 'la normale de voie est unitaire');
    assert.ok(lane < halfWidth - 0.9, 'la voie tient dans la chaussée');
    assert.ok(lane > 1.5, 'elle ne roule pas sur la ligne médiane');
    const nearCrossing = crossings.some((c) => Math.hypot(x - c.x, z - c.z) < 16);
    if (!nearCrossing) {
      const road = nearestRoad(x, z);
      assert.ok(road.dist < halfWidth - 0.8, 'la voiture tient dans sa rue');
    }
  }
  assert.deepEqual([...directions].sort(), [-1, 1], 'les deux sens circulent');
});

/** Deux rectangles orientés (demi-largeur hw, demi-longueur hl) se recoupent-ils ? */
function rectsOverlap(
  ax: number,
  az: number,
  ayaw: number,
  ahw: number,
  ahl: number,
  bx: number,
  bz: number,
  byaw: number,
  bhw: number,
  bhl: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const axes: [number, number][] = [
    [Math.cos(ayaw), -Math.sin(ayaw)],
    [Math.sin(ayaw), Math.cos(ayaw)],
    [Math.cos(byaw), -Math.sin(byaw)],
    [Math.sin(byaw), Math.cos(byaw)],
  ];
  for (const [ux, uz] of axes) {
    const dist = Math.abs(dx * ux + dz * uz);
    const projA =
      ahw * Math.abs(Math.cos(ayaw) * ux - Math.sin(ayaw) * uz) +
      ahl * Math.abs(Math.sin(ayaw) * ux + Math.cos(ayaw) * uz);
    const projB =
      bhw * Math.abs(Math.cos(byaw) * ux - Math.sin(byaw) * uz) +
      bhl * Math.abs(Math.sin(byaw) * ux + Math.cos(byaw) * uz);
    if (dist >= projA + projB) return false;
  }
  return true;
}

test('la circulation ne traverse aucune voiture garée pendant une minute', () => {
  const spawn = { x: -60, z: 62, r: 11 };
  const routes = SAMPLED_ROADS.map(roadRoute);
  assert.ok(trafficLaneOffset(10) + 0.96 < 5 - 0.9 - 0.16 - 0.9, 'la voie laisse la place aux voitures garées');
  for (const [parkSeed, trafficSeed] of [[11, 4], [3, 9], [27, 15]]) {
    const parked = planParkedCars(SAMPLED_ROADS, mulberry32(parkSeed), [spawn]);
    const cars = planTraffic(routes, mulberry32(trafficSeed), [{ x: spawn.x, z: spawn.z, r: 14 }], parked);
    assert.ok(parked.length > 40 && cars.length >= 10, `${cars.length} voitures en circulation`);
    for (const car of cars) {
      const route = routes[car.routeIndex];
      const style = CAR_STYLES[car.style];
      const lane = trafficLaneOffset(route.road.def.width);
      for (let t = 0; t <= 60; t += 0.25) {
        const s = (((car.s + car.dir * car.speed * t) % route.total) + route.total) % route.total;
        const pose = routePose(route, s);
        const tx = pose.tx * car.dir;
        const tz = pose.tz * car.dir;
        const x = pose.x - tz * lane;
        const z = pose.z + tx * lane;
        const yaw = Math.atan2(-tx, -tz);
        for (const p of parked) {
          if (p.roadId !== route.road.def.id) continue;
          if (Math.hypot(p.x - x, p.z - z) > 8) continue;
          const parkedStyle = CAR_STYLES[p.style];
          const hit = rectsOverlap(
            x, z, yaw, style.W / 2, style.L / 2,
            p.x, p.z, p.yaw, parkedStyle.W / 2, p.length / 2,
          );
          assert.equal(hit, false, `collision à t=${t.toFixed(2)} s sur ${route.road.def.id} (graine ${parkSeed}/${trafficSeed})`);
        }
      }
    }
  }
});

test('routePose interpole le long du tracé, y compris sur une boucle fermée', () => {
  const ring = SAMPLED_ROADS.find((road) => road.def.id === 'ring');
  assert.ok(ring, 'la ceinture existe');
  const route = roadRoute(ring);
  assert.equal(route.closed, true);
  const start = routePose(route, 0);
  const end = routePose(route, route.total);
  assert.ok(Math.hypot(start.x - end.x, start.z - end.z) < 0.5, 'la boucle se referme');
  const mid = routePose(route, route.total / 2);
  assert.ok(Number.isFinite(mid.x) && Number.isFinite(mid.z) && Number.isFinite(mid.tx));
  assert.ok(Math.abs(Math.hypot(mid.tx, mid.tz) - 1) < 1e-6, 'tangente unitaire');
});
