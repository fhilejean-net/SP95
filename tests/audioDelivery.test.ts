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
 * 2. Chaque prise de palier est mesurée à régime constant : la hauteur reste
 *    sur le palier (pas de dérive, de glissando ni de bord qui retombe), le
 *    niveau ne troue pas et la fondamentale attendue est bien présente.
 * 3. Pour chaque voiture, un maintien à 3 000 tr/min puis une montée en régime
 *    1 000 → 8 000 tr/min sont simulés avec le fondu et l'alignement de phase
 *    du jeu. La hauteur mesurée doit rester stable au maintien, suivre le
 *    régime sans erreur ni saut en montée, et aucun raccord de boucle ne doit
 *    claquer ou trouer le niveau. Le ralenti du V12 est tenu six secondes de
 *    plus : hauteur et niveau doivent rester réguliers.
 * 4. L'auto-test du vérificateur refuse une prise qui glisse en hauteur, un
 *    coup de gaz en plein maintien, un changement de rapport ou une prise qui
 *    n'est pas sur le palier attendu ; la lecture réelle est contrôlée dans un
 *    navigateur mobile émulé (70 MP3 décodés, 12 lectures effectives).
 * Un échec ici fait échouer `npm test`, donc la livraison.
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
    worst_take: Record<string, number>;
    takes: number;
    holds: {
      car: string;
      bank: string;
      frames: number;
      median_error_pct: number;
      spread_pct: number;
      drift_pct: number;
      rmsmin: number;
    }[];
    idle_hold: {
      car: string;
      bank: string;
      rpm: number;
      frames: number;
      median_error_pct: number;
      spread_pct: number;
      drift_pct: number;
      rmsmin: number;
      amp_cv: number;
    } | null;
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
  assert.equal(report.takes, 67, 'les 67 prises de palier doivent être mesurées à régime constant');
  assert.equal(report.holds.length, 16, 'les 16 voitures doivent être tenues à 3 000 tr/min');
  assert.equal(report.cars.length, Object.keys(CAR_SOUNDS).length, 'chaque voiture doit être simulée');
  assert.ok(
    report.ok && report.errors.length === 0,
    `livraison audio refusée :\n${report.errors.join('\n')}\n${JSON.stringify(report.cars)}`,
  );
  // Stabilité à régime constant : pires valeurs sur les 67 prises.
  assert.ok(report.worst_take.median_error_pct <= 1.2, `palier : erreur médiane ${report.worst_take.median_error_pct} %`);
  assert.ok(report.worst_take.drift_pct <= 0.75, `palier : dérive ${report.worst_take.drift_pct} %`);
  assert.ok(report.worst_take.ends_pct <= 1.0, `palier : écart début/fin ${report.worst_take.ends_pct} %`);
  assert.ok(report.worst_take.spread_pct <= 2.2, `palier : oscillation ${report.worst_take.spread_pct} %`);
  assert.ok(report.worst_take.rmsmin >= 0.45, `palier : trou de niveau ${report.worst_take.rmsmin}`);
  assert.ok(report.worst_take.conf >= 1.0, `palier : confiance de piste ${report.worst_take.conf}`);
  assert.ok(report.worst_take.fund_amp >= 0.2, `palier : fondamentale trop faible (${report.worst_take.fund_amp})`);
  assert.ok(report.worst_take.fund_prom >= 2.5, `palier : fondamentale noyée (${report.worst_take.fund_prom})`);
  // Maintien à 3 000 tr/min : ni dérive, ni oscillation, ni trou de niveau.
  for (const hold of report.holds) {
    assert.ok(hold.frames >= 40, `${hold.car} : maintien trop court (${hold.frames} trames)`);
    assert.ok(
      hold.median_error_pct <= 1.5,
      `${hold.car} : maintien à 3 000 tr/min à ${hold.median_error_pct} % de la cible`,
    );
    assert.ok(hold.spread_pct <= 3.0, `${hold.car} : oscillation de ${hold.spread_pct} % à 3 000 tr/min`);
    assert.ok(Math.abs(hold.drift_pct) <= 1.0, `${hold.car} : dérive de ${hold.drift_pct} % à 3 000 tr/min`);
    assert.ok(hold.rmsmin >= 0.3, `${hold.car} : trou de niveau à 3 000 tr/min (${hold.rmsmin})`);
  }
  // Ralenti du V12 tenu six secondes : régulier en hauteur comme en niveau.
  assert.ok(report.idle_hold, 'le ralenti V12 doit être mesuré');
  assert.equal(report.idle_hold.car, 'aventador');
  assert.equal(report.idle_hold.bank, 'v12');
  assert.ok(report.idle_hold.frames >= 60, `ralenti V12 : ${report.idle_hold.frames} trames`);
  assert.ok(
    report.idle_hold.median_error_pct <= 1.2,
    `ralenti V12 à ${report.idle_hold.median_error_pct} % de la cible`,
  );
  assert.ok(
    report.idle_hold.spread_pct <= 2.0,
    `ralenti V12 : oscillation de ${report.idle_hold.spread_pct} %`,
  );
  assert.ok(
    Math.abs(report.idle_hold.drift_pct) <= 0.8,
    `ralenti V12 : dérive de ${report.idle_hold.drift_pct} %`,
  );
  assert.ok(
    report.idle_hold.rmsmin >= 0.45,
    `ralenti V12 : trou de niveau (${report.idle_hold.rmsmin})`,
  );
  assert.ok(
    report.idle_hold.amp_cv <= 0.12,
    `ralenti V12 : niveau irrégulier (CV ${report.idle_hold.amp_cv})`,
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

test("l'auto-test refuse une prise instable ou à la mauvaise hauteur", () => {
  const run = spawnSync('python3', ['scripts/verify-engine-delivery.py', '--self-test'], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (run.error) assert.fail(`auto-test impossible : ${run.error.message}`);
  let report: {
    ok: boolean;
    clean_errors: string[];
    unstable_errors: string[];
    wrong_pitch_errors: string[];
    rev_errors: string[];
    gear_errors: string[];
  };
  try {
    report = JSON.parse(run.stdout.trim().split('\n').pop() ?? '');
  } catch {
    assert.fail(`auto-test illisible (code ${run.status}) : ${run.stderr.slice(0, 400)}`);
  }
  assert.equal(run.status, 0, 'auto-test en échec');
  assert.ok(report.ok, 'auto-test non validé');
  assert.deepEqual(report.clean_errors, [], 'une prise stable doit être acceptée');
  assert.ok(report.unstable_errors.length > 0, 'une prise qui glisse en hauteur doit être refusée');
  assert.ok(
    report.unstable_errors.some((msg) => msg.includes('dérive')),
    `la dérive en hauteur doit être signalée : ${report.unstable_errors.join(', ')}`,
  );
  assert.ok(report.wrong_pitch_errors.length > 0, 'une prise à la mauvaise hauteur doit être refusée');
  assert.ok(report.rev_errors.length > 0, 'un coup de gaz en plein maintien doit être refusé');
  assert.ok(
    report.gear_errors.some((msg) => msg.includes('dérive') || msg.includes('écart')),
    `un changement de rapport doit être signalé : ${report.gear_errors.join(', ')}`,
  );
});

test('les prises se lisent dans un navigateur mobile émulé', () => {
  const run = spawnSync('node', ['scripts/verify-phone-playback.mjs'], {
    encoding: 'utf8',
    timeout: 150_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (run.error) assert.fail(`lecture mobile impossible : ${run.error.message}`);
  let report: {
    ok: boolean;
    decoded: number;
    files: number;
    played: number;
    expected_played: number;
    errors: string[];
  };
  try {
    report = JSON.parse(run.stdout.trim().split('\n').pop() ?? '');
  } catch {
    assert.fail(`lecture mobile illisible (code ${run.status}) : ${run.stderr.slice(0, 400)}`);
  }
  assert.deepEqual(report.errors, [], `erreurs de lecture mobile : ${report.errors.join('; ')}`);
  assert.equal(run.status, 0, 'lecture mobile en échec');
  assert.ok(report.ok, 'lecture mobile non validée');
  assert.equal(report.files, 70, '70 fichiers attendus');
  assert.equal(report.decoded, 70, 'les 70 MP3 doivent être décodés par le navigateur');
  assert.equal(report.played, 12, '12 prises doivent être réellement jouées');
  assert.equal(report.expected_played, 12, '12 lectures attendues');
});
