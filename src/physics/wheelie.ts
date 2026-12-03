/**
 * Wheelie dynamics, kept as pure math so the balance point and the way the
 * throttle and the brake move it can be unit tested without a physics world.
 *
 * The bike is a pendulum about the rear contact patch: the drive torque lifts
 * the front, gravity pulls it back down, and past the balance angle gravity
 * pulls it over instead. An inverted pendulum at 120 Hz with a keyboard cannot
 * be balanced by a human — a rider balances it with small throttle corrections
 * several times a second — so the model includes that rider: he chases the
 * angle the throttle asks for, with a limited authority and a lag. The limit is
 * what makes it hard: past the balance point no amount of gas brings the front
 * back, only the brake does.
 */

export interface WheelieGeometry {
  /** Barycentre height over the ground, m. */
  cgHeight: number;
  /** Horizontal distance from the rear contact to the barycentre, m. */
  cgFromRear: number;
  /** Distance between the contact patches, m. */
  wheelbase: number;
  /** How much of the axle torque actually rotates the chassis. */
  liftGain: number;
}

export interface WheelieInput {
  /** Torque delivered to the rear axle, Nm (negative in reverse). */
  axleTorque: number;
  /** Throttle pedal, 0..1: it is the angle the rider asks the front to hold. */
  throttle: number;
  /** Poids du pilote vers l'arrière, 0..1 : le bouton de wheelie, maintenu. */
  riderLean?: number;
  /** Front + rear brake pedal, 0..1. */
  brake: number;
  /** Rear tire on the ground. */
  rearContact: boolean;
  /** Forward speed, m/s. */
  speed: number;
  /** Grip of the surface under the rear tire, 1 on dry asphalt. */
  grip?: number;
  /** Steering input, -1..1: a stoppie needs the bars straight. */
  steer?: number;
}

export interface WheelieState {
  pitch: number;
  pitchVelocity: number;
}

/** Past this the rider is on his back: the wheelie is lost. */
export const LOOP_ANGLE = 1.5;

/**
 * From here the tail unit touches the tarmac: a bavette. The number plate sits
 * 0.58 m over the rear axle, so the bike has to be almost vertical before it
 * grounds; the old 0.9 rad fired while the tail was still a forearm above the
 * road. Past this angle the tail carries the bike instead of looping it.
 */
export const BAVETTE_ANGLE = 1.24;

/**
 * Raideur du contact de queue, Nm/rad. Un wheeleur de stunt tient le douze
 * heures sur sa bavette : sans ce rappel, passer le point d'équilibre
 * (≈ 0,92 rad) ferait partir la moto en looping avant d'atteindre la queue.
 */
export const TAIL_STIFFNESS = 18000;
/** Amortissement du contact de queue, Nm·s/rad. */
export const TAIL_DAMPING = 2400;

/**
 * Where a closed throttle and full gas put the front, radians. Full gas alone
 * takes the bike all the way onto the tail: the throttle is the angle, not a
 * first notch at 44° that a second input had to unlock. The plate grounds at
 * 1,24 rad and the tail support catches the bike there.
 */
export const HOLD_LOW = 0.02;
export const HOLD_HIGH = 1.28;
/**
 * Extra angle the held wheelie button asks for, radians. Once the throttle
 * already reaches the tail this is only a last degree of lean: the button is
 * the clutch-up, and holding it must not create a second, higher notch.
 */
const LEAN_LIFT = 0.04;

/**
 * Maximum nose-down angle of a stoppie, radians (~31°). The rear tire leaves
 * the ground when the front brake bites hard enough in a straight line; past
 * this the rider would go over the bars.
 */
export const STOPPIE_ANGLE = 0.55;

/** Gravity, m/s². */
const G = 9.81;

/** Pitch over which the front tire stops carrying its share of the weight. */
const LIFT_ANGLE = 0.16;

/** Balance stiffness of the rider's corrections, Nm per rad of error. */
const RIDER_GAIN = 6000;
/**
 * How hard the rider reacts to the front already moving, Nm·s/rad. The pop
 * arrives with a lot of angular speed; without this the bike overshoots the
 * angle the throttle asks for and slaps the tail down on every clutch-up.
 */
const RIDER_DAMPING = 2100;
/** Torque the rider can ask the tire for, Nm. */
const RIDER_MAX = 2600;
/** Axle torque at which the engine can answer the rider fully, Nm. */
const FULL_AUTHORITY = 300;

export function balanceAngle(geometry: WheelieGeometry): number {
  return Math.atan2(geometry.cgFromRear, geometry.cgHeight);
}

/** Moment of inertia about the rear contact, kg·m². */
export function pitchInertia(geometry: WheelieGeometry, mass: number): number {
  const { cgHeight: h, cgFromRear: x } = geometry;
  return mass * (x * x + h * h) + 18;
}

/** Torque gravity applies about the rear contact, positive nose-down, Nm. */
export function gravityTorque(geometry: WheelieGeometry, mass: number, pitch: number): number {
  return mass * G * (geometry.cgFromRear * Math.cos(pitch) - geometry.cgHeight * Math.sin(pitch));
}

/**
 * Static load the front tire carries, in newtons. While it is on the ground it
 * pushes the nose up with `frontLoad * wheelbase`, which is exactly the gravity
 * torque at rest: that is why a bike sitting on two wheels does not wheelie by
 * itself, and why the pop has to unload the front to start one.
 */
export function frontLoad(geometry: WheelieGeometry, mass: number): number {
  return (mass * G * geometry.cgFromRear) / geometry.wheelbase;
}

/**
 * Nose-down torque the chassis actually fights at a given pitch: gravity minus
 * whatever the front tire still pushes up with. Zero at rest, all of it once
 * the front is off the ground.
 */
export function effectiveGravity(
  geometry: WheelieGeometry,
  mass: number,
  pitch: number,
): number {
  const carried = Math.max(0, 1 - pitch / LIFT_ANGLE);
  return gravityTorque(geometry, mass, pitch) - frontLoad(geometry, mass) * geometry.wheelbase * carried;
}

/**
 * Angle the rider asks for. The gas alone holds a wheelie below the balance
 * point; the rider's weight back (the held button) adds its own torque and
 * takes it to the bavette. Braking brings it back down.
 */
export function holdTarget(throttle: number, brake: number, riderLean = 0): number {
  const t = Math.max(0, Math.min(1, (throttle - 0.1) / 0.9));
  const eased = t * t * (3 - 2 * t);
  const lean = Math.max(0, Math.min(1, riderLean));
  // La plage est continue : le gaz seul va jusqu'à la queue, le bouton
  // maintenu n'ajoute qu'un dernier degré. Plus de palier à 44° qui obligeait
  // à ré-appuyer ou à tenir Espace pour dépasser l'angle de croisière.
  const target = HOLD_LOW + (HOLD_HIGH - HOLD_LOW) * eased + lean * LEAN_LIFT;
  return Math.max(0, target - brake * 1.4);
}

/**
 * Nose-down angle a hard, straight front-brake application asks for, radians.
 *
 * A stoppie needs speed, a brake almost fully applied, the bars straight and
 * grip under the front tire: braking while turning or crawling just dives the
 * fork. The angle grows with speed so a 30 km/h stop only lifts the tail a
 * little, while a fast straight stop stands the bike on its front wheel.
 */
export function stoppieTarget(
  brake: number,
  speed: number,
  grip = 1,
  steer = 0,
): number {
  const bite = Math.max(0, Math.min(1, (brake - 0.55) / 0.45));
  const rolling = Math.max(0, Math.min(1, (Math.abs(speed) - 5) / 14));
  // Braquer ne supprime pas le stoppie d'un coup : le pneu avant garde un peu
  // d'angle, donc la moto continue de se lever tout en pivotant sur l'avant.
  const straight = Math.max(0, 1 - Math.min(1, Math.abs(steer) / 0.7));
  return STOPPIE_ANGLE * bite * rolling * straight * Math.max(0, Math.min(1, grip));
}

/**
 * How much of its dry grip the bike still has at a given lean angle. A tire
 * works on a friction circle: the more it uses sideways, the less it has left
 * for turning and braking. Full lean costs ~28 %, which is what makes the bike
 * run wide instead of turning on rails.
 */
export function leanGripFactor(lean: number, maxLean: number): number {
  const ratio = Math.min(1, Math.abs(lean) / Math.max(0.01, maxLean));
  return 1 - 0.28 * ratio * ratio;
}

/**
 * Angular acceleration of the chassis, rad/s².
 *
 * Below the angle the throttle asks for the drive lifts, above it the rider
 * rolls off and gravity takes over; the two only balance at `balanceAngle()`
 * with no torque at all. Past that point the gravity term changes sign and the
 * wheelie accelerates away: no amount of throttle can save it, only the brake.
 */
export function wheelieAcceleration(
  state: WheelieState,
  input: WheelieInput,
  geometry: WheelieGeometry,
  mass: number,
): number {
  const { pitch, pitchVelocity } = state;
  const inertia = pitchInertia(geometry, mass);
  const gravity = effectiveGravity(geometry, mass, pitch);

  // No rear contact, or too slow for the front to carry: the chassis just
  // falls back on its own.
  const pivoting = input.rearContact && Math.abs(input.speed) > 1.2;
  if (!pivoting) return (-gravity - RIDER_DAMPING * pitchVelocity) / inertia;

  // What the engine can actually answer with now: a tall gear at low rpm
  // cannot hold the front, and neither can wet grass.
  const authority =
    Math.min(
      1,
      Math.max(input.throttle, Math.max(0, input.axleTorque) / FULL_AUTHORITY) *
        geometry.liftGain,
    ) * Math.min(1, Math.max(0, input.grip ?? 1));

  // While the front tire is loaded it carries the nose: the drive cannot lift
  // it, which is why a bike does not wheelie every time it accelerates. Only
  // the clutch-up — or the rider leaning back with the gas on, once moving —
  // breaks that support. This is what lets one held press raise the bike
  // instead of needing a second tap after the launch.
  const leaning = (input.riderLean ?? 0) > 0.55 && input.throttle > 0.5;
  const engaged =
    pitch > LIFT_ANGLE || pitchVelocity > 0.3 || (leaning && Math.abs(input.speed) > 2.4);

  const target = holdTarget(input.throttle, input.brake, input.riderLean ?? 0);
  const hold = Math.max(0, effectiveGravity(geometry, mass, target));
  const wanted = hold + (target - pitch) * RIDER_GAIN;
  const lift = engaged ? Math.max(0, Math.min(RIDER_MAX, wanted)) * authority : 0;

  // The front brake is the tool that puts the bike back down, and it works
  // even when the front wheel is in the air because the caliper bites the disc.
  const braking = input.brake * mass * G * geometry.cgFromRear * 1.7;
  const damping = RIDER_DAMPING * pitchVelocity;
  // La queue posée sur l'asphalte tient le douze heures : passé l'angle de
  // contact, le sol repousse la bavette et empêche la boucle. Seule la poignée
  // de frein peut ramener la moto en arrière.
  const tail = Math.max(0, pitch - BAVETTE_ANGLE);
  const tailSupport =
    tail > 0 ? TAIL_STIFFNESS * tail + TAIL_DAMPING * Math.max(0, pitchVelocity) : 0;
  return (lift - gravity - braking - damping - tailSupport) / inertia;
}

/**
 * Lean angle (positive = right) implied by a turn, purely visual: the bike is
 * held upright by the physics body, so the lean the player sees has to be
 * derived from the yaw rate and the speed it is actually carrying.
 */
export function leanFor(speed: number, yawRate: number, maxLean: number): number {
  if (Math.abs(speed) < 0.6) return 0;
  const target = -Math.atan2(speed * yawRate, G);
  const clamped = Math.max(-maxLean, Math.min(maxLean, target));
  return clamped;
}
