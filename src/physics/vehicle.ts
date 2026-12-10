import RAPIER from '@dimforge/rapier3d-compat';
import {
  add,
  clamp,
  cross,
  dot,
  forwardOf,
  length,
  rotate,
  rotateAxis,
  sub,
  upOf,
  vec3,
  type Quat,
  type Vec3,
} from './math.ts';
import { Drivetrain, SPORT_DRIVETRAIN } from './drivetrain.ts';
import {
  KAPPA_PEAK,
  lateralGrip,
  slipAngleFromVelocity,
  slipRatioFromWheelSpeed,
  tireForces,
} from './tire.ts';

export interface VehicleInput {
  /** Forward pedal, 0..1 (analog on a gamepad). */
  throttle: number;
  /** Back / brake pedal, 0..1. Above a standstill it engages reverse. */
  brake: number;
  /** -1 full left, +1 full right. */
  steer: number;
  handbrake: boolean;
  /** Poids du pilote vers l'arrière, 0..1 : wheelie de la moto, ignoré en auto. */
  riderLean?: number;
}

export const NEUTRAL_INPUT: VehicleInput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  riderLean: 0,
};

/** Normale minimale pour qu'un rayon soit un appui au sol, pas une face de mur. */
const GROUND_NORMAL_MIN = 0.55;
/**
 * Vitesse maximale du débattement, en m/s. Une arête du trimesh qui manque le
 * rayon de quelques centimètres détendait la suspension d'un coup et la caisse
 * décollait : le débattement est maintenant borné par image.
 */
const SUSPENSION_RATE = 5.5;

/**
 * What the wheels are rolling on. The physics only needs multipliers, so the
 * world can describe asphalt, gravel, grass or rock without the tire model
 * knowing anything about the map.
 */
export interface SurfaceGrip {
  kind: string;
  /** Multiplier on the tire friction coefficient. */
  grip: number;
  /** Multiplier on the peak slip angle: loose ground slides earlier, but over a
   *  wider window, so it is forgiving instead of snappy. */
  peak: number;
  /** Multiplier on rolling resistance. */
  rolling: number;
  /** 0..1, how much the ground rumbles (audio, camera). */
  roughness: number;
}

const ASPHALT: SurfaceGrip = { kind: 'asphalte', grip: 1, peak: 1, rolling: 1, roughness: 0 };

/**
 * Glissement visé par l'ABS : le pic du pneu, là où il freine le plus fort sans
 * se bloquer. Un peu en dessous, parce que la pente y est douce et que le pas de
 * calcul ne doit pas emmener la roue de l'autre côté.
 */
const ABS_SLIP_TARGET = KAPPA_PEAK * 0.9;

interface Wheel {
  name: 'FL' | 'FR' | 'RL' | 'RR';
  mount: Vec3;
  front: boolean;
  radius: number;
  steer: number;
  omega: number;
  spinAngle: number;
  contact: boolean;
  contactPoint: Vec3;
  contactNormal: Vec3;
  suspensionLength: number;
  compression: number;
  load: number;
  forceLong: number;
  forceLat: number;
  slipAngle: number;
  slipRatio: number;
}

export interface WheelTelemetry {
  name: Wheel['name'];
  contact: boolean;
  steer: number;
  spinAngle: number;
  omega: number;
  suspensionLength: number;
  load: number;
  forceLong: number;
  forceLat: number;
  slipAngle: number;
  slipRatio: number;
  worldPosition: Vec3;
  /** Ground normal under the contact patch: the bike follows it visually. */
  contactNormal?: Vec3;
  contactPoint?: Vec3;
}

export interface VehicleTelemetry {
  speed: number;
  speedKmh: number;
  rpm: number;
  gear: number;
  shifting: boolean;
  /** Rev limiter is cutting fuel this tick. */
  limiter: boolean;
  /** Ground under the car. */
  surface: SurfaceGrip;
  throttle: number;
  brake: number;
  handbrake: boolean;
  slipAngle: number;
  driftAngleDeg: number;
  lateralAccel: number;
  airborne: boolean;
  wheels: WheelTelemetry[];
  /** Filled in by the bike; a car leaves these undefined. */
  lean?: number;
  pitch?: number;
  wheelie?: boolean;
  bavette?: boolean;
  looped?: boolean;
}

export interface VehicleState {
  position: Vec3;
  rotation: Quat;
  velocity: Vec3;
}

/**
 * Everything the setup (engine, exhaust, weight, suspension, tires, steering)
 * changes about the car. The physics reads only this object, so a part swap is a
 * rebuild of the vehicle with another spec rather than a pile of multipliers
 * scattered through the step function.
 */
export interface VehicleSpec {
  name: string;
  /** Kerb weight, kg. */
  mass: number;
  peakTorque: number;
  peakTorqueRpm: number;
  redlineRpm: number;
  upshiftRpm: number;
  finalDrive: number;
  /** Cd x A, m². */
  dragArea: number;
  /** Cl x A, m² (downforce). */
  downforceArea: number;
  muFront: number;
  muRear: number;
  /** Slip angle (rad) at which the tires peak: wide for drift tires. */
  peakSlipAngle: number;
  /**
   * Grip multiplier on anything that is not asphalt. A gravel tire is worse on
   * tarmac and much better in the dirt; without this, fitting the "tout-terrain"
   * set simply lowered the friction everywhere and made the rally car useless.
   */
  looseGrip: number;
  springK: number;
  springC: number;
  arbFront: number;
  arbRear: number;
  /** Static distance between the wheel mount and the hub, m. */
  rideHeight: number;
  wheelRadius: number;
  wheelTravel: number;
  /** Service brake torque at full pedal, Nm. */
  brakeTorque: number;
  /** Physical steering lock, radians. */
  maxSteer: number;
  /** Rack speed at walking pace, rad/s. */
  steerRate: number;
  /** Distance between the axles, m. */
  wheelbase: number;
  /** Distance between the left and right wheel centres, m. */
  track: number;
  /** Collider half extents: across, up, along. */
  bodyHalf: { x: number; y: number; z: number };
  /**
   * Cote du centre de masse dans le repère de la caisse, en mètres (négative :
   * sous l'origine). C'est elle qui décide du seuil de basculement : à 1,01 m de
   * voie, un centre de masse à 0,244 m du sol bascule à 2,07 g, exactement ce
   * que les pneus du kart peuvent produire — la moindre bosse le mettait sur le
   * flanc. Baisser le centre de masse ne change ni la garde au sol ni le rendu :
   * seuls le roulis et le transfert de charge bougent. -0,12 par défaut, comme
   * toutes les voitures du jeu.
   */
  comY?: number;
  /**
   * Plancher de la caisse **dessinée**, dans le repère du véhicule : cote du
   * point le plus bas sous le centre de masse (négative) et empreinte en X/Z.
   *
   * Les roues sont des rayons : rien ne garantit que le plancher reste
   * au-dessus de la route. Mesuré sur le kart, freiné à 135 km/h, il passait
   * 41 mm sous le bitume. Déclaré, ce plan est tenu hors du sol à chaque pas
   * (voir `guardBodyFloor`) : c'est la seule façon de promettre que la caisse
   * ne traverse jamais un vibreur. Seules les voitures dont le plancher a été
   * mesuré le déclarent ; sans lui, rien ne change.
   */
  bodyFloor?: { y: number; halfX: number; zMin: number; zMax: number };
  /** Share of the drive torque sent to the front axle, 0..1. */
  driveFront: number;
  /**
   * Traction control, 0..1. It caps the axle torque at the grip the driven
   * tires actually have, which is what stops first gear from sitting on the
   * limiter with the wheels in the air. 0 leaves the throttle entirely to the
   * driver, 1 never lets the tires spin past their peak.
   */
  tractionControl: number;
}

export const STOCK_SPEC: VehicleSpec = {
  name: 'Série',
  mass: 1350,
  peakTorque: 420,
  peakTorqueRpm: 3900,
  redlineRpm: 7300,
  upshiftRpm: 6800,
  finalDrive: 3.55,
  dragArea: 0.71,
  downforceArea: 0.935,
  muFront: 1.24,
  muRear: 1.2,
  peakSlipAngle: 0.135,
  looseGrip: 1,
  springK: 34000,
  springC: 3800,
  arbFront: 14000,
  arbRear: 9000,
  rideHeight: 0.363,
  wheelRadius: 0.34,
  wheelTravel: 0.14,
  brakeTorque: 1250,
  maxSteer: 0.72,
  steerRate: 3.0,
  wheelbase: 2.62,
  track: 1.712,
  bodyHalf: { x: 0.88, y: 0.42, z: 2.05 },
  driveFront: 0,
  tractionControl: 0.5,
};

/**
 * The chassis box is a shell for walls, buildings and other cars, not a floor
 * pan. It used to collide with the terrain, and that was the "invisible wall":
 * at speed the nose dips into the ground on a crest, and a box resolving that
 * penetration against a trimesh kills every bit of speed in a single tick. The
 * wheels carry the car -- they are raycasts, not bodies -- so the body only has
 * to collide with the ground once the car is on its side or its roof.
 *
 * Collision groups: bit 0 is the ground, bit 1 everything else. Membership is
 * the high half, the filter the low half.
 */
export const GROUP_GROUND = 0x0001;
export const GROUP_WORLD = 0x0002;
/** Morceaux de ragdoll : membres propres, mais solides pour la caisse. */
export const GROUP_RAGDOLL = 0x0004;
const CHASSIS_UPRIGHT = (GROUP_WORLD << 16) | (GROUP_WORLD | GROUP_RAGDOLL);
const CHASSIS_ROLLED = (GROUP_WORLD << 16) | (GROUP_WORLD | GROUP_GROUND | GROUP_RAGDOLL);
/** Above ~53° of roll the body is what lands, not the tires. */
const ROLLED_UP_DOT = 0.6;
/**
 * Lifting the shell also buys clearance over kerbs, and makes the collision box
 * match the body a driver sees rather than the floor pan.
 */
const CHASSIS_LIFT = 0.12;
/**
 * Profondeur sous la surface au-delà de laquelle la caisse est reposée sur la
 * piste. Les roues sont des rayons : quand la voiture atterrit sur deux roues,
 * aucun rayon ne porte et le châssis, qui ne collisionne qu'avec les murs,
 * traverse l'asphalte. On la remet sur la surface au lieu de la laisser tomber
 * dans le décor du dessous. 0,6 m : un saut normal n'est jamais *sous* la piste.
 */
const RESCUE_DEPTH = 0.6;

/**
 * Marge de stabilité en roulis.
 *
 * Une voiture bascule quand son accélération latérale dépasse
 * (voie / 2) ÷ (hauteur du centre de masse). À la fiche de série ce seuil valait
 * 1,4 g : les pneus route en produisent 1,3, donc la marge était d'un dixième
 * de g — et une monte piste (1,86 g avec l'appui) passait carrément au-dessus.
 * Mesuré au banc : la F1 en slick + appui se mettait sur le toit au braquage à
 * 160 km/h, et la Supra n'était qu'à quelques pour cent du seuil.
 *
 * On abaisse donc le centre de masse de chaque voiture jusqu'à ce que le seuil
 * de basculement vaille 1,3 fois l'adhérence de ses propres pneus. C'est la
 * même correction que celle du kart (voir `comY` dans `cars.ts`), appliquée à
 * toutes les fiches au lieu d'une seule. Une voiture ne peut alors plus se
 * retourner sur un virage, quel que soit son réglage.
 */
const ROLLOVER_SAFETY = 1.3;

/**
 * Amortissement des suspensions, en facteur de la spécification. Les
 * spécifications ont été réglées sur un asphalte lisse : sur la piste, le relief
 * court restant renvoie des coups secs et les ressorts rebondissaient comme un
 * trampoline. On plombe vers l'amortissement critique (ζ ≈ 0,8) au lieu de
 * retoucher dix spécimens.
 */
const SUSPENSION_DAMPING = 1.5;

const MIN_LENGTH = 0.06;
/**
 * Hauteur au-dessus du moyeu d'où part le rayon de roue. Un rayon né **sous** la
 * surface ne trouve plus rien : la roue se croit en l'air, la suspension se
 * détend et la caisse s'enfonce au lieu d'être repoussée. C'est ce qui faisait
 * traverser la piste à haute vitesse. 0,45 m couvrent un moyeu enterré de
 * 45 cm, très au-delà de ce qu'un atterrissage produit ; la marge est retirée
 * de la portée mesurée, donc les contacts normaux ne bougent pas d'un poil.
 */
const RAY_LIFT = 0.45;
/**
 * Sonde du plancher de caisse, en mètres au-dessus de lui. Le rayon part de là
 * et descend : né **sous** la route, il ne verrait que le dessous du trimesh.
 */
const FLOOR_PROBE = 0.5;
/** Peau gardée sous le plancher : le pas suivant ne doit pas repasser dessous. */
const FLOOR_SKIN = 0.002;
/**
 * Pénétration maximale corrigée en un pas. Bien au-delà d'un vibreur (5 cm),
 * et sous le seuil de dépannage (0,6 m) : au-delà, c'est la caisse qui est
 * passée sous le décor et c'est `RESCUE_DEPTH` qui doit la reprendre.
 */
const FLOOR_MAX_SINK = 0.25;
/** First-stage bump stop: firm, but it lets the body settle instead of jamming. */
const BUMP_K = 90000;
/** Second stage, only reached in a real impact. */
const BUMP_K_HARD = 260_000;
/**
 * Reflected engine inertia, multiplied by the squared total gear ratio. It is
 * carried by the rear axle: a flywheel that keeps the back end from snapping
 * round the instant it loses grip, and the torque the tires have to fight when
 * they spin up.
 */
const ENGINE_INERTIA = 0.22;
/**
 * Patinage arrière autorisé en glisse. Un pneu qui patine aligne sa force sur
 * sa roue : c'est ce qui propulse la voiture en travers. Tant qu'il roule, il
 * frotte latéralement et vide la vitesse. La pente est par radian de dérive,
 * au-delà de 0,1 rad, et le plafond vaut 160 % de glissement (une glisse se
 * tient au gaz, pas au ralenti).
 */
const SLIDE_SPIN_GAIN = 4.5;
const SLIDE_SPIN_MAX = 1.6;

export class Vehicle {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly spec: VehicleSpec;
  readonly drivetrain: Drivetrain;

  /** Spring free length: static compression is folded in so ride height holds. */
  readonly restLength: number;
  readonly maxLength: number;
  readonly bumpStop: number;
  /**
   * Cote du centre de masse dans le repère du châssis, après stabilisation en
   * roulis : c'est elle qui fixe le seuil de basculement (voie/2 ÷ hauteur).
   */
  readonly comY: number;
  /** Hauteur du centre de masse au-dessus du sol au repos, en mètres. */
  readonly comHeight: number;

  private readonly wheelInertia: number;
  private readonly maxSpringForce: number;
  /**
   * Plancher réellement dessiné. Il vient de la fiche, et le rendu le remplace
   * par ce qu'il a mesuré sur le maillage dès que la voiture est construite :
   * la fiche n'est qu'un repli (bancs de test, modèle qui n'a rien mesuré).
   */
  private floorPlate: VehicleSpec['bodyFloor'];

  private wheels: Wheel[];
  private steerAngle = 0;
  private telemetry: VehicleTelemetry;
  private readonly surfaceAt: (x: number, z: number) => SurfaceGrip;
  /** Cote analytique du sol : elle existe même là où le trimesh a un trou. */
  private readonly floorAt: ((x: number, z: number, reference?: number) => number | null) | null;
  /** Ground under the car, for telemetry and audio. */
  surface: SurfaceGrip = ASPHALT;
  private flippedTimer = 0;
  private rolled = false;
  private prevSpeed = 0;
  /** Signed longitudinal acceleration estimate, m/s². */
  accelLong = 0;
  accelLat = 0;
  /** What the traction control let through this tick, Nm. */
  driveTorque = 0;
  /**
   * Master switch for the assist. Off leaves the throttle entirely to the
   * driver, which is the only way to hold a drift: a per-wheel cap keeps
   * pulling the rear back under the car the moment it spins up.
   */
  tcsEnabled = true;
  /**
   * Autorité de l'antipatinage, 0..1. Elle suit le frein à main en douceur :
   * l'assist se coupait d'un cran au lâcher, et le couple revenait d'un bloc
   * au moment précis où les roues raccrochaient.
   */
  private tcAuthority = 1;

  /**
   * Freins ABS. Actif, la pédale est dosée pour que la roue reste près de son
   * pic de glissement au lieu de se bloquer ; coupé, la pédale est entièrement
   * au joueur : les roues se bloquent, la voiture glisse et rallonge ses
   * distances de freinage. Comme l'antipatinage, il se coupe (`B`, pause).
   */
  absEnabled = true;

  /**
   * Nombre de pas où le plancher de caisse a dû être relevé du sol. Sur une
   * piste saine il doit rester nul en conduite normale : c'est le compteur qui
   * distingue un vibreur avalé d'une garde au sol mal réglée.
   */
  floorStrikes = 0;

  constructor(
    world: RAPIER.World,
    opts: {
      x: number;
      y: number;
      z: number;
      heading: number;
      color?: number;
      /** Ground lookup, in world X/Z. Defaults to dry asphalt everywhere. */
      surfaceAt?: (x: number, z: number) => SurfaceGrip;
      /** Hauteur du sol, en X/Z : filet quand le rayon de roue ne touche rien. */
      floorAt?: (x: number, z: number, reference?: number) => number | null;
    },
    spec: VehicleSpec = STOCK_SPEC,
  ) {
    this.spec = spec;
    this.floorPlate = spec.bodyFloor;
    this.surfaceAt = opts.surfaceAt ?? (() => ASPHALT);
    this.floorAt = opts.floorAt ?? null;
    this.drivetrain = new Drivetrain({
      ...SPORT_DRIVETRAIN,
      peakTorque: spec.peakTorque,
      peakTorqueRpm: spec.peakTorqueRpm,
      redlineRpm: spec.redlineRpm,
      upshiftRpm: spec.upshiftRpm,
      finalDrive: spec.finalDrive,
      wheelRadius: spec.wheelRadius,
    });
    this.restLength = spec.rideHeight + (spec.mass * 9.81) / (4 * spec.springK);
    this.maxLength = this.restLength + spec.wheelTravel;
    // La butée doit rester **sous** la longueur libre : sur une caisse légère et
    // basse (le kart, 0,149 m de course), `restLength - 0,22` tombait à -0,07 et
    // la butée poussait en permanence — le kart rebondissait sur du vide. La
    // moitié de la course garde le débattement utile sur les voitures basses
    // et ne change rien au-dessus de 0,44 m.
    this.bumpStop = Math.max(this.restLength - 0.22, this.restLength * 0.5);
    this.wheelInertia = 1.6 * Math.pow(spec.wheelRadius / 0.34, 2);
    // Le plancher de 30 kN valait quatorze fois le poids du kart : une butée
    // touchée le lançait en l'air. Le plancher suit maintenant la masse.
    this.maxSpringForce = Math.max(8000, spec.mass * 33);

    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(opts.x, opts.y, opts.z)
        .setRotation({
          x: 0,
          y: Math.sin(opts.heading / 2),
          z: 0,
          w: Math.cos(opts.heading / 2),
        })
        // Le collider du circuit est un trimesh : ses barrières sont minces, et
        // à 150 km/h une barrière peut passer entièrement entre deux pas de
        // calcul. Le CCD balaie le déplacement du châssis sur le pas.
        .setCcdEnabled(true)
        // Aerodynamic drag is modelled explicitly; Rapier's linear damping
        // would add thousands of newtons at speed and cap the top end.
        .setLinearDamping(0.0)
        .setAngularDamping(0.18)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );

    // Le plancher de la boîte doit rester au-dessus de la route : le trimesh de
    // piste collisionne avec le châssis, et un cuboid qui dépasse du sol y reste
    // enfoncé — la voiture rebondit, glisse toute seule et finit par passer
    // dessous. Une fiche trop haute pour sa garde au sol est donc relevée du
    // minimum nécessaire au lieu d'être crue sur parole.
    const restHeight = spec.wheelRadius + spec.rideHeight - 0.12;
    const colliderY = Math.max(0.02 + CHASSIS_LIFT, spec.bodyHalf.y - restHeight + 0.05);
    // Hauteur du centre de masse qui garde la caisse sous son seuil de
    // basculement : l'origine du corps est à `restHeight` du sol au repos, le
    // centre de masse à `colliderY + comY` dans son repère.
    const grip = Math.max(spec.muFront, spec.muRear);
    const stableCom =
      (spec.track / 2) / (ROLLOVER_SAFETY * Math.max(grip, 0.2)) - restHeight - colliderY;
    const comY = Math.min(spec.comY ?? -0.12, stableCom);
    this.comY = comY;
    this.comHeight = restHeight + colliderY + comY;

    this.collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(spec.bodyHalf.x, spec.bodyHalf.y, spec.bodyHalf.z)
        .setTranslation(0, colliderY, 0)
        .setCollisionGroups(CHASSIS_UPRIGHT)
        .setMassProperties(
          spec.mass,
          { x: 0, y: comY, z: 0 },
          {
            x: 2280 * (spec.mass / 1350),
            y: 2420 * (spec.mass / 1350),
            z: 560 * (spec.mass / 1350),
          },
          { x: 0, y: 0, z: 0, w: 1 },
        )
        .setFriction(0.05)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0),
      this.body,
    );

    const halfTrack = spec.track / 2;
    const halfBase = spec.wheelbase / 2;
    const mount: { name: Wheel['name']; x: number; z: number; front: boolean }[] = [
      { name: 'FL', x: -halfTrack, z: -halfBase, front: true },
      { name: 'FR', x: halfTrack, z: -halfBase, front: true },
      { name: 'RL', x: -halfTrack, z: halfBase, front: false },
      { name: 'RR', x: halfTrack, z: halfBase, front: false },
    ];

    this.wheels = mount.map((m) => ({
      name: m.name,
      mount: vec3(m.x, 0.12, m.z),
      front: m.front,
      radius: spec.wheelRadius,
      steer: 0,
      omega: 0,
      spinAngle: 0,
      contact: false,
      contactPoint: vec3(0, opts.y - 0.5, 0),
      contactNormal: vec3(0, 1, 0),
      suspensionLength: this.restLength,
      compression: 0,
      load: 0,
      forceLong: 0,
      forceLat: 0,
      slipAngle: 0,
      slipRatio: 0,
    }));

    this.telemetry = this.buildTelemetry(vec3(), 0);
  }

  get position(): Vec3 {
    const t = this.body.translation();
    return vec3(t.x, t.y, t.z);
  }

  get rotation(): Quat {
    const r = this.body.rotation();
    return { x: r.x, y: r.y, z: r.z, w: r.w };
  }

  get speed(): number {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.y, v.z);
  }

  get state(): VehicleState {
    const v = this.body.linvel();
    return {
      position: this.position,
      rotation: this.rotation,
      velocity: vec3(v.x, v.y, v.z),
    };
  }

  get telemetryState(): VehicleTelemetry {
    return this.telemetry;
  }

  get isFlipped(): boolean {
    return this.flippedTimer > 1.4;
  }

  /**
   * Réarme l'antipatinage après la pose au frein à main de `setCarPose` :
   * soixante pas avec `handbrake: true` laissaient son autorité autour de 5 %,
   * et le premier coup de gaz partait presque sans assist — les roues arrière
   * patinaient.
   */
  resetAssists(): void {
    this.tcAuthority = 1;
  }

  respawn(x: number, y: number, z: number, heading: number): void {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation(
      { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) },
      true,
    );
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.drivetrain.reset();
    for (const w of this.wheels) {
      w.omega = 0;
      w.suspensionLength = this.restLength;
    }
    this.steerAngle = 0;
    this.flippedTimer = 0;
  }

  /**
   * Plancher mesuré sur la caisse dessinée, remis par le rendu. Il remplace
   * celui de la fiche : c'est la géométrie affichée qui doit rester hors du
   * sol, et elle seule sait où elle est.
   */
  setBodyFloor(floor: VehicleSpec['bodyFloor']): void {
    if (floor) this.floorPlate = floor;
  }

  /** Restores a recorded velocity, e.g. when a rewind is released. */
  setVelocity(x: number, y: number, z: number): void {
    this.body.setLinvel({ x, y, z }, true);
  }

  /** Called once per fixed physics tick. */
  step(dt: number, input: VehicleInput, world: RAPIER.World): void {

    // Filet anti-passage sous la piste (voir RESCUE_DEPTH). Il tourne avant les
    // rayons : une caisse déjà sous la surface n'a plus aucun contact à trouver.
    if (this.floorAt) {
      const under = this.body.translation();
      const floor = this.floorAt(under.x, under.z, under.y);
      if (floor !== null && under.y < floor - RESCUE_DEPTH) {
        const rest = this.spec.rideHeight + this.spec.wheelRadius - 0.12 + 0.04;
        // On la repose **debout**, pas seulement plus haut : la translation
        // seule gardait le tonneau, et la voiture ressortait sur le toit au
        // milieu de la piste. Un saut normal ne descend jamais sous la
        // surface, donc ce cas est toujours une chute à travers le décor et
        // rendre l'assiette ne peut pas interrompre un saut. Le cap est
        // conservé ; l'inclinaison et la rotation, non.
        const q = this.rotation;
        const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
        // Une ligne avec la position : sans elle, un joueur qui repasse sous
        // la piste ne laisse aucune trace et le cas reste introuvable.
        console.warn(
          `Dépannage : voiture à ${(floor - under.y).toFixed(2)} m sous la piste ` +
            `(${under.x.toFixed(1)}, ${under.z.toFixed(1)}) — remise debout sur la cote ` +
            `${floor.toFixed(2)}`,
        );
        this.body.setTranslation({ x: under.x, y: floor + rest, z: under.z }, true);
        this.body.setRotation(
          { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
          true,
        );
        this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        this.flippedTimer = 0;
        const v = this.body.linvel();
        this.body.setLinvel({ x: v.x, y: Math.max(0, v.y), z: v.z }, true);
      }
    }
    const q = this.rotation;
    const pos = this.position;
    const up = upOf(q);
    const forward = forwardOf(q);
    const right = cross(forward, up);
    const linvel = this.body.linvel();
    const angvel = this.body.angvel();
    const velocity = vec3(linvel.x, linvel.y, linvel.z);
    const angular = vec3(angvel.x, angvel.y, angvel.z);
    const vLong = dot(velocity, forward);
    const vLat = dot(velocity, right);
    const speed = length(velocity);

    // --- Steering -----------------------------------------------------------
    // The lock is physical: a driver can grab a fistful of opposite lock at any
    // speed, and that is exactly how a slide is caught. Only normal, into-the-
    // corner input is trimmed with speed, so the car is not twitchy on a straight.
    const absSpeed = Math.abs(vLong);
    const bodySlip = Math.atan2(vLat, Math.max(absSpeed, 1.2));
    const countering = Math.abs(bodySlip) > 0.05 && input.steer * bodySlip > 0.05;
    // Le braquage suit ce que les pneus peuvent encaisser, pas une décroissance
    // au hasard. À 130 km/h l'ancienne formule donnait encore 12° de volant :
    // à 1,02 m d'empattement cela demande 8 g, le pneu avant part au-delà de son
    // pic et la voiture laboure au lieu de tourner — c'est le premier virage de
    // Suzuka qui glissait. La géométrie donne l'angle exact pour une accélération
    // latérale cible : δ = atan(empattement × aLat / v²). L'appui compte (il
    // augmente la charge des pneus), avec 20 % de marge sous leur pic. Le
    // contre-braquage garde toute la course, c'est ce qui rattrape une glisse.
    const downforceEstimate =
      0.5 * 1.225 * this.spec.downforceArea * absSpeed * absSpeed;
    const gripLat =
      (((this.spec.muFront + this.spec.muRear) / 2) *
        (this.spec.mass * 9.81 + downforceEstimate)) /
      this.spec.mass;
    const geometricLock = Math.atan(
      (this.spec.wheelbase * gripLat * 0.8) / Math.max(absSpeed * absSpeed, 1e-3),
    );
    // Le frein à main sort du régime « grip » : le pilote demande l'angle pour
    // placer la voiture, pas la trajectoire la plus rapide. Le verrou
    // géométrique rendait le drift impossible à déclencher (15° au lieu de
    // 40°). On garde une course d'angle franche mais pas toute la crémaillère :
    // à 95 km/h, 35° de volant font partir la voiture en tête-à-queue avant
    // même que le pilote puisse rattraper.
    const lock = countering
      ? this.spec.maxSteer
      : input.handbrake
        ? // Même loi qu'avant le verrou géométrique : une course franche à
          // basse vitesse (0,31 rad à 95 km/h, de quoi placer la voiture), mais
          // qui se resserre avec la vitesse. Un 0,3 rad fixe donnait 88° de
          // glisse à 200 km/h, un comportement que personne n'a demandé.
          Math.min(
            this.spec.maxSteer,
            Math.max(0.16, this.spec.maxSteer / (1 + absSpeed * 0.052)),
          )
        : // Plancher à 0,006 rad : il ne reprend la main qu'au-delà de ~230 km/h.
          // À 0,03 il bridait dès 105 km/h et forçait 1,7° de volant à 130 : le
          // pneu avant arrivait à 98 % de son pic, exactement la glisse que la
          // loi géométrique devait supprimer.
          Math.min(this.spec.maxSteer, Math.max(0.006, geometricLock));
    const target = clamp(input.steer, -1, 1) * lock;
    // A rack takes time to travel, and it is slower the faster you go. Counter-
    // steering is the exception: hands fly across the wheel to catch a slide.
    const steerRate = countering
      ? this.spec.steerRate * 2.6
      : this.spec.steerRate / (1 + absSpeed * 0.05);
    const rate = Math.abs(target) > Math.abs(this.steerAngle) ? steerRate : 8.5;
    this.steerAngle += clamp(target - this.steerAngle, -rate * dt, rate * dt);

    // --- Drivetrain ---------------------------------------------------------
    const driveFront = clamp(this.spec.driveFront, 0, 1);
    // The gearbox reads the driven wheels, weighted by the torque split: an
    // all-wheel-drive car sees all four, a rear-drive car only the back axle.
    let drivenOmega = 0;
    let drivenWeight = 0;
    for (const w of this.wheels) {
      const share = w.front ? driveFront : 1 - driveFront;
      drivenOmega += w.omega * share;
      drivenWeight += share;
    }
    drivenOmega /= Math.max(drivenWeight, 1e-3);
    const groundSpeed = Math.hypot(vLong, vLat);
    const drive = this.drivetrain.update(
      dt,
      drivenOmega,
      input.throttle,
      input.brake,
      vLong,
      groundSpeed,
    );

    // --- Traction control ---------------------------------------------------
    // One wheel at a time, not one axle at a time. With an open differential
    // the unloaded inside wheel is always the first to light up, and a single
    // spinning tire takes the whole axle's lateral grip with it: that is why an
    // all-wheel-drive car used to plow through a corner while the front inside
    // tire was at twice its slip peak. Capping each wheel against its own
    // contact patch leaves the other three driving and steering.
    const tc = this.tcsEnabled ? clamp(this.spec.tractionControl, 0, 1) : 0;
    // Only the handbrake turns the assist off. It used to cut out once the car
    // was sliding more than 20°, and that was exactly backwards on gravel: the
    // first hint of angle let all four wheels light up, the front tires lost
    // the lateral grip that was holding the line, and the slide fed itself.
    const tcWanted = input.handbrake ? 0 : 1;
    this.tcAuthority += (tcWanted - this.tcAuthority) * Math.min(1, dt * 6);
    const tcActive = tc > 0 && this.tcAuthority > 0.02;
    // Allowed wheelspin grows as the assist is turned down. It does *not* grow
    // with the slide angle: letting the wheels spin harder once the car is
    // already sideways takes lateral grip off the rear and feeds the spin.
    // Cible longitudinale de l'assist, en unité de glissement. Elle reste au
    // niveau du pic du pneu : au-delà, un pneu ne transmet pas plus de force,
    // il chauffe. L'ancienne formule valait 0,22 à mi-assist, soit le double du
    // pic : l'antipatinage laissait donc les roues brûler en permanence, et le
    // burn arrivait au premier coup de gaz.
    const targetSlip = KAPPA_PEAK * (0.85 + (1 - tc) * 0.9);
    // En glisse, l'essieu arrière doit patiner pour tenir l'angle. Un pneu
    // arrière qui *roule* au lieu de pousser frotte latéralement : il ne
    // propulse plus et il vide la vitesse. Mesuré sur le banc (scripts/probe-drift.ts) :
    // une glisse tenue au gaz plein tombait de 93 à 24 km/h en deux secondes,
    // roues arrière à 0,03 de glissement. On ouvre donc leur cible à mesure que
    // la caisse est en travers, et seulement à l'arrière : l'avant garde son
    // cap, sinon la voiture ne tourne plus du tout. Plafond à +0,26, soit le
    // double du pic, pour que la glisse reste tenable et pas un tonneau.
    const slideAngle = Math.abs(bodySlip);
    const targetSlipRear =
      targetSlip + clamp((slideAngle - 0.1) * SLIDE_SPIN_GAIN, 0, SLIDE_SPIN_MAX);
    this.driveTorque = 0;
    // In reverse the brake pedal is the reverse throttle, so the throttle pedal
    // is what slows the car down on its way back to first gear.
    const serviceBrake = this.drivetrain.gear === -1 ? input.throttle : input.brake;
    const totalRatio = Math.abs(this.drivetrain.ratio) * this.drivetrain.config.finalDrive;
    // The front axle is coupled by a clutch pack, not a spool: it carries its
    // own wheel inertia and a fraction of the engine's, so it spins up quickly
    // instead of dragging against the car through a 15:1 first gear.
    // Only a locked clutch drags the flywheel around with the wheels. Through
    // first gear the reflected inertia is worth about a tonne of extra mass, so
    // charging it to the wheels during a launch was what made every car feel
    // gutless below 40 km/h.
    // Un premier rapport très court reflète le volant comme une masse énorme à
    // la roue : le kart (26:1, roue de 0,139 m) traînait 7,8 tonnes et
    // plafonnait à 17 km/h. On borne ce que le volant ajoute **par roue
    // motrice** à 0,35 m·r² : il pèse alors au plus la moitié de ce que la
    // caisse oppose à cette roue. À l'ancien 0,7 il pesait deux fois plus que
    // la voiture, et le kart accélérait au rythme de son volant virtuel — le
    // couple moteur n'y changeait rien. Toutes les autres voitures (rapport
    // total ≤ 15) restent sous ce plafond et ne changent pas.
    const reflectedRaw = ENGINE_INERTIA * totalRatio * totalRatio * (1 - drive.clutchSlip);
    // Le plafond se mesure **par roue motrice**, pas pour l'essieu : à 0,7 m·r²
    // chaque roue du kart traînait 1,49 kg·m² de volant, deux fois l'inertie que
    // la caisse oppose déjà à cette roue (m·r²/2 = 0,74). Le moteur passait tout
    // son couple à accélérer ce volant virtuel : le pneu restait à 2 % de
    // glissement, donc à la moitié de sa force, et le kart poussait comme un
    // 150 cm³ quel que soit le couple affiché. À 0,35 le volant ajoute au plus
    // l'équivalent de la caisse, et le pneu atteint son pic.
    const reflectedCap = this.spec.mass * this.spec.wheelRadius * this.spec.wheelRadius * 0.35;
    const reflected = drive.shifting ? 0 : Math.min(reflectedRaw, reflectedCap);
    // The flywheel is shared by both wheels of an axle: charging the whole
    // reflected inertia to each wheel doubled the rotating mass the car had to
    // drag, which is why first gear still felt flat after the launch fix.
    const frontInertia = this.wheelInertia + reflected * driveFront * 0.5;
    const rearInertia = this.wheelInertia + reflected * (1 - driveFront) * 0.5;

    // --- Wheels -------------------------------------------------------------
    const impulses: { impulse: Vec3; point: Vec3 }[] = [];
    let airborneCount = 0;
    let totalLoad = 0;

    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = this.wheels[i];
      const mountWorld = add(pos, rotate(q, wheel.mount));
      // Le rayon part au-dessus du moyeu (voir RAY_LIFT) : né sous la surface,
      // il ne trouverait plus rien et la caisse s'enfoncerait.
      const rayOrigin = {
        x: mountWorld.x + up.x * RAY_LIFT,
        y: mountWorld.y + up.y * RAY_LIFT,
        z: mountWorld.z + up.z * RAY_LIFT,
      };
      const ray = new RAPIER.Ray(rayOrigin, { x: -up.x, y: -up.y, z: -up.z });
      const maxRay = this.maxLength + wheel.radius;
      const hit = world.castRayAndGetNormal(
        ray,
        maxRay + RAY_LIFT,
        true,
        undefined,
        undefined,
        this.collider,
        this.body,
      );

      wheel.steer = wheel.front ? -this.steerAngle : 0;

      // Ce que le rayon a trouvé, ou ce que la cote analytique du sol promet.
      // Un rayon qui accroche une face de mur (normale couchée) ne dit rien de
      // la hauteur du sol : le prendre pour un appui faisait sauter la caisse.
      // `reach` se mesure depuis le moyeu, pas depuis l'origine du rayon :
      // une surface plus haute que le moyeu donne 0 (roue enterrée), jamais une
      // portée négative qui ferait croire à un appui derrière la roue.
      let reach =
        hit && hit.normal.y >= GROUND_NORMAL_MIN
          ? Math.max(0, hit.timeOfImpact - RAY_LIFT)
          : -1;
      let contactNormal = hit ? vec3(hit.normal.x, hit.normal.y, hit.normal.z) : null;
      // Une voiture sur le toit ne doit pas s'appuyer sur ses roues : sans cette
      // garde, le filet analytique renvoyait un contact et la caisse rebondissait
      // indéfiniment.
      const inverted = up.y <= 0.5;
      if (reach < 0) {
        // Filet de sécurité : la trame de collision a des trous et le châssis ne
        // collisionne qu'avec les murs. La cote analytique n'accepte un appui que
        // si le sol est *sous* la roue : en bord d'herbe la surface du modèle
        // remontait au-dessus du pneu, la roue était recalée vers le haut et la
        // voiture s'envolait.
        // La cote est demandée *sous le moyeu* : sous le pont, la roue doit lire
        // le tablier bas et non celui qui passe sept mètres au-dessus.
        // La référence est le *bas* du pneu, pas le moyeu : le filet ne doit
        // jamais soulever la roue au-dessus de son point de contact. Avec le
        // moyeu, une case du modèle plus haute que l'asphalte (vibreur, talus)
        // passait pour un sol et la voiture montait sur un appui invisible.
        const floor = this.floorAt
          ? this.floorAt(mountWorld.x, mountWorld.z, mountWorld.y - wheel.radius)
          : null;
        if (floor !== null) {
          const drop = mountWorld.y - floor;
          if (drop >= 0 && drop <= maxRay) {
            reach = drop;
            contactNormal = { x: 0, y: 1, z: 0 };
          }
        }
      }

      if (reach < 0 || !contactNormal) {
        wheel.contact = false;
        wheel.load = 0;
        wheel.compression = 0;
        wheel.slipAngle = 0;
        wheel.slipRatio = 0;
        wheel.suspensionLength += (this.maxLength - wheel.suspensionLength) * Math.min(1, dt * 8);
        wheel.contactPoint = sub(mountWorld, { x: up.x * wheel.suspensionLength, y: up.y * wheel.suspensionLength, z: up.z * wheel.suspensionLength });
        wheel.spinAngle = (wheel.spinAngle + wheel.omega * dt) % (Math.PI * 2);
        airborneCount++;
        continue;
      }

      wheel.contact = true;
      // Point d'appui sous le moyeu, commun au rayon et au filet analytique.
      const contactPoint = {
        x: mountWorld.x - up.x * reach,
        y: mountWorld.y - up.y * reach,
        z: mountWorld.z - up.z * reach,
      };
      const normal = contactNormal;
      wheel.contactPoint = contactPoint;
      wheel.contactNormal = normal;

      const wanted = clamp(reach - wheel.radius, MIN_LENGTH, this.maxLength);
      const travel = SUSPENSION_RATE * dt;
      const suspensionLength = clamp(
        wanted,
        wheel.suspensionLength - travel,
        wheel.suspensionLength + travel,
      );
      wheel.suspensionLength = suspensionLength;
      const compression = this.restLength - suspensionLength;
      wheel.compression = compression;

      const arm = sub(mountWorld, pos);
      const pointVel = add(velocity, cross(angular, arm));
      const vAlongUp = dot(pointVel, up);

      let springForce =
        this.spec.springK * compression + this.spec.springC * SUSPENSION_DAMPING * -vAlongUp;
      if (compression > this.bumpStop) {
        const over = compression - this.bumpStop;
        springForce += BUMP_K * over + BUMP_K_HARD * over * over;
      }
      springForce = clamp(springForce, 0, this.maxSpringForce);
      // Sur le toit, les ressorts poussent moins fort : la caisse se pose au lieu
      // de rebondir comme un ballon.
      if (inverted) springForce = Math.min(springForce, this.spec.mass * 3.2);

      // Wheel frame, steered around the body's up axis.
      const wheelForward = rotateAxis(forward, up, wheel.steer);
      const wheelRight = cross(wheelForward, up);
      const contactArm = sub(contactPoint, pos);
      const contactVel = add(velocity, cross(angular, contactArm));
      const cvLong = dot(contactVel, wheelForward);
      const cvLat = dot(contactVel, wheelRight);

      const alpha = slipAngleFromVelocity(cvLong, cvLat);
      const ground = this.surfaceAt(contactPoint.x, contactPoint.z);
      const loose = ground.kind !== 'asphalte';
      const mu =
        (wheel.front ? this.spec.muFront : this.spec.muRear) *
        ground.grip *
        (loose ? this.spec.looseGrip : 1);
      const peakAngle = this.spec.peakSlipAngle * ground.peak;
      wheel.slipAngle = alpha;
      wheel.load = springForce;
      totalLoad += springForce;

      // How much of the engine's torque this corner can actually put down. The
      // cap is the force the tire makes at the target slip, so it moves with
      // the load transfer instead of assuming a static quarter of the weight.
      const share = wheel.front ? driveFront : 1 - driveFront;
      let wheelDrive = 0;
      if (share > 0.01) {
        wheelDrive = drive.axleTorque * share * 0.5;
        if (tcActive) {
          const target = wheel.front ? targetSlip : targetSlipRear;
          // Le plafond est calculé *avec* l'angle de dérive du pneu. En
          // l'ignorant (alpha: 0), on autorisait le couple d'un pneu qui pousse
          // droit alors qu'en virage il partage déjà son adhérence avec le
          // latéral : la roue partait en surrégime (glissement mesuré 8,09, soit
          // neuf fois la vitesse de la route), perdait tout grip latéral et
          // emmenait la voiture au tête-à-queue.
          const atTarget = tireForces({
            kappa: target,
            alpha,
            fz: springForce,
            mu,
            peakAngle,
          });          const cap = Math.abs(atTarget.fx) * wheel.radius * 1.05;
          let capped = clamp(wheelDrive, -cap, cap);

          // Proportional trim above the target: spinning harder gets less
          // torque, but never none, so the wheel keeps pulling instead of
          // gripping, spinning and gripping again every few ticks. La pente
          // était si raide (×6, plancher à 25 %) qu'un dixième de glissement en
          // trop retirait les trois quarts du couple d'un coup : c'est ce saut
          // qui envoyait la voiture de travers quand les roues raccrochaient.
          const over = Math.abs(wheel.slipRatio) - target;
          if (over > 0) capped *= clamp(1 - over * 3.5, 0.1, 1);

          // Fondu entre le couple plafonné et le couple brut. À 1 l'assist
          // tient le pneu à sa cible, à 0 il ne reste que la pédale du joueur.
          wheelDrive = capped * this.tcAuthority + wheelDrive * (1 - this.tcAuthority);
        }
        this.driveTorque += wheelDrive;
      }

      let forces;
      if (share <= 0.01) {
        // L'axe non motrice freine par un glissement visé: this avoids the stiff
        // wheel-spin limit cycle at speed. Braking is a slip target so the
        // combined-slip ellipse still takes lateral grip away under braking.
        wheel.omega = cvLong / wheel.radius;
        // L'axe non motrice ne passe pas par integrateWheelSpin : sans cette
        // ligne, sa roue tournait dans le vide — les roues avant d'une
        // propulsion restaient figées à l'écran pendant que l'axe arrière
        // roulait. L'angle est visuel, mais il compte.
        wheel.spinAngle = (wheel.spinAngle + wheel.omega * dt) % (Math.PI * 2);
        // The slip target has to follow the direction of travel: a fixed negative
        // value pushed the car backwards while it was reversing, which is what
        // made the car impossible to stop and never let it roll forward again.
        //
        // Avec l'ABS la roue reste au pic du pneu, là où il freine le plus fort.
        // Coupé, le glissement visé se lâche jusqu'au blocage (glissement 1) : le
        // pneu glisse au lieu de mordre et la distance de freinage s'allonge,
        // c'est tout le comportement recherché quand on le coupe.
        const brakeSlip = this.absEnabled ? KAPPA_PEAK : 1;
        const kappa =
          Math.abs(cvLong) < 0.3
            ? 0
            : -serviceBrake * brakeSlip * Math.sign(cvLong);
        wheel.slipRatio = kappa;
        forces = tireForces({ kappa, alpha, fz: springForce, mu, peakAngle });
      } else {
        const kappa = slipRatioFromWheelSpeed(wheel.omega, wheel.radius, cvLong);
        wheel.slipRatio = kappa;
        forces = tireForces({ kappa, alpha, fz: springForce, mu, peakAngle });
        // ABS : le pneu ne transmet pas plus que sa force au pic, et un couple de
        // frein au-delà ne fait que bloquer la roue sans freiner plus fort. On
        // plafonne donc le couple *total* qui retient la roue — frein de service
        // et frein moteur — à ce que le pneu peut passer, tick par tick ; le
        // plafond suit la charge et l'adhérence. Le frein moteur compte : sinon la
        // boîte qui rétrograde bloque la roue que l'ABS vient de relâcher, ce que
        // le contrôle de couple moteur d'une vraie voiture rattrape. Coupé, on
        // freine à fond : les roues se bloquent et la voiture glisse.
        let brakeFactor = 1;
        if (this.absEnabled && serviceBrake > 0.05 && Math.abs(cvLong) > 1.5 && !input.handbrake) {
          // 1. Le pneu ne passe pas plus que sa force au pic : on borne le couple
          //    total (frein de service + frein moteur) à cette valeur.
          const peakTorque = mu * springForce * wheel.radius;
          const engineDrag = Math.min(Math.max(0, -wheelDrive), peakTorque);
          if (wheelDrive < 0) wheelDrive = -engineDrag;
          let room = Math.max(0, peakTorque - engineDrag);
          // 2. Ce frein-ci est un frottement sec : il retire son couple à chaque
          //    sous-pas sans savoir où est la route, donc un couple constant finit
          //    toujours par arrêter la roue. On lui donne aussi ce plafond-là :
          //    jamais plus de couple qu'il n'en faut pour amener la roue au
          //    glissement visé dans le tick. C'est le dosage d'un ABS, recalculé
          //    à chaque pas, là où une pompe ne peut pas être plus rapide que le
          //    pas de calcul.
          const wheelInertia = wheel.front ? frontInertia : rearInertia;
          // En freinage la roue tourne *moins* vite que la route : c'est le
          // glissement négatif. Viser le pic par le haut donnerait un couple
          // négatif, c'est-à-dire aucun frein sur cet essieu.
          const targetOmega = (Math.abs(cvLong) * (1 - ABS_SLIP_TARGET)) / wheel.radius;
          const spinRoom =
            (Math.max(0, Math.abs(wheel.omega) - targetOmega) * wheelInertia) / dt;
          room = Math.min(room, spinRoom);
          const full = serviceBrake * this.spec.brakeTorque;
          brakeFactor = full > 0 ? Math.min(1, room / full) : 1;
        }
        const brakeTorque =
          serviceBrake * this.spec.brakeTorque * brakeFactor +
          (input.handbrake && !wheel.front ? 1800 : 0);
        this.integrateWheelSpin(
          wheel,
          dt,
          wheelDrive,
          brakeTorque,
          cvLong,
          alpha,
          springForce,
          mu,
          peakAngle,
          wheel.front ? frontInertia : rearInertia,
        );
      }

      wheel.forceLong = forces.fx;
      wheel.forceLat = forces.fy;
      const tireImpulse = {
        x: (wheelForward.x * forces.fx + wheelRight.x * forces.fy) * dt,
        y: (wheelForward.y * forces.fx + wheelRight.y * forces.fy) * dt,
        z: (wheelForward.z * forces.fx + wheelRight.z * forces.fy) * dt,
      };

      // Suspension + tire forces at the contact patch.
      const suspensionImpulse = { x: normal.x * springForce * dt, y: normal.y * springForce * dt, z: normal.z * springForce * dt };
      impulses.push({
        impulse: add(suspensionImpulse, tireImpulse),
        point: contactPoint,
      });

    }

    // --- Anti-roll bars -----------------------------------------------------
    this.applyAntiRollBar(0, 1, this.spec.arbFront, dt, impulses);
    this.applyAntiRollBar(2, 3, this.spec.arbRear, dt, impulses);

    for (const { impulse, point } of impulses) {
      this.body.applyImpulseAtPoint(impulse, point, true);
    }

    // --- Aerodynamics and rolling resistance --------------------------------
    if (speed > 0.5) {
      // Loose ground drags at the wheels far more than tarmac does.
      const rolling = 0.0135 * totalLoad * this.surface.rolling * Math.sign(vLong);
      this.body.applyImpulse(
        { x: -forward.x * rolling * dt, y: 0, z: -forward.z * rolling * dt },
        true,
      );
    }
    if (speed > 0.5) {
      const drag = 0.5 * 1.225 * this.spec.dragArea * speed;
      const dragImpulse = {
        x: -velocity.x * drag * dt,
        y: -velocity.y * drag * dt,
        z: -velocity.z * drag * dt,
      };
      this.body.applyImpulse(dragImpulse, true);
    }
    const downforce = 0.5 * 1.225 * this.spec.downforceArea * speed * speed;
    this.body.applyImpulse({ x: 0, y: -downforce * dt, z: 0 }, true);


    // --- Telemetry ----------------------------------------------------------
    this.accelLong = (vLong - this.prevSpeed) / Math.max(dt, 1e-4);
    this.accelLat = vLat;
    this.prevSpeed = vLong;

    this.telemetry = this.buildTelemetry(velocity, bodySlip);
    this.surface = this.surfaceAt(pos.x, pos.z);
    this.telemetry.surface = this.surface;
    this.telemetry.rpm = drive.rpm;
    this.telemetry.gear = drive.gear;
    this.telemetry.shifting = drive.shifting;
    this.telemetry.limiter = drive.limiter;
    this.telemetry.throttle = input.throttle;
    this.telemetry.brake = input.brake;
    this.telemetry.handbrake = input.handbrake;
    this.telemetry.airborne = airborneCount === 4;
    this.telemetry.speed = speed;
    this.telemetry.speedKmh = speed * 3.6;

    // --- Parking hold -------------------------------------------------------
    // Tire forces are noisy at ~0 m/s; without this the car slowly creeps
    // while parked. Only the horizontal velocity is cancelled: the vertical
    // one carries the suspension, so it must be read *after* the impulses were
    // applied (using the stale value here would pin the body on its bump stops).
    // It must not run while a pedal is down, or it cancels every attempt to pull
    // away from a standstill, reverse included.
    if (input.throttle < 0.03 && input.brake < 0.03 && speed < 0.45 && airborneCount < 4) {
      const current = this.body.linvel();
      this.body.setLinvel({ x: 0, y: current.y, z: 0 }, true);
    }

    // --- Tenue du cap à basse vitesse --------------------------------------
    // Sans pédale ni volant, une voiture arrêtée ne doit pas continuer à
    // tourner sur elle-même. Le modèle de pneu peut entretenir un couple de
    // lacet résiduel à vitesse nulle (un contact mal centré, un choc, une
    // pente) : le frein de stationnement ci-dessus annule la translation mais
    // pas la rotation. On amortit donc le lacet, fort à l'arrêt et doucement
    // jusqu'à 14 km/h. Le frein à main est exclu : c'est lui qui demande une
    // rotation volontaire pour placer la voiture. L'amortissement porte sur
    // les trois axes, car une caisse qui tourne sur elle-même peut aussi être
    // légèrement en roulis sur une suspension chargée.
    if (
      !input.handbrake &&
      Math.abs(input.steer) < 0.02 &&
      input.throttle < 0.03 &&
      input.brake < 0.03 &&
      speed < 4 &&
      airborneCount < 4
    ) {
      const w = this.body.angvel();
      const decay = Math.exp(-(speed < 0.45 ? 30 : 3) * dt);
      this.body.setAngvel({ x: w.x * decay, y: w.y * decay, z: w.z * decay }, true);
    }

    // --- Upside-down recovery ----------------------------------------------
    const upDot = dot(up, vec3(0, 1, 0));
    this.flippedTimer = upDot < 0.25 ? this.flippedTimer + dt : 0;
    // On its side or its roof the tires cannot hold anything up, so the shell
    // takes the ground back. Upright, the wheels are the only contact.
    const rolled = upDot < ROLLED_UP_DOT;
    if (rolled !== this.rolled) {
      this.rolled = rolled;
      this.collider.setCollisionGroups(rolled ? CHASSIS_ROLLED : CHASSIS_UPRIGHT);
    }

    // Dernier geste du pas : la caisse ne peut pas être sous le sol.
    this.guardBodyFloor(world, dt);
  }

  /**
   * Tient le plancher de la caisse hors du sol.
   *
   * Les roues sont des rayons : rien ne porte la caisse, et son plancher
   * descend sous la piste dès que la suspension se comprime plus que sa garde
   * au sol. Mesuré sur le kart : 69 mm de garde à 135 km/h à fond, mais 41 mm
   * **sous** le bitume au freinage à la même vitesse, et rien ne l'arrête sous
   * un vibreur de 5 cm pris dans ces conditions. Rapier ne peut pas le voir : le collider du
   * châssis ne collisionne qu'avec les murs, sinon il laboure la piste à
   * chaque raccord (voir CHASSIS_LIFT).
   *
   * On mesure donc le plan du plancher **dessiné** sous ses quatre coins, et on
   * le repose sur le sol comme une vraie plaque : correction de position sur la
   * pénétration que le coin aura à la fin du pas, puis vitesse d'enfoncement
   * annulée. Rien de plus — pas d'impulsion, pas de couple : la correction est
   * dissipative, la translation est rigide et les ressorts continuent de
   * travailler. C'est un vibreur qu'on avale, pas un mur.
   */
  private guardBodyFloor(world: RAPIER.World, dt: number): void {
    const floor = this.floorPlate;
    if (!floor) return;
    const pos = this.position;
    const q = this.rotation;
    const up = upOf(q);
    // Sur le flanc ou le toit, c'est le collider qui porte (CHASSIS_ROLLED) :
    // relever le plancher y ferait sauter la voiture debout.
    if (up.y <= ROLLED_UP_DOT) return;
    const v = this.body.linvel();
    const w = this.body.angvel();
    const linear = vec3(v.x, v.y, v.z);
    const angular = vec3(w.x, w.y, w.z);

    // Chaque coin est sondé **là où il sera à la fin du pas**, pas là où il
    // est : à 135 km/h la caisse avance de 31 cm par pas, donc un coin franchit
    // l'arête d'un vibreur à l'intérieur d'un pas. Sonder la position courante
    // ne voyait la marche qu'au pas suivant, et la caisse avait déjà traversé
    // de 2 mm (vibreur de 8 cm) à 21 mm (10 cm). La prédiction, elle, donne
    // exactement la correction à appliquer maintenant : sur un sol qui monte,
    // le coin monte avec la route, donc rien ne se déclenche à tort.
    let sink = 0;
    let contactPoint: Vec3 | null = null;
    let contactNormal: Vec3 | null = null;
    // Neuf points, pas quatre : une arête étroite (une soudure de dalle, un
    // joint de dilatation, une bosse de 30 cm) passait entre les coins et le
    // plancher la traversait de 31 mm sans que la garde compte une touche.
    const midZ = (floor.zMin + floor.zMax) / 2;
    for (const sx of [-floor.halfX, 0, floor.halfX]) {
      for (const sz of [floor.zMin, midZ, floor.zMax]) {
        const point = add(pos, rotate(q, vec3(sx, floor.y, sz)));
        const arm = sub(point, pos);
        const pointVel = add(linear, cross(angular, arm));
        const future = add(point, {
          x: pointVel.x * dt,
          y: pointVel.y * dt,
          z: pointVel.z * dt,
        });
        const origin = {
          x: future.x + up.x * FLOOR_PROBE,
          y: future.y + up.y * FLOOR_PROBE,
          z: future.z + up.z * FLOOR_PROBE,
        };
        const hit = world.castRayAndGetNormal(
          new RAPIER.Ray(origin, { x: -up.x, y: -up.y, z: -up.z }),
          FLOOR_PROBE * 2,
          true,
          undefined,
          undefined,
          this.collider,
          this.body,
        );
        // `toi` nul : l'origine du rayon est dans un solide (un muret, un
        // décor), pas au-dessus d'un sol. Ce n'est pas un plancher qui touche,
        // et le prendre pour tel ferait sauter la voiture d'un demi-mètre.
        if (!hit || hit.timeOfImpact <= 0 || hit.normal.y < GROUND_NORMAL_MIN) continue;
        // Direction unitaire : la portée est une distance, et la pénétration
        // se lit directement en retirant la sonde.
        const depth = Math.min(FLOOR_PROBE - hit.timeOfImpact, FLOOR_MAX_SINK);
        if (depth > sink) {
          sink = depth;
          contactPoint = point;
          contactNormal = vec3(hit.normal.x, hit.normal.y, hit.normal.z);
        }
      }
    }
    if (sink <= 0 || !contactPoint || !contactNormal) return;

    const normal = contactNormal;
    const lift = sink + FLOOR_SKIN;
    this.body.setTranslation(
      {
        x: pos.x + normal.x * lift,
        y: pos.y + normal.y * lift,
        z: pos.z + normal.z * lift,
      },
      true,
    );
    // Correction **dissipative** : on annule la vitesse qui entre dans le sol,
    // rien de plus. Une impulsion au coin, elle, se calcule avec la masse
    // entière alors que le moment d'inertie en bout de caisse n'en vaut qu'une
    // fraction : elle pompait de l'énergie à chaque contact. Mesuré sur un
    // trottoir de 10 cm effleuré par le débord : le kart montait à 0,37 m,
    // roulait et partait à 423 km/h.
    const lin = this.body.linvel();
    const into = lin.x * normal.x + lin.y * normal.y + lin.z * normal.z;
    if (into < 0) {
      this.body.setLinvel(
        {
          x: lin.x - normal.x * into,
          y: lin.y - normal.y * into,
          z: lin.z - normal.z * into,
        },
        true,
      );
    }
    this.floorStrikes++;
  }

  /**
   * Wheel spin is stiff: a 1.6 kg·m² wheel with a 0.34 m radius can be
   * accelerated by thousands of rad/s² when the tire saturates. Integrating it
   * explicitly at 120 Hz makes the tire chatter, so the longitudinal tire
   * stiffness is handled semi-implicitly, which stays stable at any inertia.
   */
  private integrateWheelSpin(
    wheel: Wheel,
    dt: number,
    driveTorque: number,
    brakeTorque: number,
    vLong: number,
    alpha: number,
    fz: number,
    mu: number,
    peakAngle: number,
    inertia: number,
  ): void {
    const substeps = 3;
    const h = dt / substeps;
    const stiffness = (mu * fz) / KAPPA_PEAK;
    const vRef = Math.max(Math.abs(vLong), 2.5);
    for (let s = 0; s < substeps; s++) {
      const kappa = slipRatioFromWheelSpeed(wheel.omega, wheel.radius, vLong);
      const fx = tireForces({ kappa, alpha, fz, mu, peakAngle }).fx;
      const implicit = (stiffness * wheel.radius * wheel.radius * h) / (vRef * inertia);
      const free = wheel.omega + ((driveTorque - fx * wheel.radius) / inertia) * h;
      // Damp the increment only: the implicit term must not drag the wheel
      // toward a standstill, only absorb the tire stiffness overshoot.
      wheel.omega += (free - wheel.omega) / (1 + implicit);
      const stop = Math.min(Math.abs(wheel.omega), (brakeTorque * h) / inertia);
      wheel.omega -= Math.sign(wheel.omega) * stop;
      if (!Number.isFinite(wheel.omega)) wheel.omega = 0;
      wheel.omega = clamp(wheel.omega, -260, 400);
    }
    wheel.spinAngle = (wheel.spinAngle + wheel.omega * dt) % (Math.PI * 2);
  }

  private applyAntiRollBar(
    leftIndex: number,
    rightIndex: number,
    stiffness: number,
    dt: number,
    impulses: { impulse: Vec3; point: Vec3 }[],
  ): void {
    const left = this.wheels[leftIndex];
    const right = this.wheels[rightIndex];
    if (!left.contact || !right.contact) return;
    // A stiffer spring on the compressed side, a softer one on the drooping
    // side: the bar must *resist* the roll, so the compressed corner gets
    // pushed back up and the unloaded corner is pulled down.
    const diff = left.compression - right.compression;
    const force = clamp(stiffness * diff, -9000, 9000);
    const upLeft = left.contactNormal;
    const upRight = right.contactNormal;
    impulses.push({
      impulse: { x: upLeft.x * force * dt, y: upLeft.y * force * dt, z: upLeft.z * force * dt },
      point: left.contactPoint,
    });
    impulses.push({
      impulse: { x: -upRight.x * force * dt, y: -upRight.y * force * dt, z: -upRight.z * force * dt },
      point: right.contactPoint,
    });
  }

  private buildTelemetry(velocity: Vec3, bodySlip: number): VehicleTelemetry {
    const speed = length(velocity);
    return {
      speed,
      speedKmh: speed * 3.6,
      rpm: this.drivetrain.rpm,
      gear: this.drivetrain.gear,
      shifting: false,
      limiter: false,
      surface: ASPHALT,
      throttle: 0,
      brake: 0,
      handbrake: false,
      slipAngle: bodySlip,
      driftAngleDeg: (Math.abs(bodySlip) * 180) / Math.PI,
      lateralAccel: 0,
      airborne: false,
      wheels: this.wheels.map((w) => {
        const pos = this.position;
        const q = this.rotation;
        return {
          name: w.name,
          contact: w.contact,
          steer: w.steer,
          spinAngle: w.spinAngle,
          omega: w.omega,
          suspensionLength: w.suspensionLength,
          load: w.load,
          forceLong: w.forceLong,
          forceLat: w.forceLat,
          slipAngle: w.slipAngle,
          slipRatio: w.slipRatio,
          worldPosition: add(pos, rotate(q, w.mount)),
        };
      }),
    };
  }

  /** Grip level at the rear axle, useful for the tire squeal audio. */
  rearSlipIntensity(): number {
    let sum = 0;
    for (const w of this.wheels) {
      if (!w.contact) continue;
      sum += Math.min(1, Math.abs(w.slipAngle) / 0.35);
    }
    return sum / 4;
  }
}

export { lateralGrip };
