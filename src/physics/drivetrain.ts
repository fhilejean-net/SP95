/**
 * Engine + gearbox. Kept free of any engine / renderer dependency so the
 * shift logic and torque curve can be unit tested.
 */

export interface DrivetrainConfig {
  idleRpm: number;
  redlineRpm: number;
  upshiftRpm: number;
  downshiftRpm: number;
  /** Forward gear ratios, 1st to 6th. */
  ratios: number[];
  reverseRatio: number;
  finalDrive: number;
  efficiency: number;
  peakTorque: number;
  peakTorqueRpm: number;
  /** Driven wheel radius, m: turns the wheel speed into a road speed. */
  wheelRadius: number;
  /** Bikes are not reversed on the engine: leave the box out of reverse. */
  allowReverse?: boolean;
}

export const SPORT_DRIVETRAIN: DrivetrainConfig = {
  idleRpm: 900,
  redlineRpm: 7300,
  upshiftRpm: 6800,
  downshiftRpm: 2150,
  ratios: [3.62, 2.19, 1.6, 1.25, 1.03, 0.84],
  reverseRatio: 2.6,
  finalDrive: 3.55,
  efficiency: 0.9,
  peakTorque: 420,
  peakTorqueRpm: 3900,
  wheelRadius: 0.34,
};

/** Rev limiter: fuel cut windows. A 140 ms cycle is the classic bounce. */
const LIMITER_CYCLE = 0.14;
const LIMITER_CUT = 0.055;
/** Minimum time in a gear before the next shift: stops hunting. */
const MIN_GEAR_TIME = 0.45;
/**
 * Durée pendant laquelle un rapport demandé au levier reste engagé en boîte
 * automatique : le temps que le pilote sente son passage, puis l'automatique
 * reprend la main. C'est le comportement des palettes d'une DSG.
 */
export const AUTO_OVERRIDE_SECONDS = 3;

/** Naturally aspirated style torque curve: broad mid-range, soft at redline. */
export function torqueAtRpm(rpm: number, config: DrivetrainConfig = SPORT_DRIVETRAIN): number {
  const x = (rpm - config.peakTorqueRpm) / 3200;
  const curve = 1 - 0.38 * x * x;
  return Math.max(config.peakTorque * 0.26, Math.min(config.peakTorque, config.peakTorque * curve));
}

/**
 * Frein moteur au volant, en Nm, à un régime donné.
 *
 * Un moteur à essence freine peu au ralenti et de plus en plus fort à mesure
 * qu'il tourne vite : pompage, frottements et inertie augmentent avec le
 * régime. Le couple est ensuite multiplié par le rapport engagé et la
 * démultiplication finale, comme le couple moteur : la première freine donc
 * fort, la sixième presque pas. Une constante unique donnait le même frein
 * moteur dans tous les rapports, ce qui n'a rien d'une boîte réelle.
 */
export function engineBrakeAtRpm(
  rpm: number,
  config: DrivetrainConfig = SPORT_DRIVETRAIN,
): number {
  const span = Math.max(1, config.redlineRpm - config.idleRpm);
  const x = Math.max(0, Math.min(1, (rpm - config.idleRpm) / span));
  return 18 + 34 * x;
}

export interface DrivetrainOutput {
  /** Torque delivered to the driven axle, signed (negative in reverse). */
  axleTorque: number;
  rpm: number;
  gear: number;
  shifting: boolean;
  /** True on the fuel-cut half of a rev limiter cycle, for the exhaust bang. */
  limiter: boolean;
  /**
   * 0 when the clutch is locked, 1 when it is fully slipping. The engine's
   * inertia is only carried by the wheels once the clutch bites; before that
   * the flywheel is spinning on its own side of the friction disc.
   */
  clutchSlip: number;
}

export class Drivetrain {
  gear = 1;
  rpm = SPORT_DRIVETRAIN.idleRpm;
  shiftTimer = 0;
  /** Boîte manuelle : les passages automatiques sont coupés. */
  manual = false;
  private reverseHold = 0;
  private gearTimer = 0;
  private limiterPhase = 0;
  /**
   * Compte à rebours du mode « palettes » en automatique. À zéro, la boîte
   * reprend ses passages toute seule ; tant qu'il tourne, elle tient le
   * rapport demandé par le pilote.
   */
  private autoOverride = 0;

  readonly config: DrivetrainConfig;

  constructor(config: DrivetrainConfig = SPORT_DRIVETRAIN) {
    this.config = config;
  }

  get ratio(): number {
    if (this.gear === -1) return -this.config.reverseRatio;
    return this.config.ratios[this.gear - 1];
  }

  reset(): void {
    this.gear = 1;
    this.rpm = this.config.idleRpm;
    this.shiftTimer = 0;
    this.reverseHold = 0;
    this.gearTimer = 0;
    this.limiterPhase = 0;
    this.autoOverride = 0;
  }

  /** Passe la boîte en manuel ou en automatique sans changer de rapport. */
  setManual(on: boolean): void {
    this.manual = on;
    this.shiftTimer = 0;
    this.gearTimer = 0;
    this.autoOverride = 0;
  }

  /** Un rapport demandé par le pilote tient quelques secondes en auto. */
  private holdAutoGear(): void {
    if (!this.manual) this.autoOverride = AUTO_OVERRIDE_SECONDS;
  }

  /**
   * Monte un rapport. En manuel, le pilote garde la main. En automatique, le
   * passage est accepté puis tenu quelques secondes : la boîte reprend ensuite
   * ses passages toute seule, comme les palettes d'une DSG.
   */
  shiftUp(): boolean {
    if (this.shiftTimer > 0) return false;
    if (this.gear < 1) {
      this.gear = 1;
    } else if (this.gear < this.config.ratios.length) {
      this.gear += 1;
    } else {
      return false;
    }
    this.shiftTimer = 0.14;
    this.gearTimer = 0;
    this.holdAutoGear();
    return true;
  }

  /**
   * Descend un rapport, avec la protection du surrégime : un rapport trop
   * court à cette vitesse ferait tourner le moteur au-delà de la zone rouge.
   * La vitesse est celle de la caisse, pas celle des roues qui patinent.
   * En automatique, un appui tient le rapport quelques secondes sans quitter
   * le mode auto ; la marche arrière reste au frein, pas au levier.
   */
  shiftDown(speedMs: number): boolean {
    if (this.shiftTimer > 0) return false;
    if (this.gear === 1) {
      // En manuel, la marche arrière se passe au levier : F à l'arrêt. En auto
      // elle reste au frein, sinon un rétrogradage à l'arrêt engagerait R.
      if (!this.manual) return false;
      if (this.config.allowReverse === false || Math.abs(speedMs) > 0.8) return false;
      this.gear = -1;
      this.shiftTimer = 0.14;
      this.gearTimer = 0;
      return true;
    }
    if (this.gear <= 0) return false;
    const lower = this.gear - 1;
    const ratio = this.config.ratios[lower - 1] * this.config.finalDrive;
    const roadRpm =
      (Math.abs(speedMs) * 60 * ratio) / (2 * Math.PI * this.config.wheelRadius);
    if (roadRpm > this.config.redlineRpm - 120) return false;
    this.gear = lower;
    this.shiftTimer = 0.14;
    this.gearTimer = 0;
    this.holdAutoGear();
    return true;
  }

  /**
   * @param rearOmega average angular velocity of the driven wheels (rad/s)
   * @param throttle forward pedal 0..1
   * @param brake reverse / brake pedal 0..1
   * @param speedMs signed longitudinal speed (positive forward)
   * @param groundSpeed unsigned speed over the ground, defaults to speedMs.
   *        A stationary burnout spins the rear axle flat out while the car goes
   *        nowhere; without this the gearbox would climb to sixth on the spot.
   */
  update(
    dt: number,
    rearOmega: number,
    throttle: number,
    brake: number,
    speedMs: number,
    groundSpeed = Math.abs(speedMs),
  ): DrivetrainOutput {
    const cfg = this.config;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.gearTimer += dt;
    this.autoOverride = Math.max(0, this.autoOverride - dt);
    // Passages tenus à la main en automatique : l'automatique se tait encore.
    const autoHold = !this.manual && this.autoOverride > 0;
    // What the gearbox shifts on: the road speed of the chassis, the way a real
    // box reads its output shaft, not the driven wheels. Using the wheels was a
    // trap: a spinning rear tyre during a launch or a drift reads double the
    // real speed, so the box jumped to fourth mid-slide and dropped the engine
    // out of its torque. A drift then bled every km/h it had and hooked up.
    // A stationary burnout is still protected: the chassis speed is zero, so
    // nothing upshifts.

    // Reverse is a gear you engage at a standstill, like holding the pedal on an
    // automatic: it never engages while the car is still rolling.
    if (this.gear > 0) {
      if (cfg.allowReverse === false || this.manual || autoHold) {
        // En manuel, le frein ne choisit jamais un rapport : R se passe au
        // levier (F à l'arrêt). Pendant un passage tenu en auto, le frein ne
        // doit pas non plus changer de rapport sous le pied du pilote.
        this.reverseHold = 0;
      } else if (Math.abs(speedMs) < 0.9 && brake > 0.35 && throttle < 0.12) {
        this.reverseHold += dt;
        if (this.reverseHold > 0.35) {
          this.gear = -1;
          this.reverseHold = 0;
          this.shiftTimer = 0;
        }
      } else {
        this.reverseHold = 0;
      }
    } else {
      // Leaving reverse is immediate once the driver asks for forward: the car
      // brakes on its way down, then first gear takes over as soon as it has
      // stopped rolling backwards. Waiting for an exact speed left the car
      // stuck in reverse while the throttle acted as a brake.
      this.reverseHold = 0;
      if (throttle > 0.12 && speedMs > -1.4) {
        this.gear = 1;
        this.shiftTimer = 0.12;
      }
    }

    if (!this.manual && !autoHold && this.gear > 1 && Math.abs(speedMs) < 1.2) {
      // Rolling to a stop: fall back to first, no shift delay needed. En
      // manuel ou pendant un passage tenu, ce choix appartient au pilote :
      // sinon le passage en seconde demandé à basse vitesse était annulé à
      // l'image suivante.
      this.gear = 1;
      this.gearTimer = 0;
    }

    const gearRatio = this.ratio;
    const wheelRpm = (Math.abs(rearOmega) * 60) / (2 * Math.PI);
    const gearedRpm = wheelRpm * Math.abs(gearRatio) * cfg.finalDrive;
    // Ce que le moteur tourne à la vitesse *de la caisse* dans le rapport
    // engagé, roues dentées ou pas. Le régime plafonné ci-dessous ne dit rien
    // de la vitesse réelle : c'est cette valeur qui décide si le moteur est
    // encore capable de pousser.
    const roadRpm =
      (groundSpeed * 60 * Math.abs(gearRatio) * cfg.finalDrive) /
      (2 * Math.PI * cfg.wheelRadius);
    let rpm = gearedRpm;

    // Slipping clutch: from a standstill the driver keeps the engine near its
    // torque peak while the clutch slips, and the bite closes progressively as
    // road speed builds. Without this the engine falls back to idle after a few
    // metres and the launch has no torque.
    // A launch clutch holds the engine near its torque peak and lets the car
    // catch up: the slip only closes around 55 km/h, which is first gear. The
    // old curve dropped the engine back to 2 000 rpm by 20 km/h, right where a
    // turbo four makes nothing, so every car felt flat off the line.
    const pedal = this.gear === -1 ? brake : throttle;
    const slip = Math.max(0, 1 - Math.abs(speedMs) / 16);
    const launchRpm = cfg.idleRpm + pedal * (cfg.peakTorqueRpm - cfg.idleRpm) * slip;
    rpm = Math.max(rpm, launchRpm);
    // Le rupteur est une limite dure : l'aiguille ne dépasse pas la zone rouge.
    // L'ancien plafond à +120 tr/min affichait un surrégime que le moteur
    // n'avait pas, et le cycle de coupure semblait ne jamais arriver.
    rpm = Math.min(cfg.redlineRpm, rpm);
    // How far the engine is revving above what the wheels are doing: a slipping
    // clutch decouples the flywheel, so the wheels must not have to drag its
    // reflected inertia through first gear while the car pulls away.
    const clutchSlip = Math.min(1, Math.max(0, (launchRpm - gearedRpm) / 900));

    if (!this.manual && !autoHold && this.shiftTimer <= 0 && this.gear > 0 && this.gearTimer > MIN_GEAR_TIME) {
      const rolling = groundSpeed > 2.5;
      // What the engine would turn at this road speed in this gear. Shifting on
      // the driven-wheel rpm let a spinning rear tyre -- a launch, a burnout, a
      // drift -- tell the box the car was doing double its real speed, so it
      // climbed to fourth mid-slide and dropped the engine out of its torque.
      if (rolling && roadRpm > cfg.upshiftRpm && this.gear < cfg.ratios.length) {
        this.gear += 1;
        this.shiftTimer = 0.16;
        this.gearTimer = 0;
      } else if (
        rolling &&
        this.gear > 1 &&
        (roadRpm < cfg.downshiftRpm || (throttle > 0.75 && roadRpm < 2400))
      ) {
        this.gear -= 1;
        this.shiftTimer = 0.14;
        this.gearTimer = 0;
      }
    }

    // Une boîte automatique qui tient un rapport protège quand même le moteur
    // s'il arrive au rupteur : elle monte d'un cran sans rendre la main.
    if (
      autoHold &&
      this.shiftTimer <= 0 &&
      this.gear > 0 &&
      this.gear < cfg.ratios.length &&
      groundSpeed > 2.5 &&
      roadRpm > cfg.redlineRpm - 120
    ) {
      this.gear += 1;
      this.shiftTimer = 0.16;
      this.gearTimer = 0;
    }

    const effectiveThrottle = this.gear === -1 ? brake : throttle;
    const shifting = this.shiftTimer > 0;
    // Le rupteur est une limite de régime du moteur, valable dans tous les
    // rapports. Dès que la caisse roule plus vite que le rapport engagé ne le
    // permet au régime rouge, l'allumage est coupé. Sans cette coupure en
    // première, l'aiguille restait collée à la zone rouge mais le moteur
    // poussait encore : la voiture gagnait des km/h au rupteur. On compare la
    // vitesse de la caisse, pas celle de la roue : un pneu qui patine à
    // l'arrêt ne doit pas couper le moteur.
    const overRedline = this.gear > 0 && roadRpm > cfg.redlineRpm - 40;
    // Le rupteur clignote : l'allumage est coupé sur ~40 % d'un cycle de
    // 140 ms. Le couple, lui, est déjà nul au-dessus de la vitesse du rupteur
    // (voir `overRedline`) : le voyant et les pops suivent la même limite que
    // la mécanique, au lieu de rester éteints pendant que la voiture plafonne.
    const overRev = rpm >= cfg.redlineRpm - 40 || overRedline;
    if (overRev) this.limiterPhase = (this.limiterPhase + dt) % LIMITER_CYCLE;
    else this.limiterPhase = 0;
    const limiterCut = overRev && this.limiterPhase < LIMITER_CUT;
    const limiter = limiterCut ? 0 : 1;
    // Reverse is for manoeuvring: past a walking-pace-plus crawl the drive is
    // cut, otherwise the car reverses at motorway speed.
    const reverseCut = this.gear === -1 && speedMs < -7.5;
    const engineTorque = shifting || effectiveThrottle <= 0.01 || reverseCut || overRedline
      ? 0
      : torqueAtRpm(rpm, cfg) * effectiveThrottle * limiter;

    // Engine braking opposes the wheel's rotation, so its sign follows the
    // direction of travel and the gear, not the gear alone (which would drive
    // the car backwards in reverse).
    const engineBrake =
      overRedline || (effectiveThrottle <= 0.02 && Math.abs(speedMs) > 1)
        ? engineBrakeAtRpm(rpm, cfg) * Math.sign(speedMs * gearRatio)
        : 0;

    this.rpm = rpm;

    return {
      axleTorque: (engineTorque - engineBrake) * gearRatio * cfg.finalDrive * cfg.efficiency,
      rpm,
      gear: this.gear,
      shifting,
      limiter: limiterCut,
      clutchSlip,
    };
  }
}
