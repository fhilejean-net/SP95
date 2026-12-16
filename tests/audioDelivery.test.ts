import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { CAR_SOUNDS } from '../src/game/carSound.ts';
import type { CarId } from '../src/game/cars.ts';
import {
  ENGINE_BANKS,
  ENGINE_SAMPLE_ANCHORS,
  ENGINE_SAMPLE_FILES,
  ENGINE_SAMPLE_LOUDNESS_TRIMS,
  ENGINE_SAMPLE_PROFILES,
  ENGINE_SAMPLE_PULSES,
  type EngineSampleId,
} from '../src/game/engineSamples.ts';

/**
 * Test de livraison du son moteur.
 *
 * 1. Tous les fichiers moteur doivent être des MP3 MPEG-1 Layer III mono
 *    44,1 kHz, avec des trames valides jusqu'au dernier octet : c'est le format
 *    que tous les téléphones décodent, iOS compris.
 * 2. Pour chaque voiture, une montée en régime 1 000 → 8 000 tr/min est
 *    simulée avec le fondu et l'alignement de phase du jeu. La fondamentale
 *    d'allumage mesurée doit suivre le régime sans erreur ni saut, et aucun
 *    raccord de boucle ne doit claquer ou trouer le niveau. Un échec ici fait
 *    échouer `npm test`, donc la livraison.
 */

const SAMPLE_RATES = [44100, 48000, 32000];
const BITRATES_MPEG1_L3 = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];

function inspectMp3Frames(bytes: Uint8Array): {
  frames: number;
  sampleRates: Set<number>;
  channels: Set<number>;
  versions: Set<number>;
  layers: Set<number>;
  consumed: number;
} {
  let i = 0;
  if (bytes.length > 10 && String.fromCharCode(...bytes.subarray(0, 3)) === 'ID3') {
    const size =
      ((bytes[6] & 127) << 21) |
      ((bytes[7] & 127) << 14) |
      ((bytes[8] & 127) << 7) |
      (bytes[9] & 127);
    i = 10 + size;
  }
  const sampleRates = new Set<number>();
  const channels = new Set<number>();
  const versions = new Set<number>();
  const layers = new Set<number>();
  let frames = 0;
  const start = i;
  while (i + 4 <= bytes.length) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) break;
    const version = (b1 >> 3) & 3;
    const layer = (b1 >> 1) & 3;
    const bitrateIndex = (bytes[i + 2] >> 4) & 15;
    const sampleRateIndex = (bytes[i + 2] >> 2) & 3;
    const padding = (bytes[i + 2] >> 1) & 1;
    const channelMode = (bytes[i + 3] >> 6) & 3;
    if (version !== 3 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15) break;
    if (sampleRateIndex === 3) break;
    const bitrate = BITRATES_MPEG1_L3[bitrateIndex] * 1000;
    const sampleRate = SAMPLE_RATES[sampleRateIndex];
    const frameLength = Math.floor((144 * bitrate) / sampleRate) + padding;
    if (frameLength < 24 || i + frameLength > bytes.length) break;
    versions.add(version);
    layers.add(layer);
    sampleRates.add(sampleRate);
    channels.add(channelMode);
    frames++;
    i += frameLength;
  }
  return { frames, sampleRates, channels, versions, layers, consumed: i - start };
}

test('les prises moteur sont des MP3 mono 44,1 kHz lisibles par un téléphone', () => {
  const ids = Object.keys(ENGINE_SAMPLE_FILES) as EngineSampleId[];
  assert.equal(ids.length, 70, '67 prises par palier plus kart et moto');
  for (const id of ids) {
    const path = ENGINE_SAMPLE_FILES[id];
    assert.ok(path.endsWith('.mp3'), `${id} doit être un MP3 : ${path}`);
    const file = new URL(`../public/${path}`, import.meta.url);
    assert.ok(existsSync(file), `${id} manque : ${path}`);
    const bytes = readFileSync(file);
    assert.ok(bytes.length > 3_000, `${id} fait moins de 3 Ko`);
    const info = inspectMp3Frames(bytes);
    assert.ok(info.frames >= 60, `${id} : ${info.frames} trames MP3 seulement`);
    assert.deepEqual([...info.versions], [3], `${id} : MPEG-1 attendu`);
    assert.deepEqual([...info.layers], [1], `${id} : Layer III attendu`);
    assert.deepEqual([...info.sampleRates], [44100], `${id} : 44,1 kHz attendu`);
    assert.deepEqual([...info.channels], [3], `${id} : mono attendu`);
    assert.equal(info.consumed, bytes.length, `${id} : octets non décodés en fin de fichier`);
  }
  // Aucun OGG ne doit rester : c'est lui qui ne se décodait pas sur iOS.
  const dir = new URL('../public/audio/engines/', import.meta.url);
  const ogg = readdirSync(dir).filter((name) => name.endsWith('.ogg'));
  assert.deepEqual(ogg, [], `anciens OGG encore livrés : ${ogg.join(', ')}`);
});

test('chaque voiture monte de 1 000 à 8 000 tr/min sans saut de hauteur ni claquement de boucle', () => {
  const samples: Record<
    string,
    { file: string; anchor: number; pulses: number; trim: number }
  > = {};
  for (const id of Object.keys(ENGINE_SAMPLE_FILES) as EngineSampleId[]) {
    samples[id] = {
      file: ENGINE_SAMPLE_FILES[id],
      anchor: ENGINE_SAMPLE_ANCHORS[id],
      pulses: ENGINE_SAMPLE_PULSES[id],
      trim: ENGINE_SAMPLE_LOUDNESS_TRIMS[id],
    };
  }
  const banks: Record<string, string[]> = {};
  for (const bank of Object.keys(ENGINE_BANKS) as (keyof typeof ENGINE_BANKS)[]) {
    banks[bank] = ENGINE_BANKS[bank].rpms.map((rpm) => `${bank}_${rpm}`);
  }
  banks.kart = ['kart'];
  const cars = (Object.keys(CAR_SOUNDS) as CarId[]).map((id) => {
    const profile = ENGINE_SAMPLE_PROFILES[id];
    assert.ok(profile && profile.layers.length > 0, `${id} sans profil de prises`);
    const first = profile.layers[0].sample;
    const bank = first === 'kart' ? 'kart' : first.replace(/_\d+$/, '');
    return {
      id,
      bank,
      bias: profile.rateBias ?? 1,
      pulsesPerRev: CAR_SOUNDS[id].pulsesPerRev ?? 1,
      idle: CAR_SOUNDS[id].idle,
    };
  });
  const run = spawnSync('python3', ['scripts/verify-engine-delivery.py'], {
    input: JSON.stringify({ samples, banks, cars }),
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (run.error) {
    assert.fail(`vérification audio impossible : ${run.error.message}`);
  }
  let report: {
    ok: boolean;
    errors: string[];
    worst_seam: Record<string, number>;
    samples: number;
    cars: {
      car: string;
      bank: string;
      frames: number;
      bins: number;
      median_error_pct: number;
      within_20_pct: number;
      slope: number;
      span_ratio: number;
      spearman: number;
      max_drop_pct: number;
      max_jump_pct: number;
    }[];
  };
  try {
    report = JSON.parse(run.stdout.trim().split('\n').pop() ?? '');
  } catch {
    assert.fail(
      `sortie invalide de verify-engine-delivery.py (code ${run.status}) : ${run.stderr.slice(0, 500)} ${run.stdout.slice(0, 300)}`,
    );
  }
  assert.equal(report.samples, 70, 'toutes les prises doivent être contrôlées');
  assert.equal(report.cars.length, Object.keys(CAR_SOUNDS).length, 'chaque voiture doit être simulée');
  assert.ok(
    report.ok && report.errors.length === 0,
    `livraison audio refusée :\n${report.errors.join('\n')}\n${JSON.stringify(report.cars)}`,
  );
  // Garde-fous de qualité : aucun raccord ne doit produire de transitoire ou
  // de trou, et chaque voiture doit monter de 1 000 à 8 000 tr/min avec une
  // hauteur médiane fidèle au régime, une pente de 1 et sans saut d'octave.
  assert.ok(report.cars.length === 16, 'les 16 voitures doivent être mesurées');
  assert.ok(report.worst_seam.join_hf < 1.6, `raccord aigu : ${report.worst_seam.join_hf}`);
  assert.ok(report.worst_seam.step < 4.0, `saut de raccord : ${report.worst_seam.step}`);
  assert.ok(report.worst_seam.edge_min >= 0.2, `trou de raccord : ${report.worst_seam.edge_min}`);
  for (const car of report.cars) {
    assert.ok(car.frames >= 80, `${car.car} : ${car.frames} trames mesurées`);
    assert.ok(car.bins >= 17, `${car.car} : couverture incomplète (${car.bins} fenêtres)`);
    assert.ok(
      car.median_error_pct <= 8,
      `${car.car} : hauteur médiane hors cible de ${car.median_error_pct} %`,
    );
    assert.ok(
      car.within_20_pct >= 75,
      `${car.car} : seulement ${car.within_20_pct} % des fenêtres dans ±20 %`,
    );
    assert.ok(
      car.slope >= 0.85 && car.slope <= 1.18,
      `${car.car} : pente de hauteur ${car.slope} au lieu de 1`,
    );
    assert.ok(
      car.span_ratio >= 0.8 && car.span_ratio <= 1.35,
      `${car.car} : plage de hauteur ×${car.span_ratio} au lieu de ×1`,
    );
    assert.ok(
      car.spearman >= 0.9,
      `${car.car} : progression non monotone (Spearman ${car.spearman})`,
    );
    assert.ok(
      car.max_drop_pct <= 22,
      `${car.car} : la hauteur redescend de ${car.max_drop_pct} % en montée`,
    );
    assert.ok(
      car.max_jump_pct <= 55,
      `${car.car} : saut de hauteur de ${car.max_jump_pct} % en montée`,
    );
  }
});
