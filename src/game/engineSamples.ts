/**
 * Banques de prises de moteur **réelles**, une prise par palier de régime.
 *
 * Chaque prise est découpée dans un passage réellement tenu à régime constant,
 * écouté et mesuré un par un : les sources contenant de la musique, des voix,
 * une montée en régime, un coup de gaz ou un changement de vitesse sont jetées
 * (voir CREDITS.md). Les sources viennent de Wikimedia Commons (CC BY 3.0) et
 * de Freesound (CC0 ou attribution). Chaque prise est recousue à partir de
 * morceaux stables recalés en hauteur, égalisés en niveau, bouclée par repli
 * continu sans claquement puis tournée pour que toutes les prises d'une banque
 * commencent sur la même phase du fondamental. Sa hauteur réelle est mesurée :
 * c'est cet ancrage, et non le nom du fichier, qui règle la vitesse de lecture.
 *
 * Dix banques couvrent le V12 (Murciélago pour l'Aventador et l'Apollo), le
 * flat-6 (911 GT3 RS), le V8 (M3 GTR pour la RS7), le V8 compressé de la Ford
 * GT40 (Mustang Mach 1), le six en ligne (BMW M Coupé pour la Supra et la R34),
 * le birotor (RX-7), trois familles de quatre-cylindres (Kona pour la Civic, la
 * i20 N et la Yaris ; MX-5 pour la Trueno ; Civic Type R FL5 pour la CR-Z)
 * et le V10 atmosphérique (Audi R8 et Huracán Performante pour la F1). Chaque
 * prise dure 2,0 à 3,4 s : au ralenti comme en charge, le motif met plusieurs
 * secondes avant de revenir.
 *
 * Les prises de kart et de moto restent les boucles de vinish.dev.
 *
 * Format : MP3 mono 44,1 kHz, décodable par tous les navigateurs (iOS compris).
 * Seule la banque de la voiture active est chargée ; le jeu ne joue jamais
 * plus de deux prises à la fois.
 *
 * La sonie de chaque prise est mesurée hors du sous-grave que le jeu coupe à
 * la lecture, puis corrigée : deux prises voisines du fondu doivent sortir au
 * même niveau perçu, pas seulement au même RMS. La table est produite par
 * `scripts/analyze-engine-audio.py`.
 *
 * Ce fichier ne touche pas au Web Audio : uniquement des nombres, pour que les
 * tests vérifient la répartition sans navigateur.
 */
import type { CarId } from './cars.ts';

/** Une banque = une architecture, avec ses prises et ses allumages par tour. */
export const ENGINE_BANKS = {
  v12: { pulses: 6, rpms: [950, 2000, 3000, 4000, 5000, 6000, 7000, 8000] },
  flat6: { pulses: 3, rpms: [2000, 3000, 4000, 5000, 6000, 7000, 8000] },
  v8: { pulses: 4, rpms: [900, 2000, 3000, 4000, 5000, 6000] },
  // V8 5,4 L à compresseur de la Ford GT40 : quatre allumages par tour.
  v8gt: { pulses: 4, rpms: [900, 2000, 3000, 4000, 5000, 6000] },
  i6: { pulses: 3, rpms: [850, 2000, 3000, 4000, 5000, 6000, 7000] },
  rotary: { pulses: 2, rpms: [2000, 3000, 4000, 5000, 7000, 8000] },
  i4civic: { pulses: 2, rpms: [800, 2000, 3000, 4000, 5000, 6000] },
  i4na: { pulses: 2, rpms: [2000, 3000, 4000, 5000, 6000, 7000, 8000] },
  // Quatre cylindres atmosphérique K24 de la CR-Z : deux allumages par tour.
  k24: { pulses: 2, rpms: [800, 2000, 3000, 4000, 5000, 6000] },
  // V10 atmosphérique de la Lamborghini Huracán Performante (banque F1) : cinq allumages par tour.
  v10: { pulses: 5, rpms: [2500, 3000, 4000, 5000, 6000, 7000, 8000, 9000] },
} as const;

export type EngineBankId = keyof typeof ENGINE_BANKS;

/** Toutes les prises : une par banque et par palier, plus le kart et la moto. */
export type EngineSampleId =
  | {
      [B in EngineBankId]: `${B}_${(typeof ENGINE_BANKS)[B]['rpms'][number]}`;
    }[EngineBankId]
  | 'kart'
  | 'bikeIdle'
  | 'bikeRev';

const BANK_IDS = Object.keys(ENGINE_BANKS) as EngineBankId[];

function bankSampleId(bank: EngineBankId, rpm: number): EngineSampleId {
  return `${bank}_${rpm}` as EngineSampleId;
}

/** Chemin public de chaque prise ; le chargement et les tests le lisent ici. */
const bankFiles: Record<string, string> = {};
for (const bank of BANK_IDS) {
  for (const rpm of ENGINE_BANKS[bank].rpms) {
    bankFiles[`${bank}_${rpm}`] = `audio/engines/${bank}-${rpm}.mp3`;
  }
}

export const ENGINE_SAMPLE_FILES = {
  ...bankFiles,
  kart: 'audio/engines/kart_engine_loop.mp3',
  bikeIdle: 'audio/engines/motorbike_idle_loop.mp3',
  bikeRev: 'audio/engines/motorbike_rev_loop.mp3',
} as Record<EngineSampleId, string>;

/**
 * Régime réel mesuré sur le fondamental d'allumage de chaque prise. Le nom du
 * fichier reste le palier de la banque (2 000, 3 000…), mais une prise peut
 * être un peu haute ou basse : le jeu la lit à `régime demandé / ancrage`,
 * donc elle allume toujours à la fréquence voulue. Deux prises voisines du
 * fondu sortent alors exactement le même régime, sans battement.
 */
const MEASURED_BANK_RPM: Readonly<Record<EngineBankId, Readonly<Record<number, number>>>> = {
  v12: {
    950: 946.8,
    2000: 1999.5,
    3000: 3000.1,
    4000: 4001.1,
    5000: 5008.8,
    6000: 6008.5,
    7000: 6998.6,
    8000: 8008.9,
  },
  flat6: {
    2000: 2005.8,
    3000: 3009.8,
    4000: 3999.9,
    5000: 4988.7,
    6000: 5986.1,
    7000: 6985.1,
    8000: 7998.7,
  },
  v8: {
    900: 896.0,
    2000: 1997.7,
    3000: 3001.5,
    4000: 3995.9,
    5000: 4997.7,
    6000: 5995.8,
  },
  v8gt: {
    900: 899.7,
    2000: 2008.5,
    3000: 3008.3,
    4000: 4007.2,
    5000: 5007.0,
    6000: 6003.2,
  },
  i6: {
    850: 851.0,
    2000: 1998.4,
    3000: 2997.2,
    4000: 3998.4,
    5000: 4998.9,
    6000: 5997.5,
    7000: 6999.1,
  },
  rotary: {
    2000: 2000.2,
    3000: 2998.1,
    4000: 3997.4,
    5000: 4999.1,
    7000: 6997.9,
    8000: 7993.9,
  },
  i4civic: {
    800: 800.1,
    2000: 1998.8,
    3000: 3000.3,
    4000: 3999.9,
    5000: 5000.2,
    6000: 5998.7,
  },
  i4na: {
    2000: 2003.3,
    3000: 2999.0,
    4000: 4009.0,
    5000: 4998.1,
    6000: 6001.6,
    7000: 7002.3,
    8000: 8004.2,
  },
  k24: {
    800: 800.1,
    2000: 2011.5,
    3000: 3007.9,
    4000: 4006.7,
    5000: 5005.0,
    6000: 6011.7,
  },
  v10: {
    2500: 2506.8,
    3000: 3007.5,
    4000: 4009.4,
    5000: 5008.5,
    6000: 6009.3,
    7000: 7000.5,
    8000: 8002.7,
    9000: 9004.9,
  }
};


/** Le kart et la moto gardent leur régime mesuré sur le fondamental. */
const MEASURED_RPM: Partial<Record<EngineSampleId, number>> = {
  kart: 7740,
  bikeIdle: 1050,
  bikeRev: 10458,
};

const anchors = {} as Record<EngineSampleId, number>;
for (const bank of BANK_IDS) {
  for (const rpm of ENGINE_BANKS[bank].rpms) {
    const id = bankSampleId(bank, rpm);
    anchors[id] = MEASURED_RPM[id] ?? MEASURED_BANK_RPM[bank][rpm] ?? rpm;
  }
}
anchors.kart = MEASURED_RPM.kart ?? 7740;
anchors.bikeIdle = MEASURED_RPM.bikeIdle ?? 1050;
anchors.bikeRev = MEASURED_RPM.bikeRev ?? 10458;

export const ENGINE_SAMPLE_ANCHORS: Readonly<Record<EngineSampleId, number>> = anchors;

/** Allumages par tour de la prise, pour vérifier l'architecture. */
const pulses = {} as Record<EngineSampleId, number>;
for (const bank of BANK_IDS) {
  for (const rpm of ENGINE_BANKS[bank].rpms) {
    pulses[bankSampleId(bank, rpm)] = ENGINE_BANKS[bank].pulses;
  }
}
pulses.kart = 1;
pulses.bikeIdle = 1;
pulses.bikeRev = 2;

export const ENGINE_SAMPLE_PULSES: Readonly<Record<EngineSampleId, number>> = pulses;

/**
 * Correction de sonie de chaque prise, mesurée par
 * `scripts/analyze-engine-audio.py` : LUFS (BS.1770) moins le RMS après le
 * passe-haut 30 Hz de la lecture, ramené à la médiane des prises.
 *
 * Sans elle, le ralenti moto — dont le RMS brut est gonflé par du sous-grave
 * que le jeu coupe — arrivait 8 dB sous la prise sportive, et les prises V8 et
 * V10 9 000 sortaient 2 à 3 dB au-dessus de leurs voisines. La correction s'applique au
 * gain de chaque prise, après la normalisation RMS ; le fondu garde sa
 * puissance constante. La Civic 2 000 garde +0,6 dB de marge au-dessus de la
 * mesure pour rester audible sur le haut-parleur d'un téléphone.
 */
export const ENGINE_SAMPLE_LOUDNESS_TRIMS: Readonly<Record<EngineSampleId, number>> = {
  flat6_2000: 0.844,
  flat6_3000: 0.808,
  flat6_4000: 0.974,
  flat6_5000: 0.924,
  flat6_6000: 0.882,
  flat6_7000: 0.846,
  flat6_8000: 0.827,
  i4civic_2000: 1.480,
  i4civic_3000: 1.242,
  i4civic_4000: 1.173,
  i4civic_5000: 1.148,
  i4civic_6000: 1.127,
  i4civic_800: 1.411,
  i4na_2000: 1.077,
  i4na_3000: 1.109,
  i4na_4000: 1.073,
  i4na_5000: 1.038,
  i4na_6000: 1.003,
  i4na_7000: 0.976,
  i4na_8000: 0.960,
  i6_2000: 1.212,
  i6_3000: 1.154,
  i6_4000: 1.123,
  i6_5000: 1.117,
  i6_6000: 1.103,
  i6_7000: 1.101,
  i6_850: 1.500,
  k24_2000: 1.235,
  k24_3000: 1.147,
  k24_4000: 1.112,
  k24_5000: 1.094,
  k24_6000: 1.108,
  k24_800: 0.987,
  kart: 1.163,
  bikeIdle: 1.408,
  bikeRev: 1.103,
  rotary_2000: 1.003,
  rotary_3000: 0.937,
  rotary_4000: 0.902,
  rotary_5000: 0.865,
  rotary_7000: 0.857,
  rotary_8000: 0.854,
  v10_2500: 1.004,
  v10_3000: 0.987,
  v10_4000: 0.973,
  v10_5000: 0.954,
  v10_6000: 0.947,
  v10_7000: 0.924,
  v10_8000: 0.901,
  v10_9000: 0.896,
  v12_2000: 1.031,
  v12_3000: 1.000,
  v12_4000: 0.972,
  v12_5000: 0.939,
  v12_6000: 0.907,
  v12_7000: 0.875,
  v12_8000: 0.835,
  v12_950: 1.103,
  v8_2000: 1.001,
  v8_3000: 0.933,
  v8_4000: 0.892,
  v8_5000: 0.868,
  v8_6000: 0.849,
  v8_900: 1.351,
  v8gt_2000: 1.109,
  v8gt_3000: 1.073,
  v8gt_4000: 1.031,
  v8gt_5000: 0.994,
  v8gt_6000: 0.960,
  v8gt_900: 1.244,
};


export interface EngineSampleLayer {
  sample: EngineSampleId;
  /**
   * Poids de la prise dans le fondu. Il ne change pas son niveau seul : les
   * deux prises du fondu sont normalisées ensemble pour garder une puissance
   * constante.
   */
  trim?: number;
}

export interface EngineSampleProfile {
  /**
   * Décalage global de hauteur, appliqué à toutes les prises de la voiture.
   * Il sert à distinguer deux modèles qui partagent le même bloc (Aventador et
   * Apollo), ou à ramener une banque de quatre cylindres sur un trois temps.
   */
  rateBias?: number;
  layers: EngineSampleLayer[];
}

export interface EngineSampleVoice {
  sample: EngineSampleId;
  /** Niveau dans le mélange, 0..1 (puissance normalisée). */
  gain: number;
  /** Vitesse de lecture, déjà corrigée du régime et de la prise. */
  rate: number;
}

interface BankProfileOptions {
  rateBias?: number;
  rpms?: readonly number[];
  trims?: Partial<Record<number, number>>;
}

/**
 * Construit un profil à partir d'une banque. Par défaut, toutes les prises de
 * la banque sont gardées : plus il y en a, plus le fondu est court et moins la
 * vitesse de lecture s'éloigne de 1.
 */
function bankProfile(bank: EngineBankId, options: BankProfileOptions = {}): EngineSampleProfile {
  const { rateBias = 1, rpms = ENGINE_BANKS[bank].rpms, trims = {} } = options;
  return {
    rateBias,
    layers: rpms.map((rpm) => {
      const sample = bankSampleId(bank, rpm);
      const trim = trims[rpm];
      return trim === undefined ? { sample } : { sample, trim };
    }),
  };
}

/**
 * Le choix de la banque par voiture.
 *
 * - V12 : Aventador et Apollo sur la banque du Murciélago V12 ; l'Apollo est
 *   4 % plus haut.
 * - V8 : RS7 sur la banque BMW M3 GTR (ralenti Maserati) ; Ford GT sur la
 *   banque de la Ford GT40 à compresseur (Mustang Mach 1 et ralenti Galaxie).
 *   La synthèse ajoute le souffle du compresseur du Ford.
 * - Six : Supra et R34 sur une banque de BMW M Coupé six en ligne, enregistrée
 *   sans musique ni voix ; les vidéos R34 et Supra d'origine en contenaient et
 *   ont été jetées. Le flat-6 de la 911 prend la banque d'une 911 GT3 RS.
 * - Quatre : FK8, i20 N et Yaris sur la banque Hyundai Kona (ralenti arrêt
 *   moteur) ; Trueno sur la banque MX-5 ; CR-Z sur la banque Civic Type R FL5
 *   Tomei (ralenti Peugeot).
 * - V10 : F1 sur la banque Audi R8 et Huracán Performante (V10 atmosphérique),
 *   faute de paliers stables dans l'enregistrement Red Bull-Cosworth.
 * - Rotatif : RX-7 et RX-7 Veilside sur la banque RX-7 birotor.
 * - Kart : une seule boucle deux temps, aucun fondu.
 */
export const ENGINE_SAMPLE_PROFILES: Record<CarId, EngineSampleProfile> = {
  aventador: bankProfile('v12'),
  apollo: bankProfile('v12', { rateBias: 1.04 }),
  rs7: bankProfile('v8'),
  gt40: bankProfile('v8gt'),
  '911': bankProfile('flat6'),
  supra: bankProfile('i6', { rateBias: 0.99 }),
  r34: bankProfile('i6'),
  rx7: bankProfile('rotary'),
  // La RX-7 orange (Veilside) est un peu plus grave que la RX-7 : à 1,05 elle
  // criait comme une souris.
  rx7veilside: bankProfile('rotary', { rateBias: 0.96 }),
  i20n: bankProfile('i4civic', { rateBias: 0.98 }),
  fk8: bankProfile('i4civic'),
  yaris: bankProfile('i4civic', { rateBias: 0.76 }),
  trueno: bankProfile('i4na'),
  crz: bankProfile('k24'),
  f1: bankProfile('v10'),
  kart: { layers: [{ sample: 'kart' }] },
};

/**
 * La moto : ralenti de twin, puis la prise sportive. Les deux boucles n'ont pas
 * le même nombre d'allumages ; elles se recouvrent au régime de croisière comme
 * avant, faute de banque monocylindre.
 */
export const BIKE_SAMPLE_PROFILE: EngineSampleProfile = {
  layers: [{ sample: 'bikeIdle' }, { sample: 'bikeRev' }],
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Amplitude du glissement du fondu, en fraction de l'intervalle des prises. */
const DRIFT_SPAN = 0.22;

/**
 * Poids d'une prise selon sa vitesse de lecture. Il vaut 1 dans la plage
 * utile et s'éteint sur les 0,05 ou 0,2 derniers points de vitesse, pour que
 * l'entrée ou la sortie d'une prise ne fasse jamais de marche de niveau.
 */
function rateWeight(rate: number): number {
  if (rate < 0.2 || rate > 2.6) return 0;
  if (rate < 0.25) return (rate - 0.2) / 0.05;
  if (rate > 2.4) return (2.6 - rate) / 0.2;
  return 1;
}

/**
 * Mélange à jouer pour un régime donné : la prise juste en dessous, celle juste
 * au-dessus, leur niveau et leur vitesse de lecture.
 *
 * Les deux prises sont choisies par leurs ancrages réels, pas par une fenêtre
 * fixe. Tant que le régime monte, le fondu se déplace sans trou ; sous la
 * première prise ou au-dessus de la dernière, une seule prise porte le son.
 * `available` écarte une prise qui n'a pas encore été décodée : la
 * normalisation se fait sur ce qui reste, pour que le moteur ne baisse pas de
 * volume pendant le téléchargement.
 */
export function engineSampleMix(
  profile: EngineSampleProfile,
  rpm: number,
  available?: ReadonlySet<EngineSampleId>,
  /** Décalage lento du fondu, -1..1 (voir `DRIFT_SPAN`). */
  drift = 0,
): EngineSampleVoice[] {
  const bias = profile.rateBias ?? 1;
  // Une prise trop loin du régime ne doit pas être étirée jusqu'à mentir :
  // au-delà de 2,6× ou sous 0,2×, c'est la synthèse qui reprend. Le poids
  // s'éteint progressivement avant ces bornes : sans lui, la moto perdait sa
  // prise de ralenti d'un seul coup à 2 730 tr/min, au milieu de la montée.
  const layers = profile.layers.flatMap((layer) => {
    if (available && !available.has(layer.sample)) return [];
    const anchor = Math.max(1, ENGINE_SAMPLE_ANCHORS[layer.sample]);
    const rawRate = (rpm / anchor) * bias;
    const weight = rateWeight(rawRate);
    if (weight <= 0) return [];
    return [{ layer, rate: clamp(rawRate, 0.2, 2.6), weight }];
  });
  if (layers.length === 0) return [];

  const sorted = layers.sort(
    (a, b) => ENGINE_SAMPLE_ANCHORS[a.layer.sample] - ENGINE_SAMPLE_ANCHORS[b.layer.sample],
  );
  const voice = (entry: (typeof sorted)[number], gain: number): EngineSampleVoice => ({
    sample: entry.layer.sample,
    gain,
    // La borne basse laisse le kart jouer son ralenti à sa vraie hauteur ; la
    // borne haute empêche une prise de hurler si le régime dépasse sa banque.
    rate: entry.rate,
  });

  if (sorted.length === 1) return [voice(sorted[0], sorted[0].weight)];

  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (rpm <= ENGINE_SAMPLE_ANCHORS[first.layer.sample]) {
    return [voice(first, first.weight)];
  }
  if (rpm >= ENGINE_SAMPLE_ANCHORS[last.layer.sample]) {
    return [voice(last, last.weight)];
  }

  let index = 0;
  while (
    index < sorted.length - 1 &&
    ENGINE_SAMPLE_ANCHORS[sorted[index + 1].layer.sample] <= rpm
  ) {
    index++;
  }
  const lower = sorted[index];
  const upper = sorted[index + 1];
  const lowAnchor = ENGINE_SAMPLE_ANCHORS[lower.layer.sample];
  const highAnchor = ENGINE_SAMPLE_ANCHORS[upper.layer.sample];
  // Fondu sur l'échelle logarithmique : un palier de 2 000 à 3 000 tr/min ne
  // pèse pas comme un palier de 7 000 à 8 000.
  const t = clamp(
    Math.log(rpm / lowAnchor) / Math.max(1e-6, Math.log(highAnchor / lowAnchor)),
    0,
    1,
  );
  // Le fondu glisse lentement autour du régime : à régime constant, la part
  // des deux prises monte et descend. Deux enregistrements n'ont pas la même
  // durée de boucle, donc le mélange ne se répète pas au rythme d'une seule.
  const shifted = clamp(t + clamp(drift, -1, 1) * DRIFT_SPAN, 0, 1);
  const smooth = shifted * shifted * (3 - 2 * shifted);
  const lowTrim = (lower.layer.trim ?? 1) * lower.weight;
  const highTrim = (upper.layer.trim ?? 1) * upper.weight;
  let lowGain = Math.cos((smooth * Math.PI) / 2) * lowTrim;
  let highGain = Math.sin((smooth * Math.PI) / 2) * highTrim;
  // Puissance constante : deux prises non corrélées qui se croisent gardent le
  // même niveau. Une somme normalisée à 1 ferait un creux de 3 dB au milieu.
  const power = Math.hypot(lowGain, highGain);
  if (power > 0) {
    lowGain /= power;
    highGain /= power;
  }

  return [voice(lower, lowGain), voice(upper, highGain)].filter((item) => item.gain > 1e-4);
}
