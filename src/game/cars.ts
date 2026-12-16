import { STOCK_SPEC, type VehicleSpec } from '../physics/vehicle.ts';

/**
 * Comment lire les feux arrière sur un modèle. Chaque voiture a été scannée :
 * certaines portent une matière d'optique, d'autres peignent le feu dans la
 * texture de carrosserie, et quelques-unes n'en dessinent aucun.
 */
export interface RearLampConfig {
  /** Matière d'optique, pixels rouges de la peinture, plaques de secours, ou aucun feu. */
  mode: 'material' | 'paint' | 'plates' | 'none';
  /** Noms de matières à lire en mode `material` (insensible à la casse). */
  materials?: string[];
  /** Part de la largeur centrale à laisser éteinte (0..1), feux séparés. */
  centerGap?: number;
  /** Bande verticale des optiques, en fraction de la hauteur (0 = bas). */
  band?: [number, number];
  /**
   * Recouvre toute la géométrie des optiques d'un feu rouge à points, sans
   * lire leur texture. Utile quand la matière mélange le rouge, l'orange et le
   * vert (Trueno) et que le masque ne garde que quelques pixels.
   */
  solid?: boolean;
  /** Plaques mesurées à la main, en fractions de la boîte du modèle. */
  plates?: { x: number; y: number; width: number; height: number }[];
}

/**
 * The three cars in the garage. Every one carries its own physics spec: the
 * dimensions come from the model (wheel centres), so the wheels the renderer
 * draws sit exactly on the contact patches the tire model uses.
 */
export interface CarDef {
  id: CarId;
  label: string;
  /** One line under the name in the garage. */
  detail: string;
  /** Model path under public/, resolved against the deploy base. */
  model: string;
  /** Y rotation that brings the model's nose to -Z, the game's forward. */
  yaw: number;
  /** One line of provenance, shown in the picker. */
  origin?: string;
  /** Lecture des feux arrière, mesurée sur ce GLB. */
  rearLamps?: RearLampConfig;
  /**
   * Le modèle a été authoré avec du carrossage ou un braquage statique : on
   * redresse l'axe de chaque roue avant de l'attacher au groupe qui la fait
   * tourner. Sans cela, la 911 roule sur des roues inclinées et elles
   * dandinent au lieu de tourner droit.
   */
  straightenWheels?: boolean;
  /**
   * Moyeux des roues dans le repère du modèle **après** le `yaw` de la voiture,
   * en unités du modèle — celui dans lequel `buildFallbackCar` pose les roues.
   *
   * Renseigné, ce champ **remplace** la détection automatique : le kart livre
   * ses roues dans des objets muets qui traversent toute la voiture, et la
   * mesure par le sol gonfle leur rayon (18,9 pour un pneu de 13,9) parce que
   * la carrosserie passe au-dessus. Le découpage prenait alors les bouts de
   * pare-chocs pour des roues : ils tournaient avec la jante et la caisse
   * descendait de plusieurs centimètres dans la route. Les essieux viennent de
   * `scripts/analyze-car.mjs` sur go_kart_opt.glb ; les voies sont celles de la
   * fiche.
   */
  wheelPose?: { x: number; z: number; radius: number; halfWidth?: number }[];
  /**
   * Décalage vertical du **rendu** de la caisse, en mètres, sans toucher à la
   * physique. Un kart frôle la route : sur un raccord de 5 cm avalé à
   * 135 km/h, le plancher passait 3,4 cm sous la marche pendant 80 ms. Relever
   * la caisse de 2,5 cm ramène ce passage à quelques millimètres sans monter le
   * centre de masse (une caisse haute fait basculer un kart de 1,01 m de voie).
   */
  bodyLift?: number;
  spec: VehicleSpec;
}

export type CarId =
  | 'aventador'
  | 'rx7'
  | 'i20n'
  | 'gt40'
  | '911'
  | 'trueno'
  | 'fk8'
  | 'yaris'
  | 'rs7'
  | 'apollo'
  | 'f1'
  | 'supra'
  | 'rx7veilside'
  | 'r34'
  | 'crz'
  | 'kart';

export const CARS: CarDef[] = [
  {
    id: 'aventador',
    label: 'Aventador LP700-4',
    detail: 'V12 6,5 L · 690 Nm · intégrale',
    model: 'models/vehicles/aventador.glb',
    yaw: Math.PI,
    // Les Y sont peints dans la texture de carrosserie, pas dans une matière
    // d'optique.
    rearLamps: { mode: 'paint' },
    spec: {
      ...STOCK_SPEC,
      name: 'Aventador',
      mass: 1575,
      peakTorque: 690,
      peakTorqueRpm: 5500,
      redlineRpm: 8250,
      upshiftRpm: 7900,
      finalDrive: 3.42,
      dragArea: 0.72,
      downforceArea: 1.45,
      muFront: 1.32,
      muRear: 1.3,
      peakSlipAngle: 0.14,
      springK: 43000,
      springC: 4400,
      arbFront: 24000,
      arbRear: 16000,
      rideHeight: 0.3,
      wheelRadius: 0.35,
      wheelTravel: 0.1,
      brakeTorque: 1800,
      maxSteer: 0.62,
      steerRate: 2.8,
      wheelbase: 2.749,
      track: 1.709,
      bodyHalf: { x: 1, y: 0.45, z: 2.2 },
      // Haldex-style: mostly rear, but the front axle pulls too.
      driveFront: 0.4,
      tractionControl: 0.78,
    },
  },
  {
    id: 'rx7',
    label: 'RX-7 FD3S',
    detail: '13B birotor turbo · 300 Nm · propulsion',
    model: 'models/vehicles/rx7.glb',
    yaw: Math.PI,
    // Les optiques sont dans la texture du corps ; le feu stop central a sa
    // propre matière, mais les feux principaux sont peints.
    rearLamps: { mode: 'paint' },
    spec: {
      ...STOCK_SPEC,
      name: 'RX-7',
      mass: 1310,
      peakTorque: 300,
      peakTorqueRpm: 4800,
      redlineRpm: 8000,
      upshiftRpm: 7600,
      finalDrive: 4.1,
      dragArea: 0.63,
      downforceArea: 0.55,
      muFront: 1.26,
      muRear: 1.2,
      peakSlipAngle: 0.14,
      springK: 32000,
      springC: 3700,
      arbFront: 15000,
      arbRear: 10000,
      rideHeight: 0.33,
      wheelRadius: 0.316,
      wheelTravel: 0.13,
      brakeTorque: 1200,
      maxSteer: 0.72,
      steerRate: 3,
      wheelbase: 2.449,
      // Measured between the tyre centres in the model, not between the
      // node pivots: the RX-7's wheels are authored with an outboard pivot.
      track: 1.495,
      bodyHalf: { x: 0.9, y: 0.42, z: 2.05 },
      driveFront: 0,
      tractionControl: 0.45,
    },
  },
  {
    id: 'i20n',
    label: 'i20 N Rally2',
    detail: '1,6 L turbo · 420 Nm · châssis rallye',
    model: 'models/vehicles/i20n.glb',
    yaw: 0,
    rearLamps: { mode: 'material', materials: ['illum__env_4_spec_trans'] },
    spec: {
      ...STOCK_SPEC,
      name: 'i20 N',
      mass: 1230,
      peakTorque: 420,
      peakTorqueRpm: 3200,
      redlineRpm: 7200,
      upshiftRpm: 6800,
      finalDrive: 4.35,
      dragArea: 0.82,
      downforceArea: 0.55,
      muFront: 1.14,
      muRear: 1.08,
      peakSlipAngle: 0.17,
      springK: 28000,
      springC: 3000,
      arbFront: 9000,
      arbRear: 7000,
      rideHeight: 0.375,
      wheelRadius: 0.33,
      wheelTravel: 0.21,
      brakeTorque: 1350,
      maxSteer: 0.78,
      steerRate: 3.2,
      wheelbase: 2.59,
      track: 1.735,
      bodyHalf: { x: 0.95, y: 0.5, z: 1.95 },
      // A Rally2 car is four-wheel drive: sending all that torque to the back
      // axle was what turned a launch into a burnout.
      driveFront: 0.5,
      tractionControl: 0.9,
    },
  },
  {
    id: 'gt40',
    label: 'Ford GT 2005',
    detail: 'V8 5,4 L · 680 Nm · propulsion',
    origin: 'vecarz.com',
    model: 'models/vehicles/GT40/ford_gt40_2005__www.vecarz.com.glb',
    yaw: Math.PI,
    // Les quatre optiques rondes sont les lentilles rouges ; la matière
    // tail_light couvre aussi le bandeau central, qui ne doit pas s'allumer.
    rearLamps: { mode: 'material', materials: ['detail_glass_red'] },
    spec: {
      ...STOCK_SPEC,
      name: 'Ford GT',
      mass: 1585,
      peakTorque: 680,
      peakTorqueRpm: 4500,
      redlineRpm: 6500,
      upshiftRpm: 6100,
      finalDrive: 3.36,
      dragArea: 0.71,
      downforceArea: 0.7,
      muFront: 1.3,
      muRear: 1.28,
      peakSlipAngle: 0.14,
      springK: 40000,
      springC: 4200,
      arbFront: 20000,
      arbRear: 13000,
      rideHeight: 0.32,
      wheelRadius: 0.34,
      wheelTravel: 0.12,
      brakeTorque: 1600,
      maxSteer: 0.62,
      steerRate: 2.9,
      wheelbase: 2.71,
      track: 1.62,
      bodyHalf: { x: 0.98, y: 0.45, z: 2.2 },
      driveFront: 0,
      tractionControl: 0.55,
    },
  },
  {
    id: '911',
    label: 'Porsche 911 930 Turbo',
    detail: 'Flat-6 3,0 L turbo · 400 Nm · propulsion',
    model: 'models/vehicles/911/free_1975_porsche_911_930_turbo.glb',
    yaw: Math.PI,
    // Le GLB de série a les quatre roues inclinées (carrossage d'usine) : le
    // groupe de roue tourne autour de l'axe X de la voiture, donc on redresse
    // d'abord la géométrie autour de son moyeu.
    straightenWheels: true,
    // Une seule matière couvre les feux et le réflecteur central : on garde
    // les deux tiers extérieurs, là où sont les vrais feux.
    rearLamps: { mode: 'material', materials: ['930_lights'], centerGap: 0.3 },
    spec: {
      ...STOCK_SPEC,
      name: '911 Turbo',
      mass: 1140,
      peakTorque: 400,
      peakTorqueRpm: 4000,
      redlineRpm: 6800,
      upshiftRpm: 6400,
      finalDrive: 3.9,
      dragArea: 0.62,
      downforceArea: 0.3,
      // Pneus arrière plus larges que les avant : c'est la voiture qui a rendu
      // célèbre le survirage de décélération.
      muFront: 1.22,
      muRear: 1.3,
      peakSlipAngle: 0.16,
      springK: 26000,
      springC: 2900,
      arbFront: 10000,
      arbRear: 9000,
      rideHeight: 0.3,
      wheelRadius: 0.32,
      wheelTravel: 0.12,
      brakeTorque: 1100,
      maxSteer: 0.8,
      steerRate: 3.1,
      wheelbase: 2.27,
      track: 1.45,
      bodyHalf: { x: 0.9, y: 0.42, z: 1.95 },
      driveFront: 0,
      // Aucune électronique en 1975 : il n'y a que le pied droit.
      tractionControl: 0.35,
    },
  },
  {
    id: 'trueno',
    label: 'Toyota AE86 Trueno',
    detail: '4A-GE 1,6 L · 190 Nm · propulsion',
    origin: 'Project D',
    model:
      'models/vehicles/trueno/1985_toyota_sprinter_trueno_ae86_project_d.glb',
    yaw: Math.PI,
    // Les optiques nommées « Lights » portent le bandeau rouge, mais les deux
    // grands feux arrière sont dans `orange_glass`. La texture mélange rouge,
    // orange et vert : un voile rouge uni sur les deux matières allume toute
    // la lentille, au lieu de laisser des pixels verts au milieu du stop.
    rearLamps: {
      mode: 'material',
      materials: ['MAT_Lights_093', 'orange_glass'],
      centerGap: 0.18,
      band: [0.4, 0.9],
      solid: true,
    },
    spec: {
      ...STOCK_SPEC,
      name: 'AE86',
      mass: 940,
      peakTorque: 190,
      peakTorqueRpm: 5800,
      redlineRpm: 7800,
      upshiftRpm: 7400,
      finalDrive: 4.3,
      dragArea: 0.68,
      downforceArea: 0.15,
      muFront: 1.2,
      muRear: 1.16,
      peakSlipAngle: 0.15,
      springK: 22000,
      springC: 2400,
      arbFront: 8000,
      arbRear: 6000,
      rideHeight: 0.3,
      wheelRadius: 0.3,
      wheelTravel: 0.15,
      brakeTorque: 900,
      maxSteer: 0.85,
      steerRate: 3.3,
      wheelbase: 2.4,
      track: 1.35,
      bodyHalf: { x: 0.82, y: 0.4, z: 1.95 },
      driveFront: 0,
      tractionControl: 0.15,
    },
  },
  {
    id: 'fk8',
    label: 'Civic Type R FK8',
    detail: '2,0 L VTEC turbo · 400 Nm · traction',
    model: 'models/vehicles/fk8/2018_honda_civic_type_r_varis_fk8_vaho-17.glb',
    yaw: Math.PI,
    // Les prises d'air basses sont des réflecteurs, pas des stops.
    rearLamps: { mode: 'material', materials: ['RED_GLASS', 'LightA'], band: [0.36, 0.94] },
    spec: {
      ...STOCK_SPEC,
      name: 'Type R',
      mass: 1380,
      peakTorque: 400,
      peakTorqueRpm: 2500,
      redlineRpm: 7000,
      upshiftRpm: 6600,
      finalDrive: 3.84,
      dragArea: 0.78,
      downforceArea: 0.5,
      muFront: 1.34,
      muRear: 1.24,
      peakSlipAngle: 0.15,
      springK: 30000,
      springC: 3200,
      arbFront: 12000,
      arbRear: 8000,
      rideHeight: 0.33,
      wheelRadius: 0.33,
      wheelTravel: 0.13,
      brakeTorque: 1350,
      maxSteer: 0.72,
      steerRate: 3,
      wheelbase: 2.7,
      track: 1.6,
      bodyHalf: { x: 0.92, y: 0.46, z: 2.05 },
      // Une traction : tout le couple passe devant, d'où l'antipatinage haut.
      driveFront: 0.9,
      tractionControl: 0.7,
    },
  },
  {
    id: 'yaris',
    label: 'Toyota GR Yaris',
    detail: '1,6 L turbo · 370 Nm · GR-Four',
    model: 'models/vehicles/yaris/2021_toyota_gr_yaris.glb',
    yaw: Math.PI,
    rearLamps: { mode: 'material', materials: ['red_glass3'] },
    spec: {
      ...STOCK_SPEC,
      name: 'GR Yaris',
      mass: 1285,
      peakTorque: 370,
      peakTorqueRpm: 3000,
      redlineRpm: 7200,
      upshiftRpm: 6800,
      finalDrive: 4,
      dragArea: 0.76,
      downforceArea: 0.4,
      muFront: 1.3,
      muRear: 1.28,
      peakSlipAngle: 0.15,
      springK: 30000,
      springC: 3200,
      arbFront: 12000,
      arbRear: 9000,
      rideHeight: 0.35,
      wheelRadius: 0.325,
      wheelTravel: 0.16,
      brakeTorque: 1300,
      maxSteer: 0.78,
      steerRate: 3.2,
      wheelbase: 2.56,
      track: 1.56,
      bodyHalf: { x: 0.9, y: 0.45, z: 1.9 },
      driveFront: 0.55,
      tractionControl: 0.7,
    },
  },
  {
    id: 'rs7',
    label: 'Audi RS7 ABT',
    detail: 'V8 4,0 L biturbo · 900 Nm · quattro',
    origin: 'ABT 2022',
    model: 'models/vehicles/RS7/2022_abt_audi_rs7-r.glb',
    yaw: Math.PI,
    rearLamps: { mode: 'material', materials: ['ared_glass'] },
    spec: {
      ...STOCK_SPEC,
      name: 'RS7 ABT',
      mass: 2065,
      peakTorque: 900,
      peakTorqueRpm: 2500,
      redlineRpm: 6800,
      upshiftRpm: 6400,
      finalDrive: 3.2,
      dragArea: 0.78,
      downforceArea: 0.35,
      muFront: 1.28,
      muRear: 1.26,
      peakSlipAngle: 0.15,
      springK: 44000,
      springC: 4400,
      arbFront: 18000,
      arbRear: 12000,
      rideHeight: 0.34,
      wheelRadius: 0.35,
      wheelTravel: 0.12,
      brakeTorque: 2000,
      maxSteer: 0.66,
      steerRate: 2.8,
      wheelbase: 2.93,
      track: 1.66,
      bodyHalf: { x: 0.98, y: 0.5, z: 2.3 },
      driveFront: 0.45,
      tractionControl: 0.8,
    },
  },
  {
    id: 'apollo',
    label: 'Apollo Intensa Emozione',
    detail: 'V12 6,3 L · 760 Nm · propulsion',
    origin: 'Project Evo 2022',
    model: 'models/vehicles/apollo/2022_apollo_project_evo.glb',
    yaw: Math.PI,
    // Les optiques sont les fines lignes rouges en X de la matière « Adetails ».
    rearLamps: { mode: 'material', materials: ['Adetails'] },
    spec: {
      ...STOCK_SPEC,
      name: 'Apollo IE',
      mass: 1250,
      peakTorque: 760,
      peakTorqueRpm: 6000,
      redlineRpm: 8500,
      upshiftRpm: 8100,
      finalDrive: 3.6,
      dragArea: 0.72,
      downforceArea: 1.6,
      muFront: 1.4,
      muRear: 1.38,
      peakSlipAngle: 0.13,
      springK: 52000,
      springC: 5200,
      arbFront: 26000,
      arbRear: 18000,
      rideHeight: 0.28,
      wheelRadius: 0.34,
      wheelTravel: 0.1,
      brakeTorque: 1750,
      maxSteer: 0.6,
      steerRate: 2.7,
      wheelbase: 2.7,
      track: 1.68,
      bodyHalf: { x: 1, y: 0.42, z: 2.25 },
      driveFront: 0,
      tractionControl: 0.7,
    },
  },
  {
    id: 'f1',
    label: 'McLaren MCL35M',
    detail: 'V6 1,6 L hybride · 1 000 ch · 752 kg',
    origin: 'Formule 1 · 2021',
    // Ré-exporté depuis le GLB fourni sans simplification (102 081 triangles,
    // comme l'original) et avec ses textures 4096 en WebP q92 : 23,4 → 13,5 Mo.
    model: 'models/vehicles/f1_mclaren_mcl35m_opt.glb',
    // Une F1 n'a pas de feu stop : un seul feu de pluie rouge, au centre de
    // la structure arrière. La plaque est mesurée sur la vue de dos.
    rearLamps: {
      mode: 'plates',
      plates: [{ x: 0.5, y: 0.38, width: 0.06, height: 0.05 }],
    },
    // Le nez du modèle pointe vers +Z : sans la demi-tour, la voiture roulait
    // en marche arrière et les roues avant du jeu tombaient sur les arrières
    // du modèle (elles braquaient donc du mauvais côté).
    yaw: Math.PI,
    spec: {
      ...STOCK_SPEC,
      name: 'MCL35M',
      mass: 752,
      // Courbe de couple volontairement ramenée dans la plage que le modèle
      // d'embrayage du jeu sait lancer : à 9 500 tr/min le point de couple
      // restait au-dessus du régime de décollage et la boîte oscillait entre
      // marche arrière et première sans jamais transmettre aux roues.
      peakTorque: 700,
      peakTorqueRpm: 6000,
      redlineRpm: 9500,
      upshiftRpm: 9000,
      finalDrive: 3.5,
      dragArea: 1.08,
      // Un plancher et un aileron arrière de F1 : l'appui n'a rien à voir avec
      // une GT. C'est ce qui rend la voiture collée dans les courbes rapides.
      downforceArea: 4.4,
      muFront: 1.78,
      muRear: 1.86,
      peakSlipAngle: 0.12,
      // Suspension réglée dans la plage que la physique du jeu sait tenir :
      // une monoplace réelle est plus rigide, mais un ressort de 135 kN/m
      // bloquait la caisse sur ses butées et la voiture ne décollait pas.
      springK: 52000,
      springC: 5200,
      arbFront: 26000,
      arbRear: 18000,
      rideHeight: 0.28,
      wheelRadius: 0.36,
      wheelTravel: 0.1,
      brakeTorque: 1900,
      maxSteer: 0.55,
      steerRate: 3.4,
      wheelbase: 3.6,
      track: 1.6,
      bodyHalf: { x: 1.02, y: 0.42, z: 2.84 },
      driveFront: 0,
      tractionControl: 0.55,
    },
  },
  {
    id: 'supra',
    label: 'Toyota Supra MK IV',
    detail: '2JZ-GTE 3,0 L biturbo · 450 Nm · propulsion',
    origin: 'Fast & Furious · 1994',
    // Ré-exporté sans simplification (220 583 triangles) : 15,1 → 11,7 Mo.
    model: 'models/vehicles/supra_opt.glb',
    rearLamps: { mode: 'material', materials: ['red_glass'] },
    // Le pack Sketchfab est authoré nez vers +Z, comme la F1.
    yaw: Math.PI,
    spec: {
      ...STOCK_SPEC,
      name: 'Supra MK IV',
      mass: 1570,
      peakTorque: 450,
      peakTorqueRpm: 3600,
      redlineRpm: 7200,
      upshiftRpm: 6900,
      finalDrive: 3.13,
      dragArea: 0.66,
      downforceArea: 0.5,
      muFront: 1.3,
      muRear: 1.24,
      peakSlipAngle: 0.15,
      springK: 34000,
      springC: 3600,
      arbFront: 15000,
      arbRear: 10000,
      rideHeight: 0.32,
      wheelRadius: 0.33,
      wheelTravel: 0.12,
      brakeTorque: 1450,
      maxSteer: 0.7,
      steerRate: 3,
      wheelbase: 2.55,
      track: 1.52,
      bodyHalf: { x: 0.95, y: 0.44, z: 2.25 },
      driveFront: 0,
      tractionControl: 0.5,
    },
  },
  {
    id: 'rx7veilside',
    label: 'Mazda RX-7 Veilside',
    detail: '13B-REW birotor biturbo · 360 Nm · propulsion',
    origin: 'Tokyo Drift · 1997',
    // Ré-exporté sans simplification (212 953 triangles) : 13,1 → 9,9 Mo.
    model: 'models/vehicles/rx7_veilside_opt.glb',
    yaw: Math.PI,
    // Les rectangles bas du pare-chocs sont des réflecteurs, pas des stops.
    rearLamps: { mode: 'material', materials: ['red_glass'], band: [0.42, 0.94] },
    spec: {
      ...STOCK_SPEC,
      name: 'RX-7 Veilside',
      mass: 1280,
      peakTorque: 360,
      peakTorqueRpm: 4500,
      redlineRpm: 8000,
      upshiftRpm: 7600,
      finalDrive: 4.1,
      dragArea: 0.63,
      downforceArea: 0.75,
      muFront: 1.27,
      muRear: 1.22,
      peakSlipAngle: 0.16,
      springK: 30000,
      springC: 3300,
      arbFront: 15000,
      arbRear: 10000,
      rideHeight: 0.29,
      wheelRadius: 0.32,
      wheelTravel: 0.1,
      brakeTorque: 1300,
      maxSteer: 0.75,
      steerRate: 3.1,
      wheelbase: 2.43,
      track: 1.5,
      bodyHalf: { x: 0.94, y: 0.4, z: 2.2 },
      driveFront: 0,
      tractionControl: 0.35,
    },
  },
  {
    id: 'r34',
    label: 'Nissan Skyline GT-R R34',
    detail: 'RB26DETT 2,6 L biturbo · 460 Nm · ATTESA',
    origin: '2 Fast 2 Furious · 1999',
    // Ré-exporté sans simplification (266 060 triangles) : 15,9 → 12,0 Mo.
    model: 'models/vehicles/skyline_r34_opt.glb',
    yaw: Math.PI,
    // Les quatre feux ronds : le rouge est le stop, l'ambre le clignotant.
    // Le petit rectangle rouge du pare-chocs est un réflecteur, pas un stop.
    rearLamps: { mode: 'material', materials: ['red_glass'], band: [0.42, 0.94] },
    spec: {
      ...STOCK_SPEC,
      name: 'Skyline R34',
      mass: 1560,
      peakTorque: 460,
      peakTorqueRpm: 4200,
      redlineRpm: 7600,
      upshiftRpm: 7200,
      finalDrive: 3.55,
      dragArea: 0.7,
      downforceArea: 0.6,
      muFront: 1.32,
      muRear: 1.26,
      peakSlipAngle: 0.15,
      springK: 38000,
      springC: 4000,
      arbFront: 18000,
      arbRear: 12000,
      rideHeight: 0.32,
      wheelRadius: 0.33,
      wheelTravel: 0.12,
      brakeTorque: 1550,
      maxSteer: 0.68,
      steerRate: 2.9,
      wheelbase: 2.665,
      track: 1.54,
      bodyHalf: { x: 0.96, y: 0.44, z: 2.3 },
      // L'ATTESA envoie une part du couple devant : la voiture motrice sans
      // être une traction, ce qui la rend très stable en sortie de virage.
      driveFront: 0.25,
      tractionControl: 0.7,
    },
  },
  {
    id: 'crz',
    label: 'Honda CR-Z',
    detail: '1,5 L hybride · 174 Nm · traction',
    origin: '2012',
    // Ré-exporté sans simplification (10 839 triangles) : 1,2 → 0,66 Mo.
    model: 'models/vehicles/crz_opt.glb',
    // Ce modèle est authoré nez vers +Z comme la F1 et la Supra : sans la
    // demi-tour il roulait en marche arrière et ses vraies roues avant
    // tombaient dans les emplacements arrière — ce sont donc les arrière qui
    // braquaient. Le commentaire d'origine affirmait le contraire.
    yaw: Math.PI,
    // Les feux sont peints dans les matières de carrosserie. La matière
    // « punch_eff » porte les bandeaux bas du pare-chocs, des réflecteurs :
    // on ne lit que les deux matières des optiques.
    rearLamps: { mode: 'material', materials: ['AeroMaterial00', 'body_n'], band: [0.42, 0.94] },
    spec: {
      ...STOCK_SPEC,
      name: 'CR-Z',
      mass: 1160,
      peakTorque: 174,
      peakTorqueRpm: 1500,
      redlineRpm: 6600,
      upshiftRpm: 6300,
      finalDrive: 4.4,
      dragArea: 0.68,
      downforceArea: 0.15,
      muFront: 1.2,
      muRear: 1.1,
      peakSlipAngle: 0.16,
      springK: 24000,
      springC: 2600,
      arbFront: 9000,
      arbRear: 6000,
      rideHeight: 0.33,
      wheelRadius: 0.31,
      wheelTravel: 0.14,
      brakeTorque: 1000,
      maxSteer: 0.78,
      steerRate: 3.2,
      wheelbase: 2.58,
      track: 1.5,
      bodyHalf: { x: 0.87, y: 0.42, z: 2.04 },
      driveFront: 0.95,
      tractionControl: 0.55,
    },
  },
  // La Hoonicorn de Ken Block n'est pas au registre : son GLB est riggé
  // (peau liée à un squelette). La géométrie est en pose de repos, donc les
  // quatre roues se confondent avec la carrosserie et le modèle mis à
  // l'échelle devient une boîte. Elle reviendra avec un export non riggé.
  {
    id: 'kart',
    label: 'Kart « Piss Missile »',
    detail: 'Monocylindre débridé · 220 kg · le troll du paddock',
    origin: 'Kart de location, moteur changé',
    // Ré-exporté sans simplification (22 060 triangles) : 9,5 → 2,5 Mo.
    model: 'models/vehicles/go_kart_opt.glb',
    // Le kart n'a pas de feux stop : aucun feu, ni matière, ni plaque de secours.
    rearLamps: { mode: 'none' },
    // Le kart est authoré nez vers +Z : sur la vue de côté, le volant, le
    // siège et le numéro regardent +Z, et l'essieu large est derrière. Le jeu,
    // lui, avance vers -Z — sans ce demi-tour, il roule en marche arrière et la
    // caméra de poursuite voit son pare-chocs avant. `yaw` est cuit dans la
    // géométrie avant `buildFallbackCar` : les cotes ci-dessous sont donc déjà
    // dans le repère tourné.
    yaw: Math.PI,
    // Essieux mesurés sur le GLB (avant à z = +42, arrière à z = -60 dans le
    // repère du fichier) et voies de la fiche (0,96 m devant, 1,06 m derrière),
    // pneus de 13,9 cm de rayon. Après le demi-tour, l'avant passe à z = -42 et
    // l'arrière à z = +60. La détection par k-moyennes s'était trompée de 18 cm
    // en long et de 10 cm en large, et la mesure par le sol prenait des bouts
    // de pare-chocs pour des pneus : cette pose est la seule source fiable.
    wheelPose: [
      { x: -48.0, z: -42.0, radius: 13.9, halfWidth: 8.4 },
      { x: 48.0, z: -42.0, radius: 13.9, halfWidth: 8.4 },
      { x: -53.0, z: 60.0, radius: 13.9, halfWidth: 8.4 },
      { x: 53.0, z: 60.0, radius: 13.9, halfWidth: 8.4 },
    ],
    bodyLift: 0.025,
    spec: {
      ...STOCK_SPEC,
      name: 'Piss Missile',
      // Le troll du paddock, mais conduisible : moins lourd qu'une moto et un
      // couple de gros cube. Ce qui le rendait incontrôlable n'était pas le
      // couple mais 1,15 rad de braquage, 3,2 m² d'appui qui l'écrasaient sur
      // la piste et une boîte dont il sortait de 70 km/h : il garde son moteur,
      // pas ses défauts.
      mass: 220,
      // 990 Nm : le monocylindre débridé du paddock. Au-delà, le pneu arrière
      // sature bien avant le moteur — mesuré, 900 et 1 500 Nm donnent le même
      // 0 à 100 km/h. C'est l'inertie du volant, pas le couple, qui bridait le
      // kart (voir `reflectedCap` dans vehicle.ts). Le couple est relevé d'autant
      // que la démultiplication finale est allongée (990/900 = 5,5/5,0) : la
      // poussée à la roue ne change pas, le kart ne perd rien en accélération.
      peakTorque: 990,
      peakTorqueRpm: 8000,
      redlineRpm: 13500,
      upshiftRpm: 12800,
      // Démultiplication de pointe : 13 500 tr/min en sixième, roue de 13,9 cm.
      // À 6,2 le kart plafonnait à 136 km/h, mais il y arrivait en tirant
      // 234 Nm seulement (le couple s'effondre à 13 500 tr/min) : il n'avait
      // plus rien à donner sur la ligne droite de Suzuka. À 5,0 la boîte tire
      // environ 168 km/h en sixième, avec le même couple à la roue qu'à 5,5 :
      // les rapports sont simplement plus longs, sans rendre le kart plus lent.
      // La boîte reste la seule limite — 190 km/h était un bug de limiteur, pas
      // une vitesse.
      finalDrive: 5.0,
      dragArea: 0.95,
      // Un kart n'a pas d'aileron : 3,2 m² d'appui valaient 5,4 kN à 190 km/h,
      // deux fois et demie le poids, la suspension restait sur ses butées et le
      // moindre raccord passait sous le plancher. Il en garde la moitié, soit
      // 1,37 kN à 136 km/h : 1 cm de compression sur les 10 cm de course, assez
      // pour plaquer le train arrière au départ sans toucher la butée.
      downforceArea: 1.6,
      muFront: 2.05,
      muRear: 2.1,
      peakSlipAngle: 0.17,
      // Le kart sautait sur chaque aspérité avec 62 kN/m et 6 cm de course :
      // assez raide pour que la moindre bosse le décolle, et assez court pour
      // qu'il retombe en butée. Plus souple et plus amorti, il absorbe la route
      // au lieu de la prendre dans les roues ; les barres anti-roulis de 30 et
      // 22 kNm/rad verrouillaient la caisse sur un essieu à 1 m de voie.
      springK: 36000,
      springC: 2600,
      arbFront: 16000,
      arbRear: 10000,
      // `rideHeight` est la longueur libre de la suspension, pas la garde au
      // sol : elle doit valoir le rayon de roue, sinon le pneu est enterré au
      // repos et la butée pousse en permanence. À 0,15 le plancher du modèle
      // flottait à 12 mm de l'asphalte : le premier raccord de 3 cm passait
      // dessous. 0,19 lui donne 46 mm de garde, sans changer la tenue.
      rideHeight: 0.19,
      // Cotes du GLB, converties à l'identique (il est en centimètres) :
      // 168,4 × 124,8 × 50,5, pneus de rayon 13,9. Les essieux, mesurés sur
      // les paquets de sommets du bas (Object_6/Object_7), sont à z = -60 et
      // +42, avec des voies de 1,06 et 0,96 m. La fiche précédente gardait
      // 0,73 m d'empattement et 1,06 m de voie unique, d'où des roues physiques
      // posées entre les roues dessinées.
      wheelRadius: 0.139,
      wheelTravel: 0.1,
      brakeTorque: 2600,
      // 1,15 rad de braquage sur 1 m d'empattement, c'était un tête-à-queue à
      // chaque coup de volant à vitesse : 0,62 rad (35°) braque encore court
      // et laisse rattraper une glisse.
      maxSteer: 0.62,
      steerRate: 3.6,
      // Essieux mesurés sur le GLB : avant z = -0,60, arrière z = +0,42, soit
      // 1,02 m d'empattement. L'ancienne cote (0,73 m) venait d'une détection
      // qui confondait les roues avec le pare-chocs : les roues physiques
      // tombaient entre les roues dessinées et le kart piquait du nez.
      wheelbase: 1.02,
      // Voie moyenne (avant 1,06, arrière 0,96) : le rendu garde les deux
      // voies mesurées, la physique n'en a qu'une.
      track: 1.01,
      // Boîte de collision basse : avec 0,25 m de demi-hauteur, le plancher du
      // cuboid tombait à 7 cm de la route et labourait la moindre bosse — le
      // kart rebondissait et tombait à 1 km/h sur un washboard de 3 cm que la
      // Supra passait à 163. Le plancher est maintenant à 18 cm, au-dessus des
      // aspérités ; la masse et l'inertie sont posées à part, donc la tenue de
      // route ne change pas.
      bodyHalf: { x: 0.62, y: 0.14, z: 0.84 },
      // Plancher de la caisse **dessinée** : 153 mm sous le centre de masse. Il
      // est aussi large que le plancher (x ±0,47 m, entre les roues) et aussi
      // long que la carrosserie basse (z −0,945..+0,725, l'avant vers −Z). La
      // boîte de collision ci-dessus ne touche que les murs : sans ce plan, rien
      // ne retient le plancher au-dessus d'une marche.
      //
      // Le rendu remesure ce plancher sur le maillage à chaque chargement et
      // remplace cette cote (`Vehicle.setBodyFloor`) ; elle ne sert qu'avant le
      // chargement du modèle et aux bancs d'essai, qui n'ont pas de maillage.
      bodyFloor: { y: -0.153, halfX: 0.47, zMin: -0.945, zMax: 0.725 },
      // Le pilote est assis au ras du sol sur un kart : le centre de masse est
      // 5 cm plus bas que la cote commune. Sans elle, le seuil de basculement
      // valait 2,07 g pour des pneus qui en produisent 2,05 : le kart se mettait
      // sur le flanc dès qu'il trouvait de l'adhérence.
      comY: -0.17,
      driveFront: 0,
      tractionControl: 0.85,
    },
  },
  // Le Mazda 787B n'est pas au registre : son GLB est un seul maillage
  // « bodywithnowheels », treize primitives fusionnées sur toute la voiture,
  // sans le moindre moyeu à extraire. Sans roues, il n'y a ni échelle à
  // mesurer ni points de contact à poser : la voiture resterait plantée sur
  // des jantes fantômes. Il reviendra le jour où le modèle aura ses roues.
];

export const DEFAULT_CAR: CarId = 'aventador';

/**
 * Vignette studio du carrousel, rendue depuis le GLB par
 * `scripts/car-thumbs.mjs` : le showroom n'a ainsi aucune géométrie à charger.
 */
export function carThumb(id: CarId): string {
  return `${import.meta.env.BASE_URL}cars/${id}.webp`;
}

const STORAGE_KEY = 'sp95.car';

export function findCar(id: string | null): CarDef {
  return CARS.find((car) => car.id === id) ?? CARS.find((car) => car.id === DEFAULT_CAR) ?? CARS[0];
}

export function loadCarId(): CarId {
  try {
    return findCar(localStorage.getItem(STORAGE_KEY)).id;
  } catch {
    return DEFAULT_CAR;
  }
}

export function saveCarId(id: CarId): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private mode: the choice just does not persist.
  }
}
