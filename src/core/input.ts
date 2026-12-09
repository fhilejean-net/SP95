export interface Controls {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  /**
   * Poids du pilote vers l'arrière, 0..1 : le bouton de wheelie de la moto.
   * Maintenu, il fait monter l'angle ; relâché, le pilote se rassoit. Ignoré
   * par les voitures.
   */
  riderLean: number;
}

type Action =
  | 'reset'
  | 'pause'
  | 'mute'
  | 'help'
  | 'tcs'
  | 'abs'
  | 'wheelie'
  | 'shiftUp'
  | 'shiftDown'
  | 'manual'
  | 'camera'
  | 'wet'
  | 'replay';

const DEADZONE = 0.09;

/**
 * Où vivent les passages de boîte. « arrows » est le défaut : ↑ et ↓ montent
 * et descendent un rapport, et E / F restent disponibles. « ef » rend les
 * flèches à la conduite pour ceux qui préfèrent ce schéma.
 */
export type GearKeys = 'arrows' | 'ef';

export class InputManager {
  private gearKeys: GearKeys = 'arrows';
  private keys = new Set<string>();
  private pendingActions = new Set<Action>();
  private throttleSmooth = 0;
  private brakeSmooth = 0;
  private steerSmooth = 0;
  private riderLeanSmooth = 0;
  /** Bouton de wheelie maintenu depuis le HUD (souris ou doigt). */
  private wheelieHeld = false;
  /** Boutons de manette déjà lus, pour ne réagir qu'au front montant. */
  private padButtons: boolean[] = [];
  private gamepadIndex: number | null = null;

  orbitYaw = 0;
  orbitPitch = 0;
  orbitActive = false;
  /**
   * Replay camera: the orbit keeps the angle the player chose instead of
   * swinging back behind the car, and may go all the way round.
   */
  orbitLock = false;
  orbitMax = 2.6;
  private orbitIdle = 99;
  private lastPointer = { x: 0, y: 0 };
  zoom = 0;

  readonly usingTouch: boolean;
  private touchSteer = 0;
  private touchLeft = false;
  private touchRight = false;
  private touchThrottle = false;
  private touchBrake = false;
  private touchHandbrake = false;

  constructor(canvas: HTMLCanvasElement) {
    this.usingTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        if (e.code === 'KeyR') this.pendingActions.add('reset');
        // Échap est traité par la page (main.ts) : il doit aussi fonctionner
        // sur l'accueil sans carte, où cette boucle de jeu n'existe pas.
        if (e.code === 'KeyP') this.pendingActions.add('pause');
        if (e.code === 'KeyM') this.pendingActions.add('mute');
        if (e.code === 'KeyH') this.pendingActions.add('help');
        if (e.code === 'KeyT') this.pendingActions.add('tcs');
        if (e.code === 'KeyB') this.pendingActions.add('abs');
        // E / F restent le second choix, toujours actif. Les flèches ne
        // changent de rôle que si la boîte est réglée sur « flèches ».
        if (e.code === 'KeyE') this.pendingActions.add('shiftUp');
        if (e.code === 'KeyF') this.pendingActions.add('shiftDown');
        if (this.gearKeys === 'arrows' && e.code === 'ArrowUp') this.pendingActions.add('shiftUp');
        if (this.gearKeys === 'arrows' && e.code === 'ArrowDown') this.pendingActions.add('shiftDown');
        if (e.code === 'KeyJ') this.pendingActions.add('manual');
        if (e.code === 'KeyC') this.pendingActions.add('camera');
        if (e.code === 'KeyG') this.pendingActions.add('wet');
        if (e.code === 'KeyV') this.pendingActions.add('replay');
        // A supermotard has no handbrake lever, so the space bar is the clutch
        // dump on the bike. On four wheels it stays the handbrake.
        if (e.code === 'Space') this.pendingActions.add('wheelie');
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.orbitActive = true;
      this.orbitIdle = 0;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.orbitActive || e.pointerType === 'touch') return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.orbitYaw = Math.max(-this.orbitMax, Math.min(this.orbitMax, this.orbitYaw - dx * 0.006));
      this.orbitPitch = Math.max(-0.45, Math.min(0.9, this.orbitPitch + dy * 0.004));
      this.orbitIdle = 0;
    });
    const endDrag = () => {
      this.orbitActive = false;
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom = Math.max(-2.4, Math.min(4, this.zoom + e.deltaY * 0.0035));
      },
      { passive: false },
    );

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadIndex = null;
    });

    this.setupTouch();
  }

  private setupTouch(): void {
    // Deux boutons plutôt qu'un stick : au pouce, on cherche une direction
    // franche, pas un angle analogique qu'il faut viser.
    const updateSteer = () => {
      this.touchSteer = (this.touchRight ? 1 : 0) - (this.touchLeft ? 1 : 0);
    };

    const bindHold = (id: string, on: () => void, off: () => void) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        el.classList.add('pressed');
        el.setAttribute('aria-pressed', 'true');
        on();
      });
      const release = () => {
        el.classList.remove('pressed');
        el.setAttribute('aria-pressed', 'false');
        off();
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('pointerleave', release);
    };

    bindHold(
      'touch-left',
      () => {
        this.touchLeft = true;
        updateSteer();
      },
      () => {
        this.touchLeft = false;
        updateSteer();
      },
    );
    bindHold(
      'touch-right',
      () => {
        this.touchRight = true;
        updateSteer();
      },
      () => {
        this.touchRight = false;
        updateSteer();
      },
    );
    bindHold(
      'touch-throttle',
      () => {
        this.touchThrottle = true;
      },
      () => {
        this.touchThrottle = false;
      },
    );
    bindHold(
      'touch-brake',
      () => {
        this.touchBrake = true;
      },
      () => {
        this.touchBrake = false;
      },
    );
    bindHold(
      'touch-handbrake',
      () => {
        this.touchHandbrake = true;
      },
      () => {
        this.touchHandbrake = false;
      },
    );
  }

  private axis(): number {
    const pad = this.gamepadIndex !== null ? navigator.getGamepads()[this.gamepadIndex] : null;
    if (!pad) return 0;
    const value = pad.axes[0] ?? 0;
    return Math.abs(value) < DEADZONE ? 0 : value;
  }

  private pedal(pad: Gamepad | null, primary: number): number {
    if (!pad) return 0;
    const button = pad.buttons[primary];
    if (button && button.value > 0.02) return button.value;
    return 0;
  }

  /** Front montant d'un bouton de manette, pour les commandes ponctuelles. */
  private padEdge(pad: Gamepad | null, index: number): boolean {
    const pressed = pad?.buttons[index]?.pressed ?? false;
    const previous = this.padButtons[index] ?? false;
    this.padButtons[index] = pressed;
    return pressed && !previous;
  }

  /** Raw key state, for controls that act while the key is held. */
  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  update(dt: number): Controls {
    const pad = this.gamepadIndex !== null ? (navigator.getGamepads()[this.gamepadIndex] ?? null) : null;
    if (!pad) {
      // Try to pick up a pad that was already connected before the page loaded.
      const pads = navigator.getGamepads();
      for (const p of pads) {
        if (p && p.connected) {
          this.gamepadIndex = p.index;
          break;
        }
      }
    }

    const activePad = this.gamepadIndex !== null ? (navigator.getGamepads()[this.gamepadIndex] ?? null) : null;
    // RB / LB montent et descendent un rapport ; Y bascule auto / manuel.
    if (this.padEdge(activePad, 5)) this.pendingActions.add('shiftUp');
    if (this.padEdge(activePad, 4)) this.pendingActions.add('shiftDown');
    if (this.padEdge(activePad, 3)) this.pendingActions.add('manual');

    let steerTarget = 0;
    if (this.keys.has('KeyA') || this.keys.has('KeyQ') || this.keys.has('ArrowLeft')) steerTarget -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steerTarget += 1;
    const padSteer = this.axis();
    if (Math.abs(padSteer) > 0) steerTarget = padSteer;
    if (this.touchSteer !== 0) steerTarget = this.touchSteer;

    const steerRate = Math.abs(steerTarget) > Math.abs(this.steerSmooth) ? 5.2 : 7.5;
    this.steerSmooth += Math.max(-steerRate * dt, Math.min(steerRate * dt, steerTarget - this.steerSmooth));
    this.steerSmooth = Math.max(-1, Math.min(1, this.steerSmooth));

    // Avec la boîte sur E / F, les flèches redeviennent des pédales.
    const arrowsDrive = this.gearKeys === 'ef';
    let throttleTarget =
      this.keys.has('KeyW') || this.keys.has('KeyZ') || (arrowsDrive && this.keys.has('ArrowUp'))
        ? 1
        : 0;
    let brakeTarget =
      this.keys.has('KeyS') || (arrowsDrive && this.keys.has('ArrowDown')) ? 1 : 0;
    throttleTarget = Math.max(throttleTarget, this.pedal(activePad, 7));
    brakeTarget = Math.max(brakeTarget, this.pedal(activePad, 6));
    if (this.touchThrottle) throttleTarget = 1;
    if (this.touchBrake) brakeTarget = 1;

    const throttleRate = throttleTarget > this.throttleSmooth ? 9 : 14;
    const brakeRate = brakeTarget > this.brakeSmooth ? 14 : 20;
    this.throttleSmooth += Math.max(-throttleRate * dt, Math.min(throttleRate * dt, throttleTarget - this.throttleSmooth));
    this.brakeSmooth += Math.max(-brakeRate * dt, Math.min(brakeRate * dt, brakeTarget - this.brakeSmooth));

    const handbrake =
      this.keys.has('Space') || this.touchHandbrake || (activePad?.buttons[0]?.pressed ?? false);

    // Le wheelie est un geste continu : le pilote se penche en arrière tant
    // que le bouton est tenu, puis se relève dès qu'il le lâche. Un appui
    // bref ne donne donc qu'un petit wheele ; c'est la tenue qui monte.
    const leanTarget =
      this.keys.has('Space') ||
      this.touchHandbrake ||
      this.wheelieHeld ||
      (activePad?.buttons[1]?.pressed ?? false)
        ? 1
        : 0;
    const leanRate = leanTarget > this.riderLeanSmooth ? 2.4 : 4;
    this.riderLeanSmooth += Math.max(
      -leanRate * dt,
      Math.min(leanRate * dt, leanTarget - this.riderLeanSmooth),
    );

    this.orbitIdle += dt;
    if (!this.orbitLock && !this.orbitActive && this.orbitIdle > 1.6) {
      const decay = Math.exp(-dt * 2.2);
      this.orbitYaw *= decay;
      this.orbitPitch *= decay;
    }

    return {
      throttle: this.throttleSmooth,
      brake: this.brakeSmooth,
      steer: this.steerSmooth,
      handbrake,
      riderLean: this.riderLeanSmooth,
    };
  }

  consume(action: Action): boolean {
    if (this.pendingActions.has(action)) {
      this.pendingActions.delete(action);
      return true;
    }
    return false;
  }

  /** Le bouton WHEELIE du HUD se tient comme la touche : pointerdown/up. */
  setRiderLeanHold(on: boolean): void {
    this.wheelieHeld = on;
  }

  /** Change le rôle des flèches : passages de boîte, ou conduite. */
  setGearKeys(mode: GearKeys): void {
    this.gearKeys = mode;
  }

  clear(): void {
    this.keys.clear();
    this.pendingActions.clear();
    this.wheelieHeld = false;
    this.padButtons = [];
    this.riderLeanSmooth = 0;
    this.touchLeft = false;
    this.touchRight = false;
    this.touchSteer = 0;
    this.touchThrottle = false;
    this.touchBrake = false;
    this.touchHandbrake = false;
    for (const element of document.querySelectorAll('.touch-steer-btn.pressed, .touch-btn.pressed')) {
      element.classList.remove('pressed');
      element.setAttribute('aria-pressed', 'false');
    }
    this.throttleSmooth = 0;
    this.brakeSmooth = 0;
    this.steerSmooth = 0;
  }
}
