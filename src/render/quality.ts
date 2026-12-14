import type * as THREE from 'three';

/** Durée d'une fenêtre de mesure, en secondes. */
const SAMPLE = 2.5;
/** Sous cette cadence, la machine a besoin d'aide. */
const SLOW = 48;
/** Sous cette cadence, la partie n'est plus jouable : on coupe le décor lourd. */
const VERY_SLOW = 26;
/** Au-dessus, on remonte d'un palier — avec une marge pour ne pas osciller. */
const FAST = 55;
/** Fenêtres rapides d'affilée avant de remonter d'un palier. */
const FAST_WINDOWS = 2;

/**
 * Drops the render resolution, then the shadows, when the machine cannot keep
 * up. Letting a weak GPU run out of budget is what turns into stutter, frozen
 * frames or a lost context, so the game degrades itself instead.
 *
 * Les paliers sont progressifs — résolution interne, puis carte d'ombres, puis
 * ombres entières : couper les ombres d'un coup à une machine qui tient 45
 * images par seconde lui retirait tout un décor pour rien.
 *
 * Sous 26 images par seconde, les deux derniers paliers coupent aussi le décor
 * lourd (l'herbe instanciée, treize millions de triangles à elle seule sur la
 * carte de ville) et baissent la résolution une dernière fois. À ce niveau, le
 * décor est déjà perdu : mieux vaut une piste fluide qu'un champ de touffes à
 * une image par seconde.
 *
 * La remontée existe parce que la lenteur n'est pas toujours la machine : un
 * onglet en arrière-plan reçoit une image par seconde et se dégraderait pour de
 * bon. Après quelques fenêtres rapides, le gouverneur remonte un palier. Le
 * décor, lui, n'est remis qu'une fois : s'il refait tomber la cadence, il est
 * verrouillé, sinon l'herbe clignoterait toutes les dix secondes.
 */
export class QualityGovernor {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly sun?: THREE.DirectionalLight;
  private readonly onRatioChange?: (ratio: number) => void;
  private readonly onSceneryCut?: (cut: boolean) => void;
  /** Résolution de départ : `?fx=low` part de 0,7 et ne doit pas remonter. */
  private readonly initialRatio: number;
  private readonly shadowSize: THREE.Vector2 | null;
  private ratio: number;
  private elapsed = 0;
  private frames = 0;
  private stage = 0;
  private fastWindows = 0;
  private sceneryRestored = false;
  private sceneryLocked = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    initialRatio: number,
    sun?: THREE.DirectionalLight,
    /** Prévient le post-traitement pour qu'il suive la même résolution. */
    onRatioChange?: (ratio: number) => void,
    /** Retire (`true`) ou remet (`false`) le décor lourd (voir `main.ts`). */
    onSceneryCut?: (cut: boolean) => void,
  ) {
    this.renderer = renderer;
    this.initialRatio = initialRatio;
    this.ratio = initialRatio;
    this.sun = sun;
    this.onRatioChange = onRatioChange;
    this.onSceneryCut = onSceneryCut;
    this.shadowSize = sun ? sun.shadow.mapSize.clone() : null;
  }

  /** Palier atteint, exposé au diagnostic. */
  get level(): number {
    return this.stage;
  }

  update(dt: number): void {
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < SAMPLE) return;

    const averageFps = this.frames / this.elapsed;
    this.elapsed = 0;
    this.frames = 0;

    if (averageFps > FAST) {
      this.restore();
      return;
    }
    this.fastWindows = 0;
    if (averageFps > SLOW) return;
    this.degrade(averageFps);
  }

  /** Un palier de moins, après assez de fenêtres rapides. */
  private restore(): void {
    if (this.stage === 0) {
      this.fastWindows = 0;
      return;
    }
    this.fastWindows++;
    if (this.fastWindows < FAST_WINDOWS) return;
    this.fastWindows = 0;

    if (this.stage === 5) {
      this.stage = 4;
      this.resize(Math.min(this.initialRatio, 0.75));
      return;
    }
    if (this.stage === 4) {
      // Décor déjà remis une fois : il a prouvé qu'il coûtait trop cher.
      if (this.sceneryLocked) return;
      this.stage = 3;
      this.sceneryRestored = true;
      this.onSceneryCut?.(false);
      return;
    }
    if (this.stage === 3) {
      this.stage = 2;
      this.renderer.shadowMap.enabled = true;
      this.applyShadowSize(1024);
      return;
    }
    if (this.stage === 2) {
      this.stage = 1;
      if (this.shadowSize) this.applyShadowSize(this.shadowSize.x);
      return;
    }
    this.stage = 0;
    this.resize(this.initialRatio);
  }

  /** Un palier de plus, quand la cadence reste sous la cible. */
  private degrade(averageFps: number): void {
    if (this.stage === 0) {
      this.stage = 1;
      this.resize(Math.min(this.ratio, 1));
      return;
    }
    if (this.stage === 1) {
      this.stage = 2;
      // La passe d'ombres est la deuxième dépense de la machine : à 1024² elle
      // coûte moitié moins et ne se voit pas à l'écran.
      this.applyShadowSize(1024);
      return;
    }
    if (this.stage === 2) {
      this.stage = 3;
      this.renderer.shadowMap.enabled = false;
      this.resize(Math.min(this.ratio, 0.75));
      return;
    }
    // Les deux derniers paliers ne se déclenchent que si la partie reste
    // injouable : à 40 images par seconde, on garde le décor.
    if (averageFps > VERY_SLOW) return;
    if (this.stage === 3) {
      this.stage = 4;
      this.onSceneryCut?.(true);
      if (this.sceneryRestored) this.sceneryLocked = true;
      return;
    }
    this.stage = 5;
    this.resize(Math.min(this.ratio, 0.6));
  }

  private applyShadowSize(size: number): void {
    const shadow = this.sun?.shadow;
    if (!shadow) return;
    shadow.mapSize.set(size, size);
    shadow.map?.dispose();
    shadow.map = null;
  }

  private resize(ratio: number): void {
    this.ratio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.onRatioChange?.(ratio);
  }
}
