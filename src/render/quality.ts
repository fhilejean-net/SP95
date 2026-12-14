import type * as THREE from 'three';

/**
 * Drops the render resolution, then the shadows, when the machine cannot keep
 * up. Letting a weak GPU run out of budget is what turns into stutter, frozen
 * frames or a lost context, so the game degrades itself instead.
 *
 * Les paliers sont progressifs — résolution interne, puis carte d'ombres, puis
 * ombres entières : couper les ombres d'un coup à une machine qui tient 45
 * images par seconde lui retirait tout un décor pour rien.
 *
 * Le dernier palier s'adresse aux machines qui n'arrivent toujours pas à jouer :
 * sous 26 images par seconde, il coupe aussi le décor lourd (l'herbe instanciée,
 * treize millions de triangles à elle seule sur la carte de ville) et baisse la
 * résolution une dernière fois. À ce niveau, le décor est déjà perdu : mieux
 * vaut une piste fluide qu'un champ de touffes à une image par seconde.
 */
export class QualityGovernor {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly sun?: THREE.DirectionalLight;
  private readonly onRatioChange?: (ratio: number) => void;
  private readonly onSceneryCut?: () => void;
  private ratio: number;
  private elapsed = 0;
  private frames = 0;
  private stage = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    initialRatio: number,
    sun?: THREE.DirectionalLight,
    /** Prévient le post-traitement pour qu'il suive la même résolution. */
    onRatioChange?: (ratio: number) => void,
    /** Dernier recours : retire le décor lourd (voir `main.ts`). */
    onSceneryCut?: () => void,
  ) {
    this.renderer = renderer;
    this.ratio = initialRatio;
    this.sun = sun;
    this.onRatioChange = onRatioChange;
    this.onSceneryCut = onSceneryCut;
  }

  /** True once the last quality step has been taken. */
  get settled(): boolean {
    return this.stage >= 5;
  }

  /** Palier atteint, exposé au diagnostic. */
  get level(): number {
    return this.stage;
  }

  update(dt: number): void {
    if (this.stage >= 5) return;
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < 2.5) return;

    const averageFps = this.frames / this.elapsed;
    this.elapsed = 0;
    this.frames = 0;
    if (averageFps > 48) return;

    if (this.stage === 0) {
      this.stage = 1;
      this.resize(Math.min(this.ratio, 1));
      return;
    }
    if (this.stage === 1) {
      this.stage = 2;
      // La passe d'ombres est la deuxième dépense de la machine : à 1024² elle
      // coûte moitié moins et ne se voit pas à l'écran.
      const shadow = this.sun?.shadow;
      if (shadow) {
        shadow.mapSize.set(1024, 1024);
        shadow.map?.dispose();
        shadow.map = null;
      }
      return;
    }
    if (this.stage === 2) {
      this.stage = 3;
      this.renderer.shadowMap.enabled = false;
      this.resize(0.75);
      return;
    }
    // Les deux derniers paliers ne se déclenchent que si la partie reste
    // injouable : à 40 images par seconde, on garde le décor.
    if (averageFps > 26) return;
    if (this.stage === 3) {
      this.stage = 4;
      this.onSceneryCut?.();
      return;
    }
    this.stage = 5;
    this.resize(0.6);
  }

  private resize(ratio: number): void {
    this.ratio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.onRatioChange?.(ratio);
  }
}
