/**
 * Voix acoustiques par architecture moteur. Ce fichier ne touche pas au Web
 * Audio : il ne contient que des nombres, pour que les tests puissent vérifier
 * qu'un V12 ne sonne pas comme un quatre-cylindres.
 *
 * `pulsesPerRev` est le nombre d'allumages par tour de vilebrequin :
 *  - 6 pour un V12,
 *  - 5 pour un V10,
 *  - 4 pour un V8,
 *  - 3 pour un six en ligne ou un flat-6,
 *  - 2 pour un quatre, un birotor ou un V8 à plat,
 *  - 1,5 pour un trois cylindres,
 *  - 1 pour un monocylindre deux temps,
 *  - 0,5 pour un monocylindre quatre temps.
 *
 * C'est cette fréquence qui donne le rythme de base ; les boucles de moteur
 * choisies dans `engineSamples.ts` lui donnent le grain. La synthèse reste
 * sous les boucles et sert de filet quand aucune ne couvre le régime.
 */

export type EngineLayout =
  | 'v12'
  | 'v10'
  | 'v8Cross'
  | 'v8Supercharged'
  | 'flatSix'
  | 'inlineSix'
  | 'inlineFour'
  | 'inlineThree'
  | 'rotary'
  | 'singleFourStroke'
  | 'singleTwoStroke'
  | 'v6Turbo';

/** Type de boîte : décide du bruit de passage, pas de la voix du moteur. */
export type Transmission = 'dsg' | 'manual' | 'sequential' | 'quickshift' | 'automatic' | 'none';

/** Bruit de passage de rapport, testable sans contexte audio. */
export type ShiftVoice = 'dsg' | 'bark' | 'thump' | 'none';

/**
 * Une boîte à double embrayage fait le « fart », une boîte séquentielle claque,
 * une manuelle fait juste un petit coup d'allumage, et un kart ne fait rien.
 */
export function shiftVoice(transmission: Transmission | undefined, dsg = 0): ShiftVoice {
  if (transmission === 'dsg' && dsg > 0) return 'dsg';
  if (transmission === 'sequential' || transmission === 'quickshift') return 'bark';
  if (transmission === 'manual') return 'thump';
  return 'none';
}

export interface EngineVoice {
  /** Harmoniques de la nappe principale. */
  harmonics: number;
  /** Pente des harmoniques : plus haut = plus doux. */
  rolloff: number;
  /** Poids des harmoniques paires : c'est ce qui rend un V8 grave. */
  evenWeight: number;
  /** Gain de la couche « arête », plus brillante. */
  edge: number;
  edgeHarmonics: number;
  /** Gain du demi-ordre, sous la fréquence d'allumage. */
  sub: number;
  /** Profondeur du battement d'idle. */
  lope: number;
  /** Le battement suit la fréquence d'allumage fois ce ratio. */
  lopeRatio: number;
  /** Bruit mécanique (culbuteurs, chaîne, distribution). */
  mech: number;
  mechHz: number;
  mechQ: number;
  /** Résonance d'admission. */
  intakeHz: number;
  intakeSpan: number;
  intakeQ: number;
  /** Résonance d'échappement, qui suit la fréquence d'allumage. */
  exhaustHz: number;
  exhaustTrack: number;
  exhaustQ: number;
  /** Saturation de l'échappement, 0..1. */
  drive: number;
  /** Filtre du bloc : base et course avec le régime. */
  filterBase: number;
  filterSpan: number;
}

export const ENGINE_VOICES: Record<EngineLayout, EngineVoice> = {
  // Douze cylindres : six allumages par tour, beaucoup d'harmoniques, un cri
  // qui monte très haut sans jamais devenir un bourdon.
  v12: {
    harmonics: 20,
    rolloff: 0.95,
    evenWeight: 0.9,
    edge: 0.26,
    edgeHarmonics: 30,
    sub: 0.22,
    lope: 0.01,
    lopeRatio: 0.5,
    mech: 0.01,
    mechHz: 2600,
    mechQ: 1.6,
    intakeHz: 1250,
    intakeSpan: 1800,
    intakeQ: 1,
    exhaustHz: 280,
    exhaustTrack: 1.05,
    exhaustQ: 0.75,
    drive: 0.3,
    filterBase: 950,
    filterSpan: 4300,
  },
  // V10 atmosphérique d'ancienne Formule 1 : cinq allumages par tour, une
  // nappe très riche qui monte haut sans jamais s'épaissir. C'est le cri du
  // moteur de la McLaren, à la place du V6 turbo.
  v10: {
    harmonics: 22,
    rolloff: 0.88,
    evenWeight: 0.86,
    edge: 0.34,
    edgeHarmonics: 34,
    sub: 0.18,
    lope: 0.008,
    lopeRatio: 0.5,
    mech: 0.01,
    mechHz: 3200,
    mechQ: 1.9,
    intakeHz: 1700,
    intakeSpan: 2300,
    intakeQ: 1.25,
    exhaustHz: 330,
    exhaustTrack: 1.25,
    exhaustQ: 0.85,
    drive: 0.3,
    filterBase: 1300,
    filterSpan: 5600,
  },
  // V8 américain à vilebrequin croisé : quatre allumages par tour, un grave
  // épais et un battement de demi-ordre qui fait le « burble ».
  v8Cross: {
    harmonics: 14,
    rolloff: 1.25,
    evenWeight: 0.55,
    edge: 0.2,
    edgeHarmonics: 24,
    sub: 0.46,
    lope: 0.045,
    lopeRatio: 0.25,
    mech: 0.012,
    mechHz: 1500,
    mechQ: 1.3,
    intakeHz: 720,
    intakeSpan: 900,
    intakeQ: 0.95,
    exhaustHz: 190,
    exhaustTrack: 1.05,
    exhaustQ: 1.15,
    drive: 0.6,
    filterBase: 650,
    filterSpan: 3000,
  },
  // Même ordre d'allumage, mais le compresseur volumétrique ajoute un sifflement
  // continu et un grave plus propre que le turbo.
  v8Supercharged: {
    harmonics: 16,
    rolloff: 1.15,
    evenWeight: 0.6,
    edge: 0.22,
    edgeHarmonics: 26,
    sub: 0.4,
    lope: 0.035,
    lopeRatio: 0.25,
    mech: 0.014,
    mechHz: 1700,
    mechQ: 1.4,
    intakeHz: 850,
    intakeSpan: 1000,
    intakeQ: 1,
    exhaustHz: 210,
    exhaustTrack: 1.05,
    exhaustQ: 1.1,
    drive: 0.65,
    filterBase: 700,
    filterSpan: 3200,
  },
  // Flat-6 : trois allumages par tour, un timbre métallique et une admission
  // qui siffle plus que celle d'un quatre.
  flatSix: {
    harmonics: 17,
    rolloff: 0.98,
    evenWeight: 0.78,
    edge: 0.28,
    edgeHarmonics: 28,
    sub: 0.24,
    lope: 0.02,
    lopeRatio: 0.5,
    mech: 0.016,
    mechHz: 2600,
    mechQ: 1.8,
    intakeHz: 1350,
    intakeSpan: 1600,
    intakeQ: 1.15,
    exhaustHz: 330,
    exhaustTrack: 1.1,
    exhaustQ: 0.9,
    drive: 0.34,
    filterBase: 1000,
    filterSpan: 4200,
  },
  // Six en ligne : trois allumages par tour, très lisse, avec une arête haute
  // qui donne le cri du 2JZ et du RB26.
  inlineSix: {
    harmonics: 19,
    rolloff: 0.92,
    evenWeight: 0.82,
    edge: 0.3,
    edgeHarmonics: 30,
    sub: 0.22,
    lope: 0.018,
    lopeRatio: 0.5,
    mech: 0.014,
    mechHz: 2800,
    mechQ: 1.9,
    intakeHz: 1150,
    intakeSpan: 1500,
    intakeQ: 1.1,
    exhaustHz: 250,
    exhaustTrack: 1.15,
    exhaustQ: 0.95,
    drive: 0.32,
    filterBase: 950,
    filterSpan: 4400,
  },
  // Quatre cylindres : deux allumages par tour. Le son le plus commun du jeu,
  // mais chaque version garde sa résonance d'admission et son échappement.
  inlineFour: {
    harmonics: 15,
    rolloff: 1.08,
    evenWeight: 0.7,
    edge: 0.22,
    edgeHarmonics: 26,
    sub: 0.3,
    lope: 0.02,
    lopeRatio: 0.5,
    mech: 0.013,
    mechHz: 2100,
    mechQ: 1.5,
    intakeHz: 1000,
    intakeSpan: 1300,
    intakeQ: 1,
    exhaustHz: 235,
    exhaustTrack: 1.15,
    exhaustQ: 1,
    drive: 0.45,
    filterBase: 800,
    filterSpan: 3800,
  },
  // Trois cylindres : 1,5 allumage par tour. Le décalage impair donne le
  // grondement typique de la GR Yaris, plus rugueux qu'un quatre.
  inlineThree: {
    harmonics: 13,
    rolloff: 1.18,
    evenWeight: 0.88,
    edge: 0.2,
    edgeHarmonics: 22,
    sub: 0.36,
    lope: 0.03,
    lopeRatio: 0.5,
    mech: 0.015,
    mechHz: 1800,
    mechQ: 1.4,
    intakeHz: 900,
    intakeSpan: 1200,
    intakeQ: 1.05,
    exhaustHz: 215,
    exhaustTrack: 1.1,
    exhaustQ: 1.05,
    drive: 0.5,
    filterBase: 750,
    filterSpan: 3500,
  },
  // Birotor : deux allumages par tour, mais une seule chambre par rotor. Le son
  // est plus lisse et plus aigu qu'un quatre, avec très peu de grave.
  rotary: {
    harmonics: 26,
    rolloff: 0.82,
    evenWeight: 0.9,
    edge: 0.38,
    edgeHarmonics: 34,
    sub: 0.1,
    lope: 0.008,
    lopeRatio: 0.5,
    mech: 0.02,
    mechHz: 3400,
    mechQ: 2.2,
    intakeHz: 1650,
    intakeSpan: 2000,
    intakeQ: 1.2,
    exhaustHz: 360,
    exhaustTrack: 1.25,
    exhaustQ: 1,
    drive: 0.2,
    filterBase: 1300,
    filterSpan: 5300,
  },
  // Monocylindre quatre temps : un allumage tous les deux tours. Le moteur
  // cogne, l'admission claque et le son reste très grave.
  singleFourStroke: {
    harmonics: 11,
    rolloff: 1.5,
    evenWeight: 0.6,
    edge: 0.16,
    edgeHarmonics: 18,
    sub: 0.55,
    lope: 0.06,
    lopeRatio: 0.5,
    mech: 0.02,
    mechHz: 1200,
    mechQ: 1.2,
    intakeHz: 700,
    intakeSpan: 900,
    intakeQ: 0.9,
    exhaustHz: 160,
    exhaustTrack: 1,
    exhaustQ: 1.2,
    drive: 0.55,
    filterBase: 500,
    filterSpan: 2700,
  },
  // Monocylindre deux temps : un allumage par tour, très aigu, avec une pointe
  // d'échappement qui sonne comme une lame.
  singleTwoStroke: {
    harmonics: 22,
    rolloff: 0.85,
    evenWeight: 0.5,
    edge: 0.42,
    edgeHarmonics: 32,
    sub: 0.14,
    lope: 0.015,
    lopeRatio: 0.5,
    mech: 0.008,
    mechHz: 3600,
    mechQ: 2.5,
    intakeHz: 1700,
    intakeSpan: 2200,
    intakeQ: 1.3,
    exhaustHz: 390,
    exhaustTrack: 1.3,
    exhaustQ: 0.9,
    drive: 0.22,
    filterBase: 1500,
    filterSpan: 6000,
  },
  // V6 turbo hybride : trois allumages par tour, beaucoup de souffle et un
  // moteur électrique qui siffle sous la charge.
  v6Turbo: {
    harmonics: 18,
    rolloff: 1,
    evenWeight: 0.68,
    edge: 0.3,
    edgeHarmonics: 28,
    sub: 0.25,
    lope: 0.02,
    lopeRatio: 0.5,
    mech: 0.012,
    mechHz: 3000,
    mechQ: 2,
    intakeHz: 1300,
    intakeSpan: 1700,
    intakeQ: 1.2,
    exhaustHz: 270,
    exhaustTrack: 1.2,
    exhaustQ: 0.95,
    drive: 0.35,
    filterBase: 1100,
    filterSpan: 4800,
  },
};

/** Fréquence d'allumage en hertz, la base du timbre. */
export function firingFrequency(rpm: number, pulsesPerRev: number): number {
  return Math.max(8, (Math.max(0, rpm) / 60) * Math.max(0.5, pulsesPerRev));
}
