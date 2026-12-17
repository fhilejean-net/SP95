import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { CARS } from '../src/game/cars.ts';
import { CAR_SOUNDS, bikeSoundTune, carSoundTune } from '../src/game/carSound.ts';
import { ENGINE_VOICES, firingFrequency, shiftVoice } from '../src/game/engineVoices.ts';
import {
  BIKE_SAMPLE_PROFILE,
  ENGINE_BANKS,
  ENGINE_SAMPLE_ANCHORS,
  ENGINE_SAMPLE_FILES,
  ENGINE_SAMPLE_LOUDNESS_TRIMS,
  ENGINE_SAMPLE_PROFILES,
  ENGINE_SAMPLE_PULSES,
  engineSampleMix,
  type EngineSampleId,
  type EngineSampleVoice,
} from '../src/game/engineSamples.ts';

test('chaque voiture du garage a sa propre voix moteur', () => {
  assert.equal(Object.keys(CAR_SOUNDS).length, CARS.length);
  for (const car of CARS) {
    const profile = CAR_SOUNDS[car.id];
    assert.ok(profile, `${car.id} doit avoir une voix`);
    assert.ok(profile.pulsesPerRev > 0, `${car.id} doit avoir des allumages`);
    const tune = carSoundTune(car.id, car.spec.redlineRpm, { engine: 0, exhaust: 0 });
    assert.ok(tune.voice, `${car.id} doit avoir un timbre`);
    assert.equal(tune.redline, car.spec.redlineRpm);
  }
});

test('un V12, un V8, un flat-6 et un quatre ne tirent pas au même rythme', () => {
  assert.equal(CAR_SOUNDS.aventador.pulsesPerRev, 6);
  assert.equal(CAR_SOUNDS.apollo.pulsesPerRev, 6);
  assert.equal(CAR_SOUNDS.rs7.pulsesPerRev, 4);
  assert.equal(CAR_SOUNDS.gt40.pulsesPerRev, 4);
  assert.equal(CAR_SOUNDS['911'].pulsesPerRev, 3);
  assert.equal(CAR_SOUNDS.supra.pulsesPerRev, 3);
  assert.equal(CAR_SOUNDS.r34.pulsesPerRev, 3);
  assert.equal(CAR_SOUNDS.fk8.pulsesPerRev, 2);
  assert.equal(CAR_SOUNDS.rx7.pulsesPerRev, 2);
  assert.equal(CAR_SOUNDS.yaris.pulsesPerRev, 1.5);
  assert.equal(CAR_SOUNDS.f1.pulsesPerRev, 5);
  assert.equal(CAR_SOUNDS.kart.pulsesPerRev, 1);

  // À 6 000 tr/min, le V12 allume à 600 Hz, le V10 à 500 Hz, le quatre à
  // 200 Hz et le kart à 100 Hz : des hauteurs et des timbres différents.
  assert.equal(firingFrequency(6000, 6), 600);
  assert.equal(firingFrequency(6000, 5), 500);
  assert.equal(firingFrequency(6000, 4), 400);
  assert.equal(firingFrequency(6000, 2), 200);
  assert.equal(firingFrequency(6000, 1), 100);
});

test('le kart n’a ni turbo, ni pétarade, ni bruit de boîte, même au Stage 3', () => {
  const tune = carSoundTune('kart', 13500, { engine: 3, exhaust: 2 });
  assert.equal(tune.turbo, false);
  assert.equal(tune.supercharger, false);
  assert.equal(tune.pops, 0);
  assert.equal(tune.dsg, 0);
  assert.equal(tune.transmission, 'none');
  assert.equal(shiftVoice(tune.transmission, tune.dsg), 'none');
  assert.equal(tune.cylinders, 1);
  assert.equal(tune.pulsesPerRev, 1);
});

test('la RS7 garde les trois effets : turbo, fart de DSG et pétarades', () => {
  const tune = carSoundTune('rs7', 6800, { engine: 0, exhaust: 0 });
  assert.equal(tune.turbo, true);
  assert.ok((tune.pops ?? 0) > 0);
  assert.equal(tune.transmission, 'dsg');
  assert.ok((tune.dsg ?? 0) > 0);
  assert.equal(shiftVoice(tune.transmission, tune.dsg), 'dsg');
});

test('la suralimentation suit la vraie voiture', () => {
  const gt40 = carSoundTune('gt40', 6500, { engine: 0, exhaust: 0 });
  assert.equal(gt40.supercharger, true);
  assert.equal(gt40.turbo, false, 'le Ford GT est compressé, pas turbocompressé');

  const porsche = carSoundTune('911', 6800, { engine: 0, exhaust: 0 });
  assert.equal(porsche.turbo, true);
  assert.equal(porsche.supercharger, false);

  const aventador = carSoundTune('aventador', 8250, { engine: 0, exhaust: 0 });
  assert.equal(aventador.turbo, false);
  assert.equal(aventador.supercharger, false);

  const crz = carSoundTune('crz', 6600, { engine: 0, exhaust: 0 });
  assert.equal(crz.turbo, false);
  assert.equal(crz.electric, true);
  assert.equal(crz.pops, 0);

  // La F1 joue un V10 atmosphérique d'ancienne Formule 1 : plus de turbo. Elle
  // garde la fiche hybride (MGU-K), mais le moteur électrique ne s'entend pas.
  const f1 = carSoundTune('f1', 9500, { engine: 0, exhaust: 0 });
  assert.equal(f1.turbo, false);
  assert.equal(f1.electric, true);
  assert.equal(f1.cylinders, 10);
  assert.equal(f1.pulsesPerRev, 5);

  const bike = bikeSoundTune(7600);
  assert.equal(bike.turbo, false);
  assert.equal(bike.pulsesPerRev, 0.5);
  assert.equal(shiftVoice(bike.transmission, bike.dsg), 'bark');
});

test('un Stage 3 ajoute un turbo à une atmosphérique, sauf au kart et au compressé', () => {
  const aventador = carSoundTune('aventador', 8250, { engine: 3, exhaust: 0 });
  assert.equal(aventador.turbo, true);

  const kart = carSoundTune('kart', 13500, { engine: 3, exhaust: 0 });
  assert.equal(kart.turbo, false);

  const gt40 = carSoundTune('gt40', 6500, { engine: 3, exhaust: 0 });
  assert.equal(gt40.turbo, false);
  assert.equal(gt40.supercharger, true);
});

test('une ligne libérée ouvre les pétarades, sans en inventer sur une hybride', () => {
  const stockRs7 = carSoundTune('rs7', 6800, { engine: 0, exhaust: 0 });
  const openRs7 = carSoundTune('rs7', 6800, { engine: 0, exhaust: 2 });
  assert.ok((openRs7.pops ?? 0) > (stockRs7.pops ?? 0));

  const crz = carSoundTune('crz', 6600, { engine: 0, exhaust: 2 });
  assert.equal(crz.pops, 0);

  const rally = carSoundTune('i20n', 7200, { engine: 0, exhaust: 2 });
  assert.equal(rally.pops, 1);
});

test('deux quatre-cylindres ne partagent pas le même timbre', () => {
  const rally = carSoundTune('i20n', 7200, { engine: 0, exhaust: 0 }).voice!;
  const civic = carSoundTune('fk8', 7000, { engine: 0, exhaust: 0 }).voice!;
  const trueno = carSoundTune('trueno', 7800, { engine: 0, exhaust: 0 }).voice!;
  const crz = carSoundTune('crz', 6600, { engine: 0, exhaust: 0 }).voice!;

  // Même nombre d'allumages, mais une admission et un échappement différents.
  assert.notEqual(rally.exhaustHz, civic.exhaustHz);
  assert.notEqual(rally.intakeHz, civic.intakeHz);
  assert.ok(trueno.intakeHz > crz.intakeHz);
  assert.ok(trueno.intakeQ > civic.intakeQ);
  assert.ok(rally.drive > crz.drive);
  // La voix partagée de l'architecture ne doit pas être modifiée par un réglage.
  assert.equal(ENGINE_VOICES.inlineFour.exhaustHz, 235);
});

test('chaque boîte a son propre bruit de passage', () => {
  assert.equal(shiftVoice('dsg', 1), 'dsg');
  assert.equal(shiftVoice('dsg', 0), 'none');
  assert.equal(shiftVoice('sequential', 0), 'bark');
  assert.equal(shiftVoice('quickshift', 0), 'bark');
  assert.equal(shiftVoice('manual', 0), 'thump');
  assert.equal(shiftVoice('automatic', 0), 'none');
  assert.equal(shiftVoice('none', 0), 'none');
});

test('l’Aventador passe de 2 000 à 3 000 sans changer de moteur à 2 500', () => {
  const profile = ENGINE_SAMPLE_PROFILES.aventador;
  const idleMix = engineSampleMix(profile, CAR_SOUNDS.aventador.idle);
  assert.deepEqual(idleMix.map((voice) => voice.sample), ['v12_950']);
  assert.ok(idleMix[0].rate > 0.85 && idleMix[0].rate < 0.95, `ralenti V12 ${idleMix[0].rate}`);

  const mid = engineSampleMix(profile, 2500);
  assert.deepEqual(mid.map((voice) => voice.sample), ['v12_2000', 'v12_3000']);
  for (const voice of mid) {
    assert.ok(voice.gain > 0.5, `${voice.sample} trop faible dans le fondu`);
    const firing =
      (ENGINE_SAMPLE_ANCHORS[voice.sample] * ENGINE_SAMPLE_PULSES[voice.sample] * voice.rate) / 60;
    assert.ok(Math.abs(firing - 250) < 0.01, `${voice.sample} sort ${firing.toFixed(2)} Hz`);
  }

  // Aucune prise n'entre ni ne sort à 2 500 : le fondu est continu.
  const before = engineSampleMix(profile, 2400);
  const after = engineSampleMix(profile, 2600);
  assert.deepEqual(before.map((voice) => voice.sample), ['v12_2000', 'v12_3000']);
  assert.deepEqual(after.map((voice) => voice.sample), ['v12_2000', 'v12_3000']);
  assert.ok(!mid.some((voice) => voice.sample.endsWith('_1000')), 'plus de prise 1 000');
});

test('chaque voiture joue les prises qui encadrent son régime, sans trou', () => {
  for (const car of CARS) {
    const profile = ENGINE_SAMPLE_PROFILES[car.id];
    assert.ok(profile, `${car.id} doit avoir une banque`);
    assert.ok(profile.layers.length >= 1, `${car.id} doit jouer au moins une prise`);
    assert.ok((profile.rateBias ?? 1) > 0, `${car.id} : hauteur invalide`);
    for (const layer of profile.layers) {
      assert.ok(ENGINE_SAMPLE_FILES[layer.sample], `${car.id} : ${layer.sample} sans fichier`);
      assert.ok(ENGINE_SAMPLE_ANCHORS[layer.sample] > 500, `${car.id} : ancrage trop bas`);
      assert.ok((layer.trim ?? 1) > 0, `${car.id} : prise muette`);
    }
    const anchors = profile.layers.map((layer) => ENGINE_SAMPLE_ANCHORS[layer.sample]);
    assert.deepEqual(anchors, [...anchors].sort((a, b) => a - b), `${car.id} : ancrages désordonnés`);

    const { idle } = CAR_SOUNDS[car.id];
    for (const fraction of [0, 0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1]) {
      const rpm = idle + (car.spec.redlineRpm - idle) * fraction;
      const mix = engineSampleMix(profile, rpm);
      assert.ok(mix.length >= 1 && mix.length <= 2, `${car.id} : ${mix.length} prises à ${Math.round(rpm)}`);
      const power = mix.reduce((sum, voice) => sum + voice.gain * voice.gain, 0);
      assert.ok(Math.abs(power - 1) < 1e-6, `${car.id} : puissance ${power} à ${rpm}`);
      for (const voice of mix) {
        assert.ok(voice.gain > 0, `${car.id} : gain nul`);
        assert.ok(voice.rate >= 0.2 && voice.rate <= 2.6, `${car.id} : vitesse ${voice.rate}`);
      }
    }
  }
});

test('la banque de chaque voiture suit son nombre d’allumages', () => {
  for (const car of CARS) {
    const profile = ENGINE_SAMPLE_PROFILES[car.id];
    const sample = profile.layers[0].sample;
    const bankPulses = ENGINE_SAMPLE_PULSES[sample];
    const target = CAR_SOUNDS[car.id].pulsesPerRev;
    if (car.id === 'yaris') {
      // Un trois cylindres allume 1,5 fois par tour ; la banque quatre en
      // allume 2, donc elle tourne 24 % plus lentement.
      const effective = bankPulses * (profile.rateBias ?? 1);
      assert.ok(Math.abs(effective - target) < 0.05, `Yaris : ${effective} allumages`);
    } else {
      assert.equal(bankPulses, target, `${car.id} : ${bankPulses} au lieu de ${target}`);
    }
  }
});

test('les prises moteur sont livrées avec le jeu', () => {
  const entries = Object.entries(ENGINE_SAMPLE_FILES);
  const expected =
    Object.values(ENGINE_BANKS).reduce((total, bank) => total + bank.rpms.length, 0) + 3;
  assert.equal(entries.length, expected, 'une prise par palier, plus kart et moto');
  assert.ok(entries.length >= 48, `${entries.length} prises seulement`);
  for (const [id, path] of entries) {
    const file = new URL(`../public/${path}`, import.meta.url);
    assert.ok(existsSync(file), `${id} manque : ${path}`);
    assert.ok(statSync(file).size > 3_000, `${id} fait moins de 3 Ko`);
  }
});

test('chaque ancrage est le régime réel mesuré de sa prise', () => {
  let measured = 0;
  for (const bank of Object.keys(ENGINE_BANKS) as (keyof typeof ENGINE_BANKS)[]) {
    for (const rpm of ENGINE_BANKS[bank].rpms) {
      const anchor = ENGINE_SAMPLE_ANCHORS[`${bank}_${rpm}` as EngineSampleId];
      assert.ok(anchor > 500, `${bank}_${rpm} : ancrage ${anchor}`);
      assert.ok(
        Math.abs(anchor / rpm - 1) < 0.06,
        `${bank}_${rpm} : ancrage ${anchor} pour un palier de ${rpm}`,
      );
      if (Math.abs(anchor - rpm) > 0.5) measured++;
    }
  }
  assert.ok(measured >= 30, `${measured} ancrages mesurés seulement`);
  // Le kart et la moto gardent leur régime mesuré sur le fondamental.
  assert.equal(ENGINE_SAMPLE_ANCHORS.kart, 7740);
  assert.equal(ENGINE_SAMPLE_ANCHORS.bikeIdle, 1050);
  assert.equal(ENGINE_SAMPLE_ANCHORS.bikeRev, 10458);
});

test('la sonie de chaque prise est corrigée après le passe-haut de lecture', () => {
  const ids = Object.keys(ENGINE_SAMPLE_FILES) as EngineSampleId[];
  assert.equal(Object.keys(ENGINE_SAMPLE_LOUDNESS_TRIMS).length, ids.length);
  for (const id of ids) {
    const trim = ENGINE_SAMPLE_LOUDNESS_TRIMS[id];
    assert.ok(trim >= 0.7 && trim <= 1.5, `${id} : correction ${trim}`);
  }
  // Le RMS brut du ralenti moto est gonflé par du sous-grave coupé au jeu :
  // sans correction il arrive bien sous la prise sportive. Les prises V12
  // hautes, elles, sont plus brillantes et doivent être baissées par rapport à
  // leurs voisines ; la Civic 2 000, plus mate, doit être relevée face à sa
  // prise haute.
  assert.ok(
    ENGINE_SAMPLE_LOUDNESS_TRIMS.bikeIdle > ENGINE_SAMPLE_LOUDNESS_TRIMS.bikeRev,
    'le ralenti moto doit être relevé',
  );
  assert.ok(ENGINE_SAMPLE_LOUDNESS_TRIMS.v12_8000 < 0.95, 'la V12 8 000 doit être baissée');
  assert.ok(
    ENGINE_SAMPLE_LOUDNESS_TRIMS.v12_8000 < ENGINE_SAMPLE_LOUDNESS_TRIMS.v12_950 &&
      ENGINE_SAMPLE_LOUDNESS_TRIMS.v12_8000 < ENGINE_SAMPLE_LOUDNESS_TRIMS.v12_2000,
    'la V12 8 000 doit être baissée par rapport aux V12 basses',
  );
  assert.ok(ENGINE_SAMPLE_LOUDNESS_TRIMS.i4civic_2000 > 1.05, 'la Civic 2 000 doit être relevée');
  assert.ok(
    ENGINE_SAMPLE_LOUDNESS_TRIMS.i4civic_2000 > ENGINE_SAMPLE_LOUDNESS_TRIMS.i4civic_6000,
    'la Civic 2 000 doit être relevée par rapport à la Civic 6 000',
  );
});

test('la moto ne coupe pas son ralenti d’un coup à 2 730 tr/min', () => {
  const before = engineSampleMix(BIKE_SAMPLE_PROFILE, 2720);
  const after = engineSampleMix(BIKE_SAMPLE_PROFILE, 2740);
  const idle = before.find((voice) => voice.sample === 'bikeIdle');
  const rev = before.find((voice) => voice.sample === 'bikeRev');
  assert.ok(idle && rev, 'les deux boucles doivent se recouvrir avant la borne');
  assert.ok(idle.gain < 0.1, `le ralenti pèse encore ${idle.gain.toFixed(2)}`);
  assert.ok(rev.gain > 0.9, `la prise sportive ne prend pas le relais : ${rev.gain.toFixed(2)}`);
  const power = (mix: EngineSampleVoice[]): number =>
    mix.reduce((sum, voice) => sum + voice.gain * voice.gain, 0);
  assert.ok(Math.abs(power(before) - 1) < 1e-6);
  assert.ok(Math.abs(power(after) - 1) < 1e-6);
  assert.ok(power(after) - power(before) < 0.1, 'pas de marche de niveau à la borne');
});

test('une prise qui atteint sa limite de vitesse s’éteint sans marche', () => {
  const profile = { layers: [{ sample: 'v8_6000' as EngineSampleId }] };
  const anchor = ENGINE_SAMPLE_ANCHORS.v8_6000;
  const near = engineSampleMix(profile, anchor * 2.59);
  assert.equal(near.length, 1);
  assert.ok(near[0].gain < 0.1, `gain ${near[0].gain} trop haut à la limite`);
  assert.equal(engineSampleMix(profile, anchor * 2.61).length, 0);

  const low = engineSampleMix(profile, anchor * 0.21);
  assert.equal(low.length, 1);
  assert.ok(low[0].gain < 0.3, `gain ${low[0].gain} trop haut sous la limite`);
});

test('au fondu, les deux prises allument exactement au même régime', () => {
  for (const bank of Object.keys(ENGINE_BANKS) as (keyof typeof ENGINE_BANKS)[]) {
    const rpms = ENGINE_BANKS[bank].rpms;
    const profile = {
      layers: rpms.map((rpm) => ({ sample: `${bank}_${rpm}` as EngineSampleId })),
    };
    for (let index = 0; index < rpms.length - 1; index++) {
      const low = ENGINE_SAMPLE_ANCHORS[`${bank}_${rpms[index]}` as EngineSampleId];
      const high = ENGINE_SAMPLE_ANCHORS[`${bank}_${rpms[index + 1]}` as EngineSampleId];
      const mid = Math.sqrt(low * high);
      const mix = engineSampleMix(profile, mid);
      assert.equal(mix.length, 2, `${bank} : ${mix.length} prises à ${Math.round(mid)}`);
      for (const voice of mix) {
        const firing =
          (ENGINE_SAMPLE_ANCHORS[voice.sample] *
            ENGINE_SAMPLE_PULSES[voice.sample] *
            voice.rate) /
          60;
        const expected = (mid * ENGINE_SAMPLE_PULSES[voice.sample]) / 60;
        assert.ok(
          Math.abs(firing - expected) < 0.01,
          `${voice.sample} sort ${firing.toFixed(3)} Hz au lieu de ${expected.toFixed(3)}`,
        );
      }
    }
  }
});

test('le ralenti reste un ralenti et le rupteur prend la prise haute', () => {
  const rs7 = ENGINE_SAMPLE_PROFILES.rs7;
  const idleMix = engineSampleMix(rs7, CAR_SOUNDS.rs7.idle);
  const topMix = engineSampleMix(rs7, 6800);
  assert.deepEqual(idleMix.map((voice) => voice.sample), ['v8_900']);
  assert.deepEqual(topMix.map((voice) => voice.sample), ['v8_6000']);
  assert.ok(Math.abs(idleMix[0].rate - CAR_SOUNDS.rs7.idle / ENGINE_SAMPLE_ANCHORS.v8_900) < 1e-9);
  // La prise 6 000 tourne un peu plus vite au rupteur, pas deux fois plus.
  assert.ok(topMix[0].rate > 1.1 && topMix[0].rate < 1.2, `v8_6000 rate ${topMix[0].rate}`);

  const kartIdle = engineSampleMix(ENGINE_SAMPLE_PROFILES.kart, 2000);
  const kartTop = engineSampleMix(ENGINE_SAMPLE_PROFILES.kart, 13500);
  assert.deepEqual(kartIdle.map((voice) => voice.sample), ['kart']);
  assert.deepEqual(kartTop.map((voice) => voice.sample), ['kart']);
  assert.ok(kartIdle[0].rate < 0.27, 'le kart ne joue pas un ralenti accéléré');
  assert.ok(kartTop[0].rate > 1.5, 'le kart doit monter en régime');
});

test('les prises montent en hauteur avec le compte-tours', () => {
  const profile = ENGINE_SAMPLE_PROFILES.fk8;
  const at3000 = engineSampleMix(profile, 3000);
  const at3500 = engineSampleMix(profile, 3500);
  const rateOf = (mix: EngineSampleVoice[], sample: EngineSampleId): number =>
    mix.find((voice) => voice.sample === sample)?.rate ?? 0;
  assert.ok(Math.abs(rateOf(at3000, 'i4civic_3000') - 1) < 0.03);
  assert.ok(rateOf(at3500, 'i4civic_3000') > rateOf(at3000, 'i4civic_3000'));
  assert.ok(rateOf(at3500, 'i4civic_3000') > 1.1);
  // La prise du dessus ralentit pendant que le régime monte vers elle.
  assert.ok(rateOf(at3500, 'i4civic_4000') < 1);
});

test('une boucle manquante ne baisse pas le moteur et ne bloque pas la synthèse', () => {
  const profile = ENGINE_SAMPLE_PROFILES.rs7;
  const onlyMid = new Set<EngineSampleId>(['v8_2000']);
  const atTwo = engineSampleMix(profile, 2000, onlyMid);
  assert.equal(atTwo.length, 1);
  assert.equal(atTwo[0].sample, 'v8_2000');
  assert.ok(Math.abs(atTwo[0].gain - 1) < 1e-9, 'la seule boucle présente prend tout le niveau');

  // Au rupteur, la boucle est trop loin : la synthèse reprend au lieu de
  // jouer un 2 000 tr/min étiré à 6 800.
  assert.equal(engineSampleMix(profile, 6800, onlyMid).length, 0);
});

test('aucune voiture ne partage exactement la même table de boucles', () => {
  const signatures = CARS.map((car) => JSON.stringify(ENGINE_SAMPLE_PROFILES[car.id]));
  assert.equal(new Set(signatures).size, signatures.length);
});

test('les prises suivent la vraie architecture, pas une boucle générique', () => {
  const i20 = ENGINE_SAMPLE_PROFILES.i20n.layers.map((layer) => layer.sample);
  const trueno = ENGINE_SAMPLE_PROFILES.trueno.layers.map((layer) => layer.sample);
  const v12 = ENGINE_SAMPLE_PROFILES.aventador.layers.map((layer) => layer.sample);
  const v8 = ENGINE_SAMPLE_PROFILES.rs7.layers.map((layer) => layer.sample);
  const v8gt = ENGINE_SAMPLE_PROFILES.gt40.layers.map((layer) => layer.sample);
  const rotary = ENGINE_SAMPLE_PROFILES.rx7.layers.map((layer) => layer.sample);
  const crz = ENGINE_SAMPLE_PROFILES.crz.layers.map((layer) => layer.sample);
  const bike = BIKE_SAMPLE_PROFILE.layers.map((layer) => layer.sample);

  assert.ok(i20.every((sample) => sample.startsWith('i4civic')), 'la i20 passe par la Civic');
  assert.ok(trueno.every((sample) => sample.startsWith('i4na')), 'la Trueno garde un quatre atmosphérique');
  assert.ok(v12.every((sample) => sample.startsWith('v12')), 'l’Aventador hurle sur la banque V12');
  assert.ok(v8.every((sample) => sample.startsWith('v8_')), 'la RS7 garde la banque V8');
  assert.ok(v8gt.every((sample) => sample.startsWith('v8gt_')), 'la Ford GT a sa banque V8 compressé');
  assert.ok(rotary.every((sample) => sample.startsWith('rotary')), 'la RX-7 garde le birotor');
  assert.ok(crz.every((sample) => sample.startsWith('k24')), 'la CR-Z passe par le K24');
  assert.deepEqual(bike, ['bikeIdle', 'bikeRev']);

  const kartSamples = ENGINE_SAMPLE_PROFILES.kart.layers.map((layer) => layer.sample);
  assert.deepEqual(kartSamples, ['kart'], 'le kart n’emprunte aucune prise voiture');

  const f1 = ENGINE_SAMPLE_PROFILES.f1.layers.map((layer) => layer.sample);
  assert.deepEqual(f1, [
    'v10_2500',
    'v10_3000',
    'v10_4000',
    'v10_5000',
    'v10_6000',
    'v10_7000',
    'v10_8000',
    'v10_9000',
  ]);
});

test('le trois cylindres tourne la banque quatre au bon rythme', () => {
  const profile = ENGINE_SAMPLE_PROFILES.yaris;
  const bias = profile.rateBias ?? 1;
  const sample = profile.layers[0].sample;
  const effectivePulses = ENGINE_SAMPLE_PULSES[sample] * bias;
  assert.ok(Math.abs(effectivePulses - CAR_SOUNDS.yaris.pulsesPerRev) < 0.05);
  const mix = engineSampleMix(profile, 6000);
  assert.ok(mix.length >= 1);
  assert.ok(mix.every((voice) => voice.rate < 1), 'la banque est ralentie, pas accélérée');
});

test('à régime constant, le fondu glisse lentement entre les deux prises', () => {
  const profile = ENGINE_SAMPLE_PROFILES.aventador;
  const mid = Math.sqrt(ENGINE_SAMPLE_ANCHORS.v12_2000 * ENGINE_SAMPLE_ANCHORS.v12_3000);
  const gain = (mix: EngineSampleVoice[], sample: EngineSampleId): number =>
    mix.find((voice) => voice.sample === sample)?.gain ?? 0;
  const still = engineSampleMix(profile, mid);
  const up = engineSampleMix(profile, mid, undefined, 1);
  const down = engineSampleMix(profile, mid, undefined, -1);
  assert.equal(still.length, 2, 'deux prises doivent se recouvrir à ce régime');
  assert.ok(gain(up, 'v12_3000') > gain(still, 'v12_3000') + 0.05, 'la prise haute doit monter');
  assert.ok(gain(down, 'v12_3000') < gain(still, 'v12_3000') - 0.05, 'la prise haute doit baisser');
  for (const mix of [up, down]) {
    const power = mix.reduce((sum, voice) => sum + voice.gain * voice.gain, 0);
    assert.ok(Math.abs(power - 1) < 1e-6, `la puissance doit rester à 1 (${power})`);
  }
  // Sans décalage, rien ne bouge : les réglages existants gardent leur fondu.
  assert.deepEqual(engineSampleMix(profile, mid, undefined, 0), still);
});
