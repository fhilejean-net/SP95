import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  wheelAxle,
  wheelLayout,
  type Box3Data,
  type WheelPart,
  type WheelPick,
  type WheelPose,
} from '../src/render/wheels.ts';

/**
 * Cotes du kart, relevées sur `public/models/vehicles/go_kart_opt.glb` : la
 * boîte est en centimètres, la fiche en mètres, et c'est `bodyHalf.z * 2`
 * (1,68 m) divisé par la longueur du modèle qui fait le pont.
 */
const SPEC = {
  bodyHalf: { z: 0.84 },
  rideHeight: 0.15,
  mass: 220,
  springK: 46000,
  wheelRadius: 0.139,
  track: 1.01,
  wheelbase: 1.02,
};
const BODY: Box3Data = { min: [-62.4, -1.21, -82.54], max: [62.4, 49.26, 85.85] };
const SCALE = 1.68 / 168.39;

/** Essieux mesurés sur le GLB, déjà ramenés au repère après le demi-tour. */
const POSE: WheelPose[] = [
  { x: -48, z: -42, radius: 13.9, halfWidth: 8.4 },
  { x: 48, z: -42, radius: 13.9, halfWidth: 8.4 },
  { x: -53, z: 60, radius: 13.9, halfWidth: 8.4 },
  { x: 53, z: 60, radius: 13.9, halfWidth: 8.4 },
];

/**
 * Ce que la mesure par le sol rendait sur le kart : un rayon gonflé par la
 * carrosserie (18,9 au lieu de 13,9) et des moyeux 20 cm trop à l'intérieur.
 * C'est cette mesure qui faisait tourner des bouts de pare-chocs.
 */
const BAD_PICKS: WheelPick[] = [
  { corner: 0, hub: [-27, 18.9, -51], radius: 18.854, halfWidth: 10 },
  { corner: 1, hub: [27, 18.9, -51], radius: 18.854, halfWidth: 10 },
  { corner: 2, hub: [-27, 18.9, 48], radius: 18.854, halfWidth: 10 },
  { corner: 3, hub: [27, 18.9, 48], radius: 18.854, halfWidth: 10 },
];

const near = (actual: number, expected: number, what: string): void => {
  assert.ok(
    Math.abs(actual - expected) < 0.002,
    `${what} : ${actual.toFixed(4)} au lieu de ${expected.toFixed(4)}`,
  );
};

test('la pose de roues explicite l’emporte sur une mesure contradictoire', () => {
  // Le kart déclare ses essieux : la détection qui gonfle le rayon et vise le
  // milieu de la caisse ne doit plus jamais les remplacer.
  const layout = wheelLayout({ spec: SPEC, body: BODY, axleZ: -9, picks: BAD_PICKS, pose: POSE });
  assert.equal(layout.hubs.length, 4);
  near(layout.hubs[0][0], -48 * SCALE, 'moyeu avant gauche en x');
  near(layout.hubs[1][0], 48 * SCALE, 'moyeu avant droit en x');
  near(layout.hubs[2][0], -53 * SCALE, 'moyeu arrière gauche en x');
  near(layout.hubs[0][2], -51 * SCALE, 'moyeu avant en z');
  near(layout.hubs[2][2], 51 * SCALE, 'moyeu arrière en z');
  // Le rayon de découpe suit la pose (13,9), pas la mesure fautive (18,9).
  near(layout.carveRadius, 13.9 * SCALE, 'rayon de découpe');
  near(layout.width, 8.4 * SCALE * 2, 'largeur du pneu');
  near(layout.carveHalf, 8.4 * SCALE * 1.15, 'demi-largeur de découpe');
});

test('le moyeu physique tombe sur le bas du pneu dessiné', () => {
  // La carrosserie est translatée pour que son point le plus bas arrive au
  // niveau du bas du pneu : c'est ce qui la sortait de la route.
  const layout = wheelLayout({ spec: SPEC, body: BODY, axleZ: -9, picks: BAD_PICKS, pose: POSE });
  const bodyBottom = BODY.min[1] * SCALE + layout.offset[1];
  near(bodyBottom, layout.hubs[0][1] - 13.9 * SCALE, 'bas de caisse');
  // Le milieu des essieux de la pose est ramené à l'origine.
  near(layout.offset[2], -9 * SCALE, 'translation en z');
});

test('la pose du kart tombe sur les cotes physiques', () => {
  // Les groupes de roues du rendu sont posés sur les moyeux de la pose ; la
  // physique, elle, pose ses points de contact à ±voie/2 et ±empattement/2. Si
  // les deux divergent, les roues dessinées braquent et appuient à côté.
  const layout = wheelLayout({ spec: SPEC, body: BODY, axleZ: null, picks: null, pose: POSE });
  const halfTrack = (Math.abs(layout.hubs[0][0]) + Math.abs(layout.hubs[2][0])) / 2;
  near(halfTrack, SPEC.track / 2, 'demi-voie');
  near(Math.abs(layout.hubs[0][2]), SPEC.wheelbase / 2, 'demi-empattement');
});

test('l’axe d’une roue inclinée est retrouvé sur ses sommets', () => {
  // Un cylindre couché sur X, puis tourné autour de Z : c'est le carrossage
  // que le modèle de la 911 porte dans sa géométrie. L'axe doit suivre.
  const tilted = (angle: number): WheelPart => {
    const positions: number[] = [];
    const indices: number[] = [];
    const radius = 0.42;
    const width = 0.22;
    const steps = 36;
    for (const side of [-1, 1]) {
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = side * width * 0.5;
        const y = Math.cos(a) * radius;
        const z = Math.sin(a) * radius;
        positions.push(x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle), z);
        indices.push(indices.length);
      }
    }
    return { positions, indices };
  };

  for (const angle of [0, 0.35, -0.5]) {
    const axle = wheelAxle([tilted(angle)], [0, 0, 0]);
    const expected = [Math.cos(angle), Math.sin(angle), 0];
    const dot = Math.abs(axle[0] * expected[0] + axle[1] * expected[1] + axle[2] * expected[2]);
    assert.ok(dot > 0.995, `axe ${axle.join(',')} pour un carrossage de ${angle} rad`);
  }
});

test('sans pose, la mesure donne les moyeux, et la fiche le dernier mot', () => {
  const measured = wheelLayout({ spec: SPEC, body: BODY, axleZ: 48, picks: BAD_PICKS, pose: null });
  near(measured.hubs[0][0], -27 * SCALE, 'moyeu mesuré en x');
  near(measured.carveRadius, 18.854 * SCALE, 'rayon mesuré');

  const stock = wheelLayout({ spec: SPEC, body: BODY, axleZ: null, picks: null, pose: null });
  near(stock.hubs[0][0], -SPEC.track / 2, 'voie de la fiche');
  near(stock.hubs[0][2], -SPEC.wheelbase / 2, 'empattement de la fiche');
  near(stock.carveRadius, SPEC.wheelRadius, 'rayon de la fiche');
});
