/**
 * Banques de prises de moteur **réelles**, une prise par palier de régime.
 *
 * Chaque prise vient d'un enregistrement de voiture réelle publié sur
 * Wikimedia Commons (CC BY 3.0). Elle a été découpée à régime constant,
 * bouclée sur un nombre entier de cycles, fondue sur son raccord puis tournée
 * pour que toutes les prises d'une banque commencent sur la même phase du
 * fondamental. Sa hauteur réelle est mesurée : c'est cet ancrage, et non le
 * nom du fichier, qui règle la vitesse de lecture.
 *
 * L'Aventador est le cas qui a motivé ce changement. Il joue désormais huit
 * prises d'une vraie Aventador SVJ, de 950 à 8 000 tr/min. À 2 500 tr/min, le
 * fondu passe de la prise de 2 000 à celle de 3 000 : les deux sortent 250 Hz
 * et viennent du même moteur, donc le timbre glisse au lieu de sauter. La
 * prise de 1 000 de l'ancienne banque de simulation, qui faisait remonter
 * l'octave, n'existe plus.
 *
 * Les prises de kart et de moto restent les boucles de vinish.dev.
 *
 * La sonie de chaque prise est mesurée hors du sous-grave que le jeu coupe à
 * la lecture, puis corrigée : deux prises voisines du fondu doivent sortir au
 * même niveau perçu, pas seulement au même RMS. La table est produite par
 * `scripts/analyze-engine-audio.py`, qui vérifie aussi les raccords de boucle.
 *
 * Plusieurs enregistrements d'origine contenaient autre chose que le moteur :
 * une voix derrière la caméra, une portière, une autre voiture. Ces passages
 * n'étaient pas synchrones du cycle, donc ils restaient entiers dans le résidu
 * et s'entendaient une fois par boucle. `scripts/remove-foreign-sound.py` les
 * détecte sur cette mesure et les remplace par un passage continu de la même
 * prise, décalé de cycles entiers. Quand aucun donneur ne passe sans claquer,
 * la prise est coupée sur sa partie propre, en cycles entiers, avec un raccord
 * de boucle fondu : le V12 7 000 et le V8 6 000 ont ainsi perdu leur fin.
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
  i6: { pulses: 3, rpms: [850, 2000, 3000, 4000, 5000, 6000, 7000] },
  // La prise de RX-7 à 6 000 tournait sur 0,14 s, soit un motif de 7 Hz : un
  // motif aussi court s'entend comme une boucle, pas comme un moteur. Elle est
  // écartée ; à 6 000 tr/min, les prises de 5 000 et 7 000 se recouvrent, et
  // deux prises voisines n'ont pas la même durée de boucle.
  rotary: { pulses: 2, rpms: [2000, 3000, 4000, 5000, 7000, 8000] },
  i4civic: { pulses: 2, rpms: [800, 2000, 3000, 4000, 5000, 6000] },
  i4na: { pulses: 2, rpms: [2000, 3000, 4000, 5000, 6000, 7000, 8000] },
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
    bankFiles[`${bank}_${rpm}`] = `audio/engines/${bank}-${rpm}.ogg`;
  }
}

export const ENGINE_SAMPLE_FILES = {
  ...bankFiles,
  kart: 'audio/engines/kart_engine_loop.ogg',
  bikeIdle: 'audio/engines/motorbike_idle_loop.ogg',
  bikeRev: 'audio/engines/motorbike_rev_loop.ogg',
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
    950: 961.0,
    2000: 2009.9,
    3000: 2991.9,
    4000: 4007.2,
    5000: 5002.3,
    6000: 6012.9,
    7000: 7002.5,
    8000: 8012.7,
  },
  flat6: {
    2000: 2022.1,
    3000: 3052.5,
    4000: 3987.0,
    5000: 4998.9,
    6000: 6014.2,
    7000: 6993.2,
    8000: 8002.6,
  },
  v8: {
    900: 898.3,
    2000: 1963.2,
    3000: 2972.6,
    4000: 3984.5,
    5000: 4983.1,
    6000: 5986.8,
  },
  i6: {
    850: 846.2,
    2000: 2006.1,
    3000: 2993.6,
    4000: 3976.1,
    5000: 4996.4,
    6000: 5975.5,
    7000: 7010.1,
  },
  rotary: {
    2000: 2112.1,
    3000: 3048.3,
    4000: 4070.3,
    5000: 5063.2,
    7000: 6892.7,
    8000: 7965.2,
  },
  i4civic: {
    800: 753.2,
    2000: 2042.7,
    3000: 2951.1,
    4000: 3971.9,
    5000: 4947.2,
    6000: 5933.8,
  },
  i4na: {
    2000: 2056.6,
    3000: 2992.8,
    4000: 3997.1,
    5000: 5022.9,
    6000: 6027.2,
    7000: 7050.4,
    8000: 7974.0,
  },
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
 * que le jeu coupe — arrivait 8 dB sous la prise sportive, et la prise V12
 * 5 000 sortait 2 dB au-dessus de ses voisines. La correction s'applique au
 * gain de chaque prise, après la normalisation RMS ; le fondu garde sa
 * puissance constante.
 */
export const ENGINE_SAMPLE_LOUDNESS_TRIMS: Readonly<Record<EngineSampleId, number>> = {
  flat6_2000: 0.826,
  flat6_3000: 0.886,
  flat6_4000: 1.052,
  flat6_5000: 0.955,
  flat6_6000: 1.000,
  flat6_7000: 1.029,
  flat6_8000: 0.917,
  i4civic_2000: 1.219,
  i4civic_3000: 1.145,
  i4civic_4000: 1.028,
  i4civic_5000: 1.113,
  i4civic_6000: 1.042,
  i4civic_800: 1.183,
  i4na_2000: 1.038,
  i4na_3000: 1.102,
  i4na_4000: 1.009,
  i4na_5000: 0.900,
  i4na_6000: 0.901,
  i4na_7000: 0.990,
  i4na_8000: 0.983,
  i6_2000: 1.010,
  i6_3000: 0.984,
  i6_4000: 1.003,
  i6_5000: 0.994,
  i6_6000: 0.989,
  i6_7000: 0.979,
  i6_850: 1.000,
  kart: 1.043,
  bikeIdle: 1.263,
  bikeRev: 0.989,
  rotary_2000: 0.889,
  rotary_3000: 0.918,
  rotary_4000: 1.008,
  rotary_5000: 1.009,
  rotary_7000: 0.965,
  rotary_8000: 1.045,
  v12_2000: 0.946,
  v12_3000: 0.875,
  v12_4000: 0.923,
  v12_5000: 0.757,
  v12_6000: 0.878,
  v12_7000: 0.913,
  v12_8000: 0.877,
  v12_950: 1.060,
  v8_2000: 1.061,
  v8_3000: 1.043,
  v8_4000: 0.968,
  v8_5000: 1.017,
  v8_6000: 1.090,
  v8_900: 1.270,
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

const F1_RPMS = [3000, 4000, 5000, 6000, 7000, 8000] as const;

/**
 * Le choix de la banque par voiture.
 *
 * - V12 : Aventador et Apollo sur la banque d'une Aventador SVJ réelle ;
 *   l'Apollo est 4 % plus haut.
 * - V8 : RS7 sur un vrai V8 bi-turbo de RS6, Ford GT sur la même banque un
 *   peu plus bas ; la synthèse ajoute le compresseur du Ford.
 * - Six : Supra et R34 sur la banque d'un RB26 réel ; le flat-6 de la 911 et
 *   le V6 de la F1 prennent la banque d'une 911 GT3 RS.
 * - Quatre : FK8, i20 N et Yaris sur la Civic Type R ; Trueno et CR-Z sur la
 *   banque atmosphérique MX-5 / S2000.
 * - Rotatif : RX-7 et RX-7 Veilside sur une vraie RX-7 birotor.
 * - Kart : une seule boucle deux temps, aucun fondu.
 */
export const ENGINE_SAMPLE_PROFILES: Record<CarId, EngineSampleProfile> = {
  aventador: bankProfile('v12'),
  apollo: bankProfile('v12', { rateBias: 1.04 }),
  rs7: bankProfile('v8'),
  gt40: bankProfile('v8', { rateBias: 0.98 }),
  '911': bankProfile('flat6'),
  supra: bankProfile('i6', { rateBias: 0.99 }),
  r34: bankProfile('i6'),
  rx7: bankProfile('rotary'),
  rx7veilside: bankProfile('rotary', { rateBias: 1.05 }),
  i20n: bankProfile('i4civic', { rateBias: 0.98 }),
  fk8: bankProfile('i4civic'),
  yaris: bankProfile('i4civic', { rateBias: 0.76 }),
  trueno: bankProfile('i4na'),
  crz: bankProfile('i4na', { trims: { 2000: 0.72, 3000: 0.82 } }),
  f1: bankProfile('flat6', { rpms: F1_RPMS }),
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
