import type { CarId } from './cars.ts';
import {
  ENGINE_VOICES,
  type EngineLayout,
  type EngineVoice,
  type Transmission,
} from './engineVoices.ts';
import { BIKE_SAMPLE_PROFILE, ENGINE_SAMPLE_PROFILES } from './engineSamples.ts';
import type { EngineTune } from './audio.ts';

/**
 * Ce que chaque voiture a réellement sous le capot, traduit en son :
 * architecture, allumages par tour, suralimentation, boîte et pétarades.
 *
 * Le kart est volontairement verrouillé : aucun turbo, aucune pétarade et aucun
 * bruit de boîte, même avec un Stage 3 ou une ligne complète. Le RS7, lui, a les
 * trois : biturbo, double embrayage et pétarades.
 *
 * La voix harmonique reste celle de l'architecture ; le timbre audible vient
 * des prises enregistrées choisies dans `engineSamples.ts`.
 */
export interface CarSoundProfile {
  layout: EngineLayout;
  /** Cylindres, rotors ou pistons, pour l'affichage et les tests. */
  cylinders: number;
  /** Allumages par tour de vilebrequin. */
  pulsesPerRev: number;
  turbo: boolean;
  supercharger?: boolean;
  /**
   * Assistance électrique (IMA de la CR-Z, MGU-K de la F1). Information de
   * fiche : aucun sifflement d'onduleur n'est joué, on ne l'entend pas dans la
   * vraie vie.
   */
  electric?: boolean;
  transmission: Transmission;
  /** Intensité des pétarades à l'échappement, 0..1. */
  pops: number;
  /** Intensité du « fart » de double embrayage, 0..1. */
  dsg?: number;
  /** Régime de ralenti, pour le battement du moteur. */
  idle: number;
  /** Le kart ne reçoit jamais de turbo, même avec un Stage 3. */
  noTurbo?: boolean;
  /** Le kart ne pétarade jamais, même avec une ligne libérée. */
  noPops?: boolean;
}

/**
 * Retouches propres à chaque voiture, par-dessus la voix de son architecture.
 * Deux quatre-cylindres ne sonnent pas pareil : la Rally2 a une admission plus
 * haute et un échappement plus sec que la Civic, la Trueno chante par ses
 * papillons et la CR-Z reste feutrée. Ces valeurs ne changent pas la fréquence
 * d'allumage, seulement les résonances et le grain.
 */
const VOICE_TWEAKS: Partial<Record<CarId, Partial<EngineVoice>>> = {
  aventador: { intakeHz: 1400, exhaustHz: 300, exhaustTrack: 1.1, drive: 0.34 },
  apollo: { intakeHz: 1500, exhaustHz: 320, edge: 0.32, drive: 0.26 },
  rx7: { exhaustHz: 340, drive: 0.24 },
  rx7veilside: { exhaustHz: 380, exhaustQ: 0.9, edge: 0.42, drive: 0.3 },
  i20n: { intakeHz: 1280, intakeQ: 1.1, exhaustHz: 250, mech: 0.018, drive: 0.6 },
  gt40: { intakeHz: 950, exhaustHz: 200, sub: 0.44, drive: 0.7 },
  '911': { intakeHz: 1500, exhaustHz: 350, mech: 0.018, drive: 0.4 },
  trueno: { intakeHz: 1450, intakeSpan: 1700, intakeQ: 1.35, exhaustHz: 220, edge: 0.24, drive: 0.32 },
  fk8: { intakeHz: 1200, exhaustHz: 260, edge: 0.24, drive: 0.48 },
  yaris: { intakeHz: 1000, exhaustHz: 230, drive: 0.55 },
  rs7: { exhaustHz: 180, exhaustQ: 1.25, sub: 0.5, drive: 0.68 },
  f1: { intakeHz: 1800, exhaustHz: 350, edge: 0.36, drive: 0.28, filterBase: 1500, filterSpan: 5800 },
  supra: { intakeHz: 1200, exhaustHz: 240, drive: 0.38 },
  r34: { intakeHz: 1100, exhaustHz: 270, edge: 0.34, drive: 0.42 },
  crz: { intakeHz: 800, intakeSpan: 1000, edge: 0.16, mech: 0.008, exhaustHz: 200, drive: 0.16 },
  kart: { intakeHz: 1800, exhaustHz: 420, edge: 0.46, drive: 0.18 },
};

export const CAR_SOUNDS: Record<CarId, CarSoundProfile> = {
  // V12 atmosphérique, boîte ISR séquentielle : cri haut perché et claquement
  // de passage, pas de fart.
  aventador: {
    layout: 'v12',
    cylinders: 12,
    pulsesPerRev: 6,
    turbo: false,
    transmission: 'sequential',
    pops: 0.35,
    idle: 850,
  },
  // Birotor turbo : son lisse et aigu, flutter présent, pétarades mesurées.
  rx7: {
    layout: 'rotary',
    cylinders: 2,
    pulsesPerRev: 2,
    turbo: true,
    transmission: 'manual',
    pops: 0.55,
    idle: 900,
  },
  // Rally2 : quatre cylindres turbo, boîte séquentielle et anti-lag. C'est la
  // voiture qui pétarade le plus fort du garage.
  i20n: {
    layout: 'inlineFour',
    cylinders: 4,
    pulsesPerRev: 2,
    turbo: true,
    transmission: 'sequential',
    pops: 1,
    idle: 950,
  },
  // V8 5,4 L à compresseur volumétrique : le sifflement vient du compresseur,
  // pas d'un turbo. Boîte manuelle, pétarades rares.
  gt40: {
    layout: 'v8Supercharged',
    cylinders: 8,
    pulsesPerRev: 4,
    turbo: false,
    supercharger: true,
    transmission: 'manual',
    pops: 0.4,
    idle: 800,
  },
  // Flat-6 turbo et boîte manuelle : timbre métallique, sifflement discret.
  '911': {
    layout: 'flatSix',
    cylinders: 6,
    pulsesPerRev: 3,
    turbo: true,
    transmission: 'manual',
    pops: 0.35,
    idle: 900,
  },
  // 4A-GE atmosphérique à papillons : l'admission domine, l'échappement craque
  // à peine.
  trueno: {
    layout: 'inlineFour',
    cylinders: 4,
    pulsesPerRev: 2,
    turbo: false,
    transmission: 'manual',
    pops: 0.22,
    idle: 850,
  },
  // Type R turbo, boîte manuelle : pétarades franches au lever de pied.
  fk8: {
    layout: 'inlineFour',
    cylinders: 4,
    pulsesPerRev: 2,
    turbo: true,
    transmission: 'manual',
    pops: 0.75,
    idle: 850,
  },
  // Trois cylindres turbo : grondement impair, pétarades sèches.
  yaris: {
    layout: 'inlineThree',
    cylinders: 3,
    pulsesPerRev: 1.5,
    turbo: true,
    transmission: 'manual',
    pops: 0.6,
    idle: 900,
  },
  // V8 biturbo, double embrayage : les trois effets sont là — turbo, fart et
  // pétarades.
  rs7: {
    layout: 'v8Cross',
    cylinders: 8,
    pulsesPerRev: 4,
    turbo: true,
    transmission: 'dsg',
    pops: 1,
    dsg: 1,
    idle: 750,
  },
  // V12 atmosphérique à boîte séquentielle : cri de course, pétarades sèches.
  apollo: {
    layout: 'v12',
    cylinders: 12,
    pulsesPerRev: 6,
    turbo: false,
    transmission: 'sequential',
    pops: 0.55,
    idle: 900,
  },
  // Ancienne F1 V10 atmosphérique : cinq allumages par tour, boîte
  // séquentielle, aucun turbo, aucune assistance sonore. La fiche garde
  // l'hybride (MGU-K) pour la physique, mais le moteur électrique ne
  // s'entend pas.
  f1: {
    layout: 'v10',
    cylinders: 10,
    pulsesPerRev: 5,
    turbo: false,
    electric: true,
    transmission: 'sequential',
    pops: 0.12,
    idle: 2500,
  },
  // 2JZ biturbo, six en ligne et boîte manuelle.
  supra: {
    layout: 'inlineSix',
    cylinders: 6,
    pulsesPerRev: 3,
    turbo: true,
    transmission: 'manual',
    pops: 0.65,
    idle: 850,
  },
  // Birotor biturbo de Tokyo Drift : même voix que la RX-7, pétarades plus
  // présentes.
  rx7veilside: {
    layout: 'rotary',
    cylinders: 2,
    pulsesPerRev: 2,
    turbo: true,
    transmission: 'manual',
    pops: 0.75,
    idle: 900,
  },
  // RB26 biturbo, six en ligne, boîte manuelle.
  r34: {
    layout: 'inlineSix',
    cylinders: 6,
    pulsesPerRev: 3,
    turbo: true,
    transmission: 'manual',
    pops: 0.6,
    idle: 850,
  },
  // Hybride doux : quatre cylindres atmosphérique K24, CVT et moteur
  // électrique. Aucune pétarade, aucun turbo, aucun bruit électrique.
  crz: {
    layout: 'inlineFour',
    cylinders: 4,
    pulsesPerRev: 2,
    turbo: false,
    electric: true,
    transmission: 'automatic',
    pops: 0,
    idle: 800,
  },
  // Kart : monocylindre deux temps, un allumage par tour, aucun turbo, aucune
  // pétarade, aucun bruit de boîte. Le pilote entend le moteur et les pneus.
  kart: {
    layout: 'singleTwoStroke',
    cylinders: 1,
    pulsesPerRev: 1,
    turbo: false,
    transmission: 'none',
    pops: 0,
    idle: 2000,
    noTurbo: true,
    noPops: true,
  },
};

/** Réglage d'atelier qui change le son. Les autres pièces n'y touchent pas. */
export interface CarSoundSetup {
  engine: number;
  exhaust: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Construit la voix de la voiture avec son réglage d'atelier. Une ligne
 * libérée ouvre les pétarades ; un Stage 3 peut ajouter un turbo à une
 * atmosphérique, sauf au kart, verrouillé.
 */
export function carSoundTune(
  id: CarId,
  redline: number,
  setup: CarSoundSetup,
): EngineTune {
  const profile = CAR_SOUNDS[id];
  const stage = Math.round(clamp(setup.engine, 0, 3));
  const exhaustLevel = Math.round(clamp(setup.exhaust, 0, 2));
  const addTurbo = stage >= 3 && !profile.turbo && !profile.supercharger && !profile.noTurbo;
  const pops =
    profile.noPops || profile.pops <= 0
      ? 0
      : clamp(profile.pops * (0.8 + exhaustLevel * 0.12) * (1 + stage * 0.05), 0, 1);
  return {
    redline,
    cylinders: profile.cylinders,
    pulsesPerRev: profile.pulsesPerRev,
    turbo: profile.noTurbo ? false : profile.turbo || addTurbo,
    supercharger: Boolean(profile.supercharger) && !profile.noTurbo,
    electric: Boolean(profile.electric),
    exhaustLevel,
    engineLevel: stage,
    transmission: profile.transmission,
    pops,
    dsg: profile.dsg ?? 0,
    idle: profile.idle,
    voice: { ...ENGINE_VOICES[profile.layout], ...VOICE_TWEAKS[id] },
    samples: ENGINE_SAMPLE_PROFILES[id],
  };
}

/** La moto : un gros monocylindre quatre temps, quickshifter, sans turbo. */
export function bikeSoundTune(redline: number): EngineTune {
  return {
    redline,
    cylinders: 1,
    pulsesPerRev: 0.5,
    turbo: false,
    exhaustLevel: 1,
    engineLevel: 0,
    transmission: 'quickshift',
    pops: 0.35,
    idle: 1400,
    voice: ENGINE_VOICES.singleFourStroke,
    samples: BIKE_SAMPLE_PROFILE,
  };
}
