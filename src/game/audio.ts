/**
 * Car audio. The engine tone comes from engine loops: each car plays the two
 * steady-RPM takes that frame the tachometer, at a playback rate close to 1,
 * and crossfades between them. That is what gives the growl its grain — the
 * synthesiser alone always read as a tone generator, not an engine.
 *
 * Synthesis is kept where a loop cannot react live: the turbo spool, the
 * dump valve and its recorded flutter, the supercharger breath, the tyres,
 * the overrun bangs and the dual-clutch fart. There is no electric inverter
 * whine (it is not heard over the engine in real life) and no gearbox whistle
 * (it sounded synthetic). The harmonic stack stays too, but low under the
 * loops: it reinforces the firing frequency and is the fallback when no loop
 * is available.
 *
 * Each family has its own bus, so the sound panel can balance them.
 */
import { fillSeamlessNoise } from './audioDsp.ts';
import {
  ENGINE_SAMPLE_ANCHORS,
  ENGINE_SAMPLE_FILES,
  ENGINE_SAMPLE_LOUDNESS_TRIMS,
  ENGINE_SAMPLE_PULSES,
  engineSampleMix,
  type EngineSampleId,
  type EngineSampleProfile,
} from './engineSamples.ts';
import {
  DEFAULT_MIX,
  clampChannel,
  loadMix,
  type SoundChannel,
  type SoundMix,
} from './audioMix.ts';
import {
  ENGINE_VOICES,
  firingFrequency,
  shiftVoice,
  type EngineVoice,
  type Transmission,
} from './engineVoices.ts';

export interface EngineTune {
  /** Rev limiter, rpm. */
  redline: number;
  /** Cylinders (or rotors). Kept for display and as a fallback. */
  cylinders: number;
  /** Firing pulses per crank revolution: 6 for a V12, 5 for a V10, 4 for a
   *  V8, 3 for a six, 2 for a four or a birotor, 1.5 for a three, 1 for a
   *  two-stroke single, 0.5 for a four-stroke single. */
  pulsesPerRev?: number;
  /** Turbocharged engines spool and flutter. */
  turbo: boolean;
  /** A belt-driven blower breathes with engine speed instead of boost. */
  supercharger?: boolean;
  /** Hybrid assistance (MGU-K, IMA) : fiche technique, aucun son dédié. */
  electric?: boolean;
  /** 0..2, how open the exhaust is. */
  exhaustLevel: number;
  /** 0..3 engine stage: more induction noise and a harder edge. */
  engineLevel: number;
  /** The gearbox decides the shift sound: fart, bark, thump or nothing. */
  transmission?: Transmission;
  /** 0..1 overrun pop intensity. Zero means the car never pops. */
  pops?: number;
  /** 0..1 dual-clutch fart intensity, only used for a DSG. */
  dsg?: number;
  /** Idle rpm, used for the tone floor and the lope. */
  idle?: number;
  /** Harmonic colour of the engine. */
  voice?: EngineVoice;
  /** Banque de prises de moteur : le timbre de la voiture, transposé au régime. */
  samples?: EngineSampleProfile;
}

/**
 * Recordings used as one-shot raw material: the compressor surge on a lift.
 * They live in public/audio and are fetched at start-up, like the engine
 * loops. The engine loops are played continuously; these two are one-shots.
 */
const FLUTTER_SAMPLES = ['audio/turbo-flutter-2.mp3', 'audio/turbo-flutter.mp3'];
const DEER_SAMPLES = {
  spawn: 'audio/when he spawn.mp3',
  passing: "audio/when he's passing.mp3",
  attack: 'audio/when he see you and attacking.mp3',
  caught: 'audio/when you got caught.mp3',
} as const;

type NoiseKind = 'lowpass' | 'bandpass' | 'highpass';

/**
 * Niveau efficace de la partie audible d'une prise. Le passe-haut à 30 Hz
 * enlève le sous-grave que la lecture coupe de toute façon : sans lui, une
 * boucle de ralenti très chargée en grave avait un RMS élevé, était donc
 * normalisée trop bas, et arrivait 8 dB sous la prise de régime. Le filtre
 * est un biquad Butterworth, identique à celui du bus d'écoute.
 */
function bufferRms(buffer: AudioBuffer): number {
  const sr = buffer.sampleRate;
  const w0 = (2 * Math.PI * 30) / sr;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0;
  const b1 = -(1 + cos) / a0;
  const b2 = b0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let sum = 0;
  let count = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < data.length; i++) {
      const x0 = data[i];
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
      if (i % 4 === 0) {
        sum += y0 * y0;
        count++;
      }
    }
  }
  return Math.sqrt(sum / Math.max(1, count));
}

/** A band-limited engine waveform, built from integer harmonics only. */
function engineWave(
  ctx: AudioContext,
  harmonics: number,
  rolloff: number,
  evenWeight: number,
): PeriodicWave {
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n++) {
    const weight = 1 / Math.pow(n, rolloff);
    imag[n] = weight * (n % 2 === 0 ? evenWeight : 1);
  }
  return ctx.createPeriodicWave(real, imag);
}

interface EngineVoiceNode {
  source: AudioBufferSourceNode;
  gain: GainNode;
  norm: number;
  /** Vitesse réellement appliquée (avec la micro-variation de hauteur). */
  rate: number;
  /** Vitesse demandée par le régime, avant variation. */
  targetRate: number;
  /** Phase du fondamental d'allumage, en radians. */
  phase: number;
}

export class CarAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  /** Chaîne du moteur enregistré : filtre de charge puis bus. */
  private sampleBus: GainNode | null = null;
  private sampleFilter: BiquadFilterNode | null = null;
  /** Gain d'entrée et compensation du saturateur doux des prises. */
  private sampleDrive: GainNode | null = null;
  private sampleMakeup: GainNode | null = null;
  /** Prises réellement en train de jouer : deux au plus à un instant donné. */
  private engineVoices = new Map<EngineSampleId, EngineVoiceNode>();
  /** Sources en cours d'extinction après un changement de voiture ou de prise. */
  private retiring = new Set<AudioBufferSourceNode>();
  /** Banque active seulement : ses MP3 décodés et leurs normes de lecture. */
  private engineBuffers = new Map<EngineSampleId, AudioBuffer>();
  private engineNorms = new Map<EngineSampleId, number>();
  private enginePending = new Set<EngineSampleId>();
  private engineBankProfileKey = '';
  private engineBankToken = 0;
  /** 0..1 : niveau des prises, qui suit la charge et le rupteur. */
  private sampleFade = 0;
  /** 0..1 : présence des prises, pour baisser la synthèse sans baisser le son. */
  private synthFade = 0;
  /** Temps de la respiration lente des prises, en secondes. */
  private breath = 0;
  private toneEdgeGain: GainNode | null = null;
  private driveGain: GainNode | null = null;
  private makeupGain: GainNode | null = null;
  private mechGain: GainNode | null = null;
  private mechFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeBus: GainNode | null = null;
  private exhaustGain: GainNode | null = null;
  private exhaustFilter: BiquadFilterNode | null = null;
  private spoolGain: GainNode | null = null;
  private superGain: GainNode | null = null;
  private superFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private gravelGain: GainNode | null = null;
  private gravelFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private lfo: OscillatorNode | null = null;
  private lfoGain: GainNode | null = null;
  private buses = new Map<SoundChannel, GainNode>();
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private mix: SoundMix;
  started = false;

  /** Decoded recordings, keyed by their public path. */
  private samples = new Map<string, AudioBuffer>();
  /** One-shots en cours : un changement de voiture doit les couper. */
  private oneShots = new Set<AudioScheduledSourceNode>();
  private turboBus: GainNode | null = null;
  private flutterFlip = false;
  private deerVoices = new Set<AudioBufferSourceNode>();
  /** True between a lift and the next time the throttle is picked up again. */
  private lifted = false;

  /** 0..1 turbo boost pressure, integrated from throttle and revs. */
  private boost = 0;
  private prevGear = 1;
  private prevThrottle = 0;
  private prevRpm = 900;
  private lastTime = 0;
  private lastPop = 0;
  /** Last overrun burst: a jittery pedal must not machine-gun the pops. */
  private lastLift = -10;
  private lastBurble = 0;
  private popCount = 0;
  /** How many one-shot effects have fired: used by the smoke test. */
  events = 0;
  private tune: EngineTune = {
    redline: 7300,
    cylinders: 4,
    pulsesPerRev: 2,
    turbo: false,
    exhaustLevel: 0,
    engineLevel: 0,
    transmission: 'manual',
    pops: 0.2,
    dsg: 0,
    idle: 900,
    voice: ENGINE_VOICES.inlineFour,
  };

  constructor() {
    this.mix = loadMix();
  }

  /** Current user mix, as a copy. */
  get soundMix(): SoundMix {
    return { ...this.mix };
  }

  /** Recordings decoded so far (the smoke test checks them all arrive). */
  get loadedSamples(): number {
    return this.samples.size;
  }

  /** Boucles moteur prêtes à jouer pour la voiture active. Zéro = synthèse seule. */
  get loadedEngineSamples(): number {
    return this.engineBuffers.size;
  }

  /** Prises moteur actives (deux au plus ; les sources éteintes sortent du compte). */
  get activeEngineVoices(): number {
    return this.engineVoices.size;
  }

  /** Banque chargée pour la voiture active (ex. `v12`, `i4civic`, `kart`). */
  get engineBank(): string {
    const first = this.engineBankProfileKey.split('|')[0] ?? '';
    if (first === 'bikeIdle' || first === 'bikeRev') return 'bike';
    return first.replace(/_.*$/, '');
  }

  init(): void {
    if (this.started) {
      this.ctx?.resume();
      return;
    }
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;

    const ctx = new Ctx();
    this.ctx = ctx;
    this.started = true;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.mix.master;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 20;
    compressor.ratio.value = 4.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;
    master.connect(compressor);
    compressor.connect(ctx.destination);
    this.master = master;

    const bus = (channel: Exclude<SoundChannel, 'master'>): GainNode => {
      const gain = ctx.createGain();
      gain.gain.value = this.mix[channel];
      gain.connect(master);
      this.buses.set(channel, gain);
      return gain;
    };
    const engineBus = bus('engine');
    const intakeBus = bus('intake');
    const exhaustBus = bus('exhaust');
    const turboBus = bus('turbo');
    this.turboBus = turboBus;
    const tyresBus = bus('tyres');
    const gravelBus = bus('gravel');
    const windBus = bus('wind');
    const effectsBus = bus('effects');

    // --- Moteur enregistré. Les prises sont sommées ici et passées dans un
    // filtre qui s'ouvre avec la charge. Pas de réverbération : elle ajoutait
    // un convolver à toutes les boucles et alourdissait le moteur audio sur
    // téléphone ; le fader moteur agit sur tout l'ensemble.
    const sampleFilter = ctx.createBiquadFilter();
    sampleFilter.type = 'lowpass';
    sampleFilter.frequency.value = 2200;
    sampleFilter.Q.value = 0.7;
    // Corps : les prises seules sont minces et nasales. Un shelf bas relève
    // les graves, un peaking adoucit la zone 2–4 kHz qui fait « essaim
    // d'abeilles » sur les petits blocs.
    const sampleShelf = ctx.createBiquadFilter();
    sampleShelf.type = 'lowshelf';
    sampleShelf.frequency.value = 110;
    sampleShelf.gain.value = 3.5;
    const samplePeak = ctx.createBiquadFilter();
    samplePeak.type = 'peaking';
    samplePeak.frequency.value = 2800;
    samplePeak.Q.value = 0.9;
    samplePeak.gain.value = -2.5;
    // Grain : saturation douce (tanh) dont la drive monte avec la charge et le
    // régime ; une compensation de sortie garde le niveau constant. Le signal
    // des prises reste sous la borne du shaper, sans écrêtage dur.
    const sampleDrive = ctx.createGain();
    sampleDrive.gain.value = 1;
    const sampleShaper = ctx.createWaveShaper();
    const sampleCurve = new Float32Array(1024);
    const sampleSat = Math.tanh(1.3);
    for (let i = 0; i < sampleCurve.length; i++) {
      const x = (i / (sampleCurve.length - 1)) * 2 - 1;
      sampleCurve[i] = Math.tanh(1.3 * x) / sampleSat;
    }
    sampleShaper.curve = sampleCurve;
    sampleShaper.oversample = '2x';
    const sampleMakeup = ctx.createGain();
    sampleMakeup.gain.value = 1;
    const sampleHighpass = ctx.createBiquadFilter();
    sampleHighpass.type = 'highpass';
    sampleHighpass.frequency.value = 30;
    const sampleBus = ctx.createGain();
    sampleBus.gain.value = 0;
    sampleFilter.connect(sampleShelf);
    sampleShelf.connect(samplePeak);
    samplePeak.connect(sampleDrive);
    sampleDrive.connect(sampleShaper);
    sampleShaper.connect(sampleMakeup);
    sampleMakeup.connect(sampleHighpass);
    sampleHighpass.connect(sampleBus);
    sampleBus.connect(engineBus);
    this.sampleFilter = sampleFilter;
    this.sampleDrive = sampleDrive;
    this.sampleMakeup = sampleMakeup;
    this.sampleBus = sampleBus;

    /** One seamlessly looped noise buffer per voice family. */
    const noise = (seconds: number): AudioBuffer => {
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
      fillSeamlessNoise(buffer.getChannelData(0), Math.floor(ctx.sampleRate * 0.4));
      return buffer;
    };
    const intakeNoise = noise(1.9);
    const exhaustNoise = noise(2.3);
    const tyreNoise = noise(2.7);
    const gravelNoise = noise(3.1);
    const windNoise = noise(4.3);
    this.noiseBuffer = noise(2.1);

    // --- Engine: one harmonic stack plus a half-order sub. No detune, no
    // inharmonic partial: every component is locked to the firing frequency,
    // so the tone cannot beat or repeat like a short sample. A soft saturator
    // gives the exhaust its rasp, and its drive is part of each engine voice.
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const driveGain = ctx.createGain();
    driveGain.gain.value = 2.2;
    const shaper = ctx.createWaveShaper();
    const driveCurve = new Float32Array(1024);
    for (let i = 0; i < driveCurve.length; i++) {
      const x = (i / (driveCurve.length - 1)) * 2 - 1;
      driveCurve[i] = Math.tanh(x * 2.4) / Math.tanh(2.4);
    }
    shaper.curve = driveCurve;
    shaper.oversample = '2x';
    const makeupGain = ctx.createGain();
    makeupGain.gain.value = 0.28;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    filter.Q.value = 0.85;
    engineGain.connect(driveGain);
    driveGain.connect(shaper);
    shaper.connect(makeupGain);
    makeupGain.connect(filter);
    filter.connect(engineBus);
    this.engineGain = engineGain;
    this.engineFilter = filter;
    this.driveGain = driveGain;
    this.makeupGain = makeupGain;

    const makeOsc = (wave: PeriodicWave, gainValue: number): { osc: OscillatorNode; gain: GainNode } => {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.frequency.value = 60;
      const gain = ctx.createGain();
      gain.gain.value = gainValue;
      osc.connect(gain);
      gain.connect(engineGain);
      osc.start();
      return { osc, gain };
    };
    const bodyWave = engineWave(ctx, 16, 1.15, 0.7);
    const edgeWave = engineWave(ctx, 26, 0.8, 0.5);
    const body = makeOsc(bodyWave, 0.5);
    const edge = makeOsc(edgeWave, 0.16);
    this.oscA = body.osc;
    this.toneEdgeGain = edge.gain;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 30;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.34;
    sub.connect(subGain);
    subGain.connect(engineGain);
    sub.start();
    this.oscSub = sub;
    this.subGain = subGain;
    this.oscB = edge.osc;

    // A slow amplitude wobble at a fraction of the firing frequency gives the
    // idle its lump without adding a second, beating pitch.
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 16;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain);
    lfoGain.connect(engineGain.gain);
    lfo.start();
    this.lfo = lfo;
    this.lfoGain = lfoGain;

    // --- Mechanical layer: valvetrain and timing noise. A V12 sounds busy, a
    // big V8 lazy, a rotary smooth; only the level and the band change.
    const mech = ctx.createBufferSource();
    mech.buffer = intakeNoise;
    mech.loop = true;
    const mechFilter = ctx.createBiquadFilter();
    mechFilter.type = 'bandpass';
    mechFilter.frequency.value = 2200;
    mechFilter.Q.value = 1.6;
    const mechGain = ctx.createGain();
    mechGain.gain.value = 0;
    mech.connect(mechFilter);
    mechFilter.connect(mechGain);
    mechGain.connect(engineBus);
    mech.start();
    this.mechGain = mechGain;
    this.mechFilter = mechFilter;

    // --- Supercharger: un souffle filtré qui suit le régime, pas un sifflet
    // électronique. L'oscillateur aigu donnait un bruit de vaisseau spatial
    // sur la Ford GT ; le compresseur volumétrique s'entend comme un flux
    // d'air mécanique, sous le moteur.
    const superSource = ctx.createBufferSource();
    superSource.buffer = intakeNoise;
    superSource.loop = true;
    const superFilter = ctx.createBiquadFilter();
    superFilter.type = 'bandpass';
    superFilter.frequency.value = 1200;
    superFilter.Q.value = 2.2;
    const superGain = ctx.createGain();
    superGain.gain.value = 0;
    superSource.connect(superFilter);
    superFilter.connect(superGain);
    superGain.connect(engineBus);
    superSource.start();
    this.superFilter = superFilter;
    this.superGain = superGain;

    // Pas de sifflement d'onduleur pour la CR-Z ni pour la F1 : dans la vraie
    // vie, le moteur électrique ne s'entend pas par-dessus le thermique. Pas
    // de sifflement de boîte non plus : il sonnait synthétique.


    // --- Intake honk: follows throttle, gets louder with engine work.
    const intake = ctx.createBufferSource();
    intake.buffer = intakeNoise;
    intake.loop = true;
    const intakeFilter = ctx.createBiquadFilter();
    intakeFilter.type = 'bandpass';
    intakeFilter.frequency.value = 950;
    intakeFilter.Q.value = 0.9;
    const intakeGain = ctx.createGain();
    intakeGain.gain.value = 0;
    intake.connect(intakeFilter);
    intakeFilter.connect(intakeGain);
    intakeGain.connect(intakeBus);
    intake.start();
    this.intakeGain = intakeGain;
    this.intakeFilter = intakeFilter;
    this.intakeBus = intakeBus;

    // --- Exhaust rasp.
    const exhaust = ctx.createBufferSource();
    exhaust.buffer = exhaustNoise;
    exhaust.loop = true;
    const exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = 'bandpass';
    exhaustFilter.frequency.value = 240;
    exhaustFilter.Q.value = 0.85;
    const exhaustGain = ctx.createGain();
    exhaustGain.gain.value = 0;
    exhaust.connect(exhaustFilter);
    exhaustFilter.connect(exhaustGain);
    exhaustGain.connect(exhaustBus);
    exhaust.start();
    this.exhaustGain = exhaustGain;
    this.exhaustFilter = exhaustFilter;

    // --- Turbo : le souffle d'air qui remplit le compresseur. Pas de sinus
    // aigu perché : c'était lui, avec le sifflet de boîte, le bruit de
    // vaisseau spatial de la RS7. Le souffle monte avec la pression et reste
    // sous le moteur.
    const spool = ctx.createBufferSource();
    spool.buffer = intakeNoise;
    spool.loop = true;
    const spoolFilter = ctx.createBiquadFilter();
    spoolFilter.type = 'bandpass';
    spoolFilter.frequency.value = 1500;
    spoolFilter.Q.value = 1.1;
    const spoolGain = ctx.createGain();
    spoolGain.gain.value = 0;
    spool.connect(spoolFilter);
    spoolFilter.connect(spoolGain);
    spoolGain.connect(turboBus);
    spool.start();
    this.spoolGain = spoolGain;

    // --- Tire squeal.
    const tire = ctx.createBufferSource();
    tire.buffer = tyreNoise;
    tire.loop = true;
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 1250;
    tireFilter.Q.value = 4.5;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0;
    tire.connect(tireFilter);
    tireFilter.connect(tireGain);
    tireGain.connect(tyresBus);
    tire.start();
    this.tireGain = tireGain;
    this.tireFilter = tireFilter;

    // --- Rolling noise: the tyres on the road at speed, under the squeal.
    const roll = ctx.createBufferSource();
    roll.buffer = tyreNoise;
    roll.loop = true;
    const rollFilter = ctx.createBiquadFilter();
    rollFilter.type = 'lowpass';
    rollFilter.frequency.value = 500;
    const rollGain = ctx.createGain();
    rollGain.gain.value = 0;
    roll.connect(rollFilter);
    rollFilter.connect(rollGain);
    rollGain.connect(tyresBus);
    roll.start();
    this.rollGain = rollGain;
    this.rollFilter = rollFilter;

    // --- Gravel / grass rumble.
    const gravel = ctx.createBufferSource();
    gravel.buffer = gravelNoise;
    gravel.loop = true;
    const gravelFilter = ctx.createBiquadFilter();
    gravelFilter.type = 'lowpass';
    gravelFilter.frequency.value = 620;
    gravelFilter.Q.value = 0.6;
    const gravelGain = ctx.createGain();
    gravelGain.gain.value = 0;
    gravel.connect(gravelFilter);
    gravelFilter.connect(gravelGain);
    gravelGain.connect(gravelBus);
    gravel.start();
    this.gravelGain = gravelGain;
    this.gravelFilter = gravelFilter;

    // --- Wind.
    const wind = ctx.createBufferSource();
    wind.buffer = windNoise;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 500;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(windBus);
    wind.start();
    this.windGain = windGain;
    this.windFilter = windFilter;

    // Les sons enregistrés sont décodés après le premier geste du joueur.
    // Pour le moteur, seule la banque de la voiture active est chargée.
    void this.loadSamples(ctx);
    this.ensureEngineBank();

    // Bursts and impacts live on the effects bus.
    this.effects = effectsBus;
    this.lastTime = ctx.currentTime;
  }

  private effects: GainNode | null = null;

  /** Decodes the provided recordings. A failed file only costs its layer. */
  private async loadSamples(ctx: AudioContext): Promise<void> {
    const base = import.meta.env.BASE_URL ?? '/';
    const urls = [...FLUTTER_SAMPLES, ...Object.values(DEER_SAMPLES)];
    await Promise.all(
      urls.map(async (path) => {
        try {
          const response = await fetch(base + path);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const data = await response.arrayBuffer();
          const buffer = await ctx.decodeAudioData(data);
          this.samples.set(path, buffer);
        } catch (error) {
          console.warn('[audio]', path, error);
        }
      }),
    );
  }

  /**
   * Charge uniquement les prises de la banque de la voiture active. Changer de
   * voiture relâche les sources et les tampons de l'ancienne banque : avec les
   * 57 boucles qui tournaient en permanence, le téléphone saccadait.
   */
  private ensureEngineBank(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sampleFilter) return;
    const profile = this.tune.samples;
    if (!profile || profile.layers.length === 0) {
      this.stopAllEngineVoices();
      this.engineBankProfileKey = '';
      this.engineBankToken++;
      this.engineBuffers.clear();
      this.engineNorms.clear();
      this.enginePending.clear();
      return;
    }
    const key = profile.layers.map((layer) => layer.sample).join('|');
    if (key === this.engineBankProfileKey) return;
    this.engineBankProfileKey = key;
    const token = ++this.engineBankToken;
    this.stopAllEngineVoices();
    this.engineBuffers.clear();
    this.engineNorms.clear();
    this.enginePending.clear();
    for (const layer of profile.layers) {
      const id = layer.sample;
      if (this.enginePending.has(id)) continue;
      this.enginePending.add(id);
      void this.loadEngineBuffer(ctx, id, token);
    }
  }

  /** Décode un MP3 de prise et calcule sa norme de lecture. */
  private async loadEngineBuffer(ctx: AudioContext, id: EngineSampleId, token: number): Promise<void> {
    const path = ENGINE_SAMPLE_FILES[id];
    try {
      if (!path) throw new Error('prise inconnue');
      const base = import.meta.env.BASE_URL ?? '/';
      const response = await fetch(base + path);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (token !== this.engineBankToken || this.ctx !== ctx) return;
      this.engineBuffers.set(id, buffer);
      const rms = bufferRms(buffer);
      const trim = ENGINE_SAMPLE_LOUDNESS_TRIMS[id] ?? 1;
      const norm = Math.min(3, Math.max(0.25, 0.075 / Math.max(0.0001, rms))) * trim;
      this.engineNorms.set(id, norm);
    } catch (error) {
      console.warn('[audio]', path, error);
    } finally {
      if (token === this.engineBankToken) this.enginePending.delete(id);
    }
  }

  /** Éteint une source en douceur puis la libère. */
  private retireEngineVoice(ctx: AudioContext, node: EngineVoiceNode, fade = 0.05): void {
    const now = ctx.currentTime;
    const source = node.source;
    try {
      node.gain.gain.cancelScheduledValues(now);
      node.gain.gain.setTargetAtTime(0, now, Math.max(0.01, fade));
      source.stop(now + fade * 6 + 0.08);
    } catch {
      try {
        source.stop();
      } catch {
        // Source déjà arrêtée.
      }
    }
    source.onended = () => {
      this.retiring.delete(source);
      try {
        node.gain.disconnect();
      } catch {
        // Déjà déconnectée.
      }
    };
    this.retiring.add(source);
    while (this.retiring.size > 4) {
      const oldest = this.retiring.values().next().value;
      if (!oldest) break;
      this.retiring.delete(oldest);
      try {
        oldest.stop();
      } catch {
        // Déjà arrêtée.
      }
    }
  }

  private stopAllEngineVoices(fade = 0.05): void {
    const ctx = this.ctx;
    if (!ctx) {
      this.engineVoices.clear();
      return;
    }
    for (const node of this.engineVoices.values()) this.retireEngineVoice(ctx, node, fade);
    this.engineVoices.clear();
  }

  /** Applies the current garage spec: engine voice, turbo, gearbox, pops. */
  configure(tune: EngineTune): void {
    // Un fart de DSG ou un flutter lancé sur la voiture précédente ne doit pas
    // finir sur la suivante. On coupe les one-shots encore programmés.
    for (const source of this.oneShots) {
      try {
        source.stop();
      } catch {
        // Source déjà terminée : rien à faire.
      }
    }
    this.oneShots.clear();
    this.tune = {
      ...tune,
      idle: tune.idle ?? 900,
      pops: tune.pops ?? 0,
      dsg: tune.dsg ?? 0,
      pulsesPerRev: tune.pulsesPerRev ?? tune.cylinders * 0.5,
      voice: tune.voice ?? ENGINE_VOICES.inlineFour,
    };
    // A car switch must not fire a shift or a lift event on the next frame.
    // Ce bloc passe avant le garde `!ctx` : configurer avant `init` doit
    // quand même laisser le bon ralenti aux boucles qui vont démarrer.
    this.boost = 0;
    this.prevGear = -1;
    this.prevThrottle = 0;
    this.prevRpm = this.tune.idle ?? 900;
    this.lastLift = -10;
    this.lastBurble = 0;
    this.lifted = false;
    const ctx = this.ctx;
    if (!ctx) return;
    const voice = this.tune.voice ?? ENGINE_VOICES.inlineFour;
    const now = ctx.currentTime;
    // Libère les prises de la voiture précédente et charge la nouvelle banque.
    this.ensureEngineBank();

    // New harmonic stacks for the new engine. The frequency is set every
    // frame; only the colour changes here.
    this.oscA?.setPeriodicWave(
      engineWave(ctx, voice.harmonics, voice.rolloff, voice.evenWeight),
    );
    this.oscB?.setPeriodicWave(
      engineWave(ctx, voice.edgeHarmonics, voice.rolloff * 0.9, voice.evenWeight * 0.8),
    );
    this.subGain?.gain.setTargetAtTime(voice.sub, now, 0.08);
    this.lfoGain?.gain.setTargetAtTime(voice.lope, now, 0.1);
    this.driveGain?.gain.setTargetAtTime(1 + voice.drive * 5, now, 0.08);
    this.makeupGain?.gain.setTargetAtTime(0.35 / (1 + voice.drive * 1.2), now, 0.08);
    this.mechFilter?.frequency.setTargetAtTime(voice.mechHz, now, 0.08);
    this.mechFilter?.Q.setTargetAtTime(voice.mechQ, now, 0.1);
    this.intakeFilter?.frequency.setTargetAtTime(voice.intakeHz, now, 0.08);
    this.intakeFilter?.Q.setTargetAtTime(voice.intakeQ, now, 0.1);
    this.exhaustFilter?.frequency.setTargetAtTime(voice.exhaustHz, now, 0.08);
    this.exhaustFilter?.Q.setTargetAtTime(voice.exhaustQ, now, 0.1);
    if (this.engineFilter) this.engineFilter.Q.setTargetAtTime(0.7 + voice.drive * 0.8, now, 0.1);

    if (!this.tune.turbo) this.spoolGain?.gain.setTargetAtTime(0, now, 0.05);
    if (!this.tune.supercharger) this.superGain?.gain.setTargetAtTime(0, now, 0.05);
  }

  /** Moves one channel of the mix; the rest keeps playing. */
  setChannel(channel: SoundChannel, value: number): void {
    this.mix[channel] = clampChannel(value, DEFAULT_MIX[channel]);
    const ctx = this.ctx;
    if (!ctx) return;
    if (channel === 'master') {
      if (!this.muted && this.master) {
        this.master.gain.setTargetAtTime(this.mix.master, ctx.currentTime, 0.04);
      }
      return;
    }
    const bus = this.buses.get(channel);
    bus?.gain.setTargetAtTime(this.mix[channel], ctx.currentTime, 0.04);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.mix.master, this.ctx.currentTime, 0.05);
    }
  }

  get isMuted(): boolean {
    return this.muted;
  }

  update(params: {
    rpm: number;
    throttle: number;
    speed: number;
    slip: number;
    gear: number;
    grounded: boolean;
    limiter: boolean;
    /** Surface roughness 0..1 from the world. */
    roughness: number;
    /** Dirty = dirt or grass, for the rumble. */
    offRoad: boolean;
  }): void {
    const ctx = this.ctx;
    if (!ctx || !this.engineGain || !this.oscA || !this.oscB || !this.oscSub) return;
    const now = ctx.currentTime;
    const dt = Math.max(0.001, Math.min(0.1, now - this.lastTime));
    this.lastTime = now;
    const { rpm, throttle, speed, slip, gear, grounded, limiter, roughness, offRoad } = params;
    const tune = this.tune;

    // --- Boost: builds with throttle and revs, dumps the moment you lift.
    const spool = Math.min(1, Math.max(0, (rpm - 1800) / 3200));
    const target = tune.turbo ? throttle * spool : 0;
    const rate = target > this.boost ? 0.32 : 0.55;
    this.boost += (target - this.boost) * Math.min(1, dt * rate * 10);

    // --- Engine tone. The firing frequency comes from the real architecture:
    // six pulses per turn for the V12, four for the V8, three for the flat-6,
    // two for the four, 1.5 for the three-cylinder, one for the two-stroke kart.
    const voice = tune.voice ?? ENGINE_VOICES.inlineFour;
    const pulsesPerRev = Math.max(0.5, tune.pulsesPerRev ?? tune.cylinders * 0.5);
    const firing = firingFrequency(rpm, pulsesPerRev);
    this.oscA.frequency.setTargetAtTime(firing, now, 0.03);
    this.oscB.frequency.setTargetAtTime(firing, now, 0.03);
    this.oscSub.frequency.setTargetAtTime(firing * 0.5, now, 0.035);
    this.lfo?.frequency.setTargetAtTime(firing * voice.lopeRatio, now, 0.05);

    const load = Math.max(0.12, throttle);
    const idle = tune.idle ?? 900;
    const rpmFactor = Math.min(
      1,
      Math.max(0, (rpm - idle * 0.75) / Math.max(1, tune.redline - idle)),
    );
    const openExhaust = tune.exhaustLevel * 0.045;
    // A limiter cuts the ignition in 70 ms blocks: the engine has to sound like
    // it is hitting a wall, not like it is still pulling.
    const limiterCut =
      limiter && throttle > 0.25 && Math.floor(now / 0.07) % 2 === 0 ? 0.3 : 1;

    // --- Moteur enregistré : uniquement la banque de la voiture active.
    // De nouvelles prises démarrent quand elles entrent dans le fondu, et les
    // anciennes s'éteignent quand elles en sortent. Deux sources actives au
    // plus : c'est ce qui tient sur un téléphone sans saccader.
    const loadedSamples = new Set(this.engineBuffers.keys());
    // Le fondu entre les deux prises glisse lentement (±0,22) : à régime
    // constant, ce sont deux enregistrements qui se relaient, pas un seul qui
    // répète. Deux boucles de longueurs différentes ne se retrouvent jamais
    // ensemble au même moment.
    this.breath += dt;
    // Trois sinusoïdes de périodes non multiples : le fondu entre les deux
    // prises voisines ne revient pas sur le même rythme, donc le bouclage de
    // 2,5 s ne s'entend pas comme un battement régulier.
    const drift =
      0.5 * Math.sin(this.breath * 0.44 + 0.9) +
      0.3 * Math.sin(this.breath * 0.79 + 2.1) +
      0.2 * Math.sin(this.breath * 0.27 + 0.4);
    // Micro-variation de hauteur commune aux prises : le régime ne gèle jamais
    // au hertz près, ce qui rend la répétition de boucle inaudible. Trois
    // termes (≈±0,9 %) cassent la périodicité sans faire glisser la note.
    const wobble =
      1 +
      0.0045 * Math.sin(this.breath * 1.13 + 0.4) +
      0.003 * Math.sin(this.breath * 2.71 + 1.9) +
      0.0015 * Math.sin(this.breath * 0.47 + 2.3);
    for (const [id, node] of this.engineVoices) {
      const anchor = Math.max(1, ENGINE_SAMPLE_ANCHORS[id]);
      const pulses = ENGINE_SAMPLE_PULSES[id] ?? 1;
      node.rate = node.targetRate * wobble;
      node.phase =
        (node.phase + 2 * Math.PI * ((anchor * pulses) / 60) * node.rate * dt) % (2 * Math.PI);
      node.source.playbackRate.setTargetAtTime(node.rate, now, 0.025);
    }
    const sampleVoices = tune.samples
      ? engineSampleMix(tune.samples, rpm, loadedSamples, drift)
      : [];
    // Phase de référence : celle de la prise déjà en cours la plus forte, ou 0
    // (début de cycle, les fichiers sont alignés en phase) si aucune ne joue.
    // Une nouvelle prise démarre à cette phase : le fondu additionne deux
    // timbres au lieu de les faire se battre.
    let referencePhase = 0;
    let referenceGain = -1;
    for (const voice of sampleVoices) {
      const node = this.engineVoices.get(voice.sample);
      if (node && voice.gain > referenceGain) {
        referenceGain = voice.gain;
        referencePhase = node.phase;
      }
    }
    const usedSamples = new Set<EngineSampleId>();
    let sampleLoad = 0;
    for (const voice of sampleVoices) {
      const id = voice.sample;
      let node = this.engineVoices.get(id);
      if (!node) {
        const buffer = this.engineBuffers.get(id);
        if (!buffer) continue;
        const anchor = Math.max(1, ENGINE_SAMPLE_ANCHORS[id]);
        const pulses = ENGINE_SAMPLE_PULSES[id] ?? 1;
        const firing = Math.max(1, (anchor * pulses) / 60);
        // Décalage dans la boucle pour tomber sur la phase de référence : une
        // fraction de cycle d'allumage, plus courte qu'une période.
        const offset = Math.max(0, Math.min((referencePhase / (2 * Math.PI)) / firing, buffer.duration - 0.01));
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.playbackRate.value = voice.rate * wobble;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(gain);
        if (this.sampleFilter) gain.connect(this.sampleFilter);
        source.start(now, offset);
        node = {
          source,
          gain,
          norm: this.engineNorms.get(id) ?? 1,
          rate: voice.rate * wobble,
          targetRate: voice.rate,
          phase: referencePhase,
        };
        this.engineVoices.set(id, node);
      }
      usedSamples.add(id);
      sampleLoad += voice.gain;
      node.targetRate = voice.rate;
      node.gain.gain.setTargetAtTime(voice.gain * node.norm, now, 0.05);
    }
    // Une prise sortie du fondu s'éteint puis se libère.
    for (const [id, node] of this.engineVoices) {
      if (usedSamples.has(id)) continue;
      this.engineVoices.delete(id);
      this.retireEngineVoice(ctx, node);
    }
    // La charge compte plus que le régime : un moteur au ralenti ou au lever
    // de pied est nettement plus discret qu'à pleine ouverture. L'ancienne
    // plage (0,72 à 1,06) gardait le même volume dans les deux cas et donnait
    // un moteur « enregistré », pas un moteur qu'on conduit.
    const sampleLevel =
      (0.64 + rpmFactor * 0.42) *
      (0.6 + throttle * 0.45) *
      (grounded ? 1 : 0.7) *
      limiterCut;
    const sampleTarget = Math.min(1, sampleLoad) * sampleLevel;
    this.sampleFade += (sampleTarget - this.sampleFade) * Math.min(1, dt * 4);
    // Respiration lente : deux sinusoïdes de périodes non multiples, ±0,3 dB.
    // Un régime stable ne rejoue donc jamais exactement le même niveau, et la
    // boucle s'entend beaucoup moins — c'est le souffle irrégulier d'un vrai
    // moteur, pas un volume qui bouge.
    const breath =
      1 +
      0.04 * Math.sin(this.breath * 0.83) +
      0.02 * Math.sin(this.breath * 1.97 + 1.3) +
      0.015 * Math.sin(this.breath * 2.63 + 0.7);
    if (this.sampleBus) this.sampleBus.gain.setTargetAtTime(this.sampleFade * breath, now, 0.06);
    if (this.sampleDrive && this.sampleMakeup) {
      // Même loi que le prototype d'écoute : le grain monte avec la charge et
      // le régime, la sortie compense pour garder le niveau perçu.
      const drive = 1 + throttle * 0.35 + rpmFactor * 0.25;
      this.sampleDrive.gain.setTargetAtTime(drive, now, 0.06);
      this.sampleMakeup.gain.setTargetAtTime(1 / (1 + 0.18 * (drive - 1)), now, 0.06);
    }
    if (this.sampleFilter) {
      // La base du filtre vient de la voix du moteur : un flat-6 reste plus
      // clair qu'un V8, même quand les deux jouent une boucle proche.
      const base = 1200 + (voice.filterBase ?? 800) * 0.45;
      // Papillon fermé : le haut du spectre se referme. C'est ce contraste
      // qui distingue une accélération d'un lever de pied, plus encore que le
      // volume.
      const sampleCutoff =
        (base +
          throttle * 4800 +
          rpmFactor * (2200 + throttle * 4200) +
          tune.engineLevel * 260) *
        // Le timbre respire lui aussi : le haut du spectre se promène de
        // quelques pour cent, sur une période qui n'est pas celle des boucles.
        (1 + 0.05 * Math.sin(this.breath * 0.61 + 0.7));
      this.sampleFilter.frequency.setTargetAtTime(
        Math.min(16000, Math.max(700, sampleCutoff)),
        now,
        0.07,
      );
    }
    // La synthèse descend dès que les prises sont là, mais garde le grave et
    // la fréquence d'allumage : elle est le filet si un fichier manque.
    const presence = sampleLoad > 0 ? Math.min(1, sampleLoad * 1.25) : 0;
    this.synthFade += (presence - this.synthFade) * Math.min(1, dt * 4);
    const synthScale = 1 - 0.96 * this.synthFade;
    this.engineGain.gain.setTargetAtTime(
      (0.035 + rpmFactor * 0.085 + openExhaust * 0.3) *
        (grounded ? 1 : 0.55) *
        (0.58 + load * 0.42) *
        limiterCut *
        synthScale,
      now,
      0.04,
    );
    // Le bord harmonique de la synthèse suit le même effacement que le reste :
    // sans cela, un résidu de dent de scie restait au-dessus des prises et
    // redonnait l'impression d'un moteur généré.
    this.toneEdgeGain?.gain.setTargetAtTime(
      voice.edge * (0.55 + throttle * 0.45) * (0.75 + rpmFactor * 0.25) * synthScale,
      now,
      0.06,
    );
    if (this.engineFilter) {
      this.engineFilter.frequency.setTargetAtTime(
        voice.filterBase + rpmFactor * voice.filterSpan + throttle * 450 + tune.engineLevel * 220,
        now,
        0.06,
      );
    }
    if (this.driveGain) {
      this.driveGain.gain.setTargetAtTime(
        1 + voice.drive * 5 + rpmFactor * 1.5,
        now,
        0.06,
      );
    }
    if (this.mechGain && this.mechFilter) {
      this.mechFilter.frequency.setTargetAtTime(voice.mechHz + rpmFactor * 700, now, 0.08);
      this.mechGain.gain.setTargetAtTime(
        voice.mech *
          (0.3 + rpmFactor * 0.9) *
          (0.45 + throttle * 0.55) *
          (grounded ? 1 : 0.4) *
          (1 - 0.45 * this.synthFade),
        now,
        0.06,
      );
    }
    if (this.intakeGain) {
      this.intakeGain.gain.setTargetAtTime(
        (0.008 + rpmFactor * 0.028) *
          throttle *
          (1 + tune.engineLevel * 0.35) *
          (1 - 0.55 * this.synthFade),
        now,
        0.05,
      );
    }
    if (this.intakeFilter) {
      this.intakeFilter.frequency.setTargetAtTime(
        voice.intakeHz + rpmFactor * voice.intakeSpan + throttle * 250,
        now,
        0.07,
      );
    }
    if (this.exhaustGain) {
      this.exhaustGain.gain.setTargetAtTime(
        (0.006 + throttle * 0.045 * (0.3 + rpmFactor)) *
          (1 + tune.exhaustLevel * 0.55) *
          (1 - 0.55 * this.synthFade),
        now,
        0.05,
      );
    }
    if (this.exhaustFilter) {
      // The rasp is a resonance of the exhaust, so its band follows the firing
      // frequency instead of sitting at a fixed 240 Hz: a fixed band thins out
      // as the engine revs and leaves a whistle behind.
      this.exhaustFilter.frequency.setTargetAtTime(
        voice.exhaustHz + firing * voice.exhaustTrack,
        now,
        0.05,
      );
    }
    if (this.spoolGain) {
      this.spoolGain.gain.setTargetAtTime(
        tune.turbo ? this.boost * (0.005 + throttle * 0.01) : 0,
        now,
        0.08,
      );
    }
    if (this.superGain && this.superFilter) {
      // Bande étroite autour de 500–2 400 Hz : le compresseur s'entend comme
      // un flux d'air, sans la note fixe qui ressemblait à un vaisseau.
      this.superFilter.frequency.setTargetAtTime(500 + rpm * 0.32 + throttle * 120, now, 0.06);
      this.superGain.gain.setTargetAtTime(
        tune.supercharger
          ? (0.012 + rpmFactor * 0.018) * (0.3 + throttle * 0.7) * (grounded ? 1 : 0.6)
          : 0,
        now,
        0.08,
      );
    }
    if (this.tireGain) {
      const squeal = offRoad
        ? 0
        : Math.min(1, Math.max(0, (Math.abs(slip) - 0.12) / 0.35));
      this.tireGain.gain.setTargetAtTime(squeal * 0.12 * Math.min(1, speed / 18), now, 0.06);
    }
    if (this.tireFilter) {
      this.tireFilter.frequency.setTargetAtTime(
        1000 + Math.min(1, Math.abs(slip)) * 1200 + speed * 4,
        now,
        0.08,
      );
    }
    if (this.rollGain) {
      this.rollGain.gain.setTargetAtTime(
        grounded && !offRoad ? Math.min(0.028, speed * 0.00055) : 0,
        now,
        0.1,
      );
    }
    if (this.rollFilter) {
      this.rollFilter.frequency.setTargetAtTime(350 + speed * 6, now, 0.1);
    }
    if (this.gravelGain) {
      this.gravelGain.gain.setTargetAtTime(
        offRoad ? roughness * 0.085 * Math.min(1, speed / 9) : 0,
        now,
        0.09,
      );
    }
    if (this.gravelFilter) {
      this.gravelFilter.frequency.setTargetAtTime(
        420 + speed * 8 + roughness * 200,
        now,
        0.1,
      );
    }
    if (this.windGain) {
      this.windGain.gain.setTargetAtTime(Math.min(0.12, (speed * speed) / 38000), now, 0.1);
    }
    if (this.windFilter) {
      this.windFilter.frequency.setTargetAtTime(320 + speed * 10, now, 0.1);
    }
    // --- Events -----------------------------------------------------------
    const pops = tune.pops ?? 0;
    const dsg = tune.dsg ?? 0;
    // Upshift under load: the gearbox decides the sound. A dual clutch farts
    // and lights the exhaust; a sequential box barks; a manual just cuts; a
    // kart does nothing at all.
    if (gear > this.prevGear && this.prevThrottle > 0.35 && this.prevGear > 0) {
      const kind = shiftVoice(tune.transmission, dsg);
      if (kind === 'dsg') {
        this.dsgFart(this.prevThrottle, this.prevRpm, dsg);
        if (pops > 0.15) {
          this.bang(
            (0.35 + pops * 0.5) * (0.5 + Math.min(0.5, this.prevRpm / 9000)),
            0.05 + Math.random() * 0.04,
          );
        }
      } else if (kind === 'bark') {
        // A quickshifter or a sequential box cuts the ignition for a few
        // milliseconds: one hard bark through the open pipe, no fart.
        this.bang(0.25 + Math.min(0.35, this.prevRpm / 12000), 0.02);
        if (tune.turbo) {
          this.burst({
            freq: 1200,
            q: 1.1,
            type: 'bandpass',
            gain: 0.025,
            decay: 0.07,
            output: this.intakeBus,
          });
        }
      } else if (kind === 'thump' && pops > 0.25 && this.prevRpm > 4800) {
        // A manual car at full throttle: a small ignition cut, not a DSG fart.
        this.bang(0.1 + pops * 0.2, 0.03);
      }
    } else if (
      gear < this.prevGear &&
      this.prevGear > 1 &&
      pops > 0.3 &&
      this.prevRpm > 3800
    ) {
      // Un rétrogradage sur une ligne libérée crache un coup sec, pas un fart.
      this.bang(0.12 + pops * 0.2, 0.01);
    }
    // Lift off at revs: overrun bangs, wastegate chatter and turbo flutter.
    // The pedals are smoothed, so a lift never crosses from 1 to 0 in a single
    // frame: the old test needed exactly that, which is why no pop and no
    // "stu stu stu" ever played. Crossing a threshold once is what fires.
    if (throttle < 0.5 && this.prevThrottle >= 0.5 && !this.lifted) {
      this.lifted = true;
      if (this.prevRpm > 3200 && now - this.lastLift > 0.9) {
        this.lastLift = now;
        const strength = Math.min(1, (this.prevRpm - 2600) / 3800);
        if (pops > 0.05) {
          this.pops(1 + Math.round(strength * (1 + pops * 6)), strength * pops);
        }
        // Both turbo voices stay: the blow-off "psh" and the recorded surge.
        if (this.boost > 0.18) this.blowOff(this.boost);
        if (tune.turbo && this.boost > 0.1) this.flutter(this.boost);
      }
    }
    if (throttle > 0.62) this.lifted = false;
    // Overrun burble: a big turbo engine keeps crackling while the revs fall,
    // but never becomes a machine gun.
    if (
      this.lifted &&
      pops > 0.35 &&
      throttle < 0.2 &&
      this.prevRpm > 4200 &&
      speed > 4 &&
      now - this.lastBurble > 0.3 + Math.random() * 0.18
    ) {
      this.lastBurble = now;
      this.bang(0.16 + pops * 0.24, 0);
    }
    // Bouncing off the limiter: a hard ignition cut, plus anti-lag bangs only
    // on the cars that have them.
    if (limiter && throttle > 0.35 && now - this.lastPop > 0.16) {
      this.lastPop = now;
      this.popCount = (this.popCount + 3) % 3;
      if (pops > 0.05 && this.popCount === 0) this.pops(1, 0.5 + pops * 0.5);
      if (pops > 0.4 && this.boost > 0.3 && Math.random() > 0.55) {
        this.burst({
          freq: 2600,
          q: 1.2,
          type: 'bandpass',
          gain: 0.045 + this.boost * 0.045,
          decay: 0.035,
        });
      }
    }

    this.prevGear = gear;
    this.prevThrottle = throttle;
    this.prevRpm = rpm;
  }

  /**
   * The BRAP of a dual-clutch upshift. A filtered noise burst only ever sounds
   * like a hiss, so the fart is a saw whose pitch collapses through a resonant
   * lowpass, with the clutch slap on top.
   */
  private dsgFart(throttle: number, rpm: number, amount = 1): void {
    const ctx = this.ctx;
    const output = this.effects;
    if (!ctx || !output) return;
    this.events++;
    const strength = (1 + throttle * 0.45) * Math.max(0.2, amount);
    const now = ctx.currentTime;
    const base = 96 + Math.min(1, rpm / 8000) * 46;

    const osc = ctx.createOscillator();
    this.track(osc);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base * 1.15, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.52, now + 0.11);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 7;
    filter.frequency.setValueAtTime(780, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.12);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.3 * strength, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    osc.start(now);
    osc.stop(now + 0.15);

    // The clutch pack takes up the torque with a low, short thump. Without it
    // the fart sounds like a buzzer instead of a gearbox.
    const thump = ctx.createOscillator();
    this.track(thump);
    thump.type = 'sine';
    thump.frequency.setValueAtTime(78, now);
    thump.frequency.exponentialRampToValueAtTime(36, now + 0.12);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.24 * strength, now + 0.006);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    thump.connect(thumpGain);
    thumpGain.connect(output);
    thump.start(now);
    thump.stop(now + 0.16);

    this.burst({ freq: 1400, q: 1.6, type: 'bandpass', gain: 0.05 * strength, decay: 0.03 });
  }

  /**
   * One exhaust bang: the crack of the ignition, the thump of the pressure
   * wave, and a little grit in between.
   */
  private bang(strength: number, delay = 0): void {
    const ctx = this.ctx;
    const output = this.effects;
    if (!ctx || !output) return;
    this.events++;
    const now = ctx.currentTime + delay;
    // Un vrai pop d'échappement est sourd et court : le corps vient d'un
    // souffle filtré bas, l'arête n'est qu'un petit craquement au-dessus, et
    // la pression ajoute un coup de grave. L'ancienne version, très aiguë et
    // longue, sonnait comme un pétard.
    this.burst({
      freq: 160 + Math.random() * 120,
      q: 0.8,
      type: 'lowpass',
      gain: 0.46 * strength,
      decay: 0.07 + Math.random() * 0.035,
      attack: 0.002,
      delay,
    });
    this.burst({
      freq: 750 + Math.random() * 750,
      q: 0.9,
      type: 'bandpass',
      gain: 0.15 * strength,
      decay: 0.02 + Math.random() * 0.01,
      attack: 0.001,
      delay,
    });
    const osc = ctx.createOscillator();
    this.track(osc);
    osc.type = 'sine';
    const start = now;
    osc.frequency.setValueAtTime(88 + Math.random() * 34, start);
    osc.frequency.exponentialRampToValueAtTime(40, start + 0.09);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.22 * strength, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.1);
    osc.connect(gain);
    gain.connect(output);
    osc.start(start);
    osc.stop(start + 0.115);
  }

  /**
   * Overrun pops : une à trois détonations espacées et inégales, jamais une
   * rafale de mitraillette. Chaque coup a son propre retard et sa force.
   */
  private pops(count: number, strength: number): void {
    if (!this.ctx) return;
    const shots = Math.min(3, Math.max(1, Math.round(count * 0.5)));
    const base = Math.max(0.1, strength);
    let delay = 0;
    for (let i = 0; i < shots; i++) {
      const power = base * (0.75 + Math.random() * 0.35) * (i === 0 ? 1 : 0.82);
      this.bang(power, delay);
      delay += 0.11 + Math.random() * 0.17;
    }
  }

  /** Blow-off "psh" with the compressor chirping under it. The recorded surge
   * is triggered by the caller, so a lift never plays it twice. */
  private blowOff(boost: number): void {
    if (!this.ctx) return;
    this.events++;
    const output = this.turboBus;
    this.burst({
      freq: 1900,
      q: 0.8,
      type: 'bandpass',
      gain: 0.08 + boost * 0.08,
      decay: 0.14,
      attack: 0.006,
      sweepTo: 900,
      output,
    });
    const chirps = 4 + Math.round(boost * 4);
    for (let i = 0; i < chirps; i++) {
      this.burst({
        freq: 2400 - i * 120,
        q: 2.6,
        type: 'bandpass',
        gain: 0.04 * (1 - i / (chirps + 2)),
        decay: 0.03,
        attack: 0.002,
        delay: 0.03 + i * 0.042,
        output,
      });
    }
  }

  /**
   * The recorded compressor surge. It is a decaying burst, so it is played as a
   * one-shot at whatever pitch the boost asks for; the two recordings alternate
   * so two lifts in a row do not sound copy-pasted.
   */
  private flutter(boost: number): void {
    const ctx = this.ctx;
    // On the turbo bus, not the effects one: the flutter is the turbo voice, so
    // its fader has to move it and nothing else.
    const output = this.turboBus;
    if (!ctx || !output) return;
    const path = FLUTTER_SAMPLES[this.flutterFlip ? 1 : 0];
    this.flutterFlip = !this.flutterFlip;
    const buffer = this.samples.get(path);
    if (!buffer) return;
    this.events++;
    const now = ctx.currentTime;
    const rate = 0.88 + boost * 0.4 + Math.random() * 0.06;
    const source = ctx.createBufferSource();
    this.track(source);
    source.buffer = buffer;
    source.playbackRate.value = rate;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 5200 + boost * 2400;
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    // Audible on a lift without sitting on top of everything: the default
    // turbo channel sits well under the engine now, and the player has a fader.
    const peak = 0.4 + boost * 0.3;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.015);
    gain.gain.setValueAtTime(peak, now + 0.35 / rate);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + buffer.duration / rate);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    source.start(now);
    source.stop(now + buffer.duration / rate + 0.05);
  }

  /** Suit une source one-shot pour pouvoir la couper au changement de voiture. */
  private track<T extends AudioScheduledSourceNode>(source: T): T {
    this.oneShots.add(source);
    source.onended = () => this.oneShots.delete(source);
    return source;
  }

  /** One filtered noise burst with an attack/decay envelope. */
  private burst(opts: {
    freq: number;
    q?: number;
    type?: NoiseKind;
    gain: number;
    decay: number;
    attack?: number;
    delay?: number;
    sweepTo?: number;
    /** Overrides the effects bus, for a voice that belongs to another fader. */
    output?: AudioNode | null;
  }): void {
    const ctx = this.ctx;
    const output = opts.output ?? this.effects;
    const buffer = this.noiseBuffer;
    if (!ctx || !output || !buffer) return;

    const source = ctx.createBufferSource();
    this.track(source);
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'bandpass';
    filter.frequency.value = opts.freq;
    filter.Q.value = opts.q ?? 1;
    const gain = ctx.createGain();

    const start = ctx.currentTime + (opts.delay ?? 0);
    const attack = opts.attack ?? 0.003;
    const peak = Math.max(0.001, opts.gain);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + attack + opts.decay);
    if (opts.sweepTo) {
      filter.frequency.setValueAtTime(opts.freq, start);
      filter.frequency.exponentialRampToValueAtTime(opts.sweepTo, start + attack + opts.decay);
    }

    source.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    source.start(start, Math.random() * (buffer.duration - 0.1));
    source.stop(start + attack + opts.decay + 0.02);
  }

  /**
   * The clutch dumped at the lever: a hard metallic clack, the spring letting
   * go, then the chain snatching as the rear wheel takes the torque. Three
   * bursts rather than a sample, so the pitch moves with every attempt.
   */
  clutchBang(strength = 1): void {
    if (!this.ctx) return;
    this.events++;
    const hit = Math.max(0.15, Math.min(1, strength));
    // Lever and basket: bright, very short.
    this.burst({
      freq: 2300 + Math.random() * 1200,
      q: 1.6,
      gain: 0.05 * hit,
      decay: 0.035 + Math.random() * 0.02,
    });
    // Pressure plate and springs: the body of the clack.
    this.burst({
      freq: 720 + Math.random() * 180,
      q: 2.2,
      gain: 0.045 * hit,
      decay: 0.07 + Math.random() * 0.03,
    });
    // Case thump, well under the engine so it does not read as an impact.
    this.burst({
      freq: 190,
      q: 0.9,
      type: 'lowpass',
      gain: 0.055 * hit,
      decay: 0.11,
    });
    // Chain taking up the slack a moment later.
    this.burst({
      freq: 1500 + Math.random() * 400,
      q: 0.7,
      type: 'highpass',
      gain: 0.016 * hit,
      decay: 0.16,
      delay: 0.035,
    });
  }

  /** Tail unit grinding the road: a short bright scrape, not a crash. */
  scrape(strength: number): void {
    if (!this.ctx) return;
    this.events++;
    this.burst({
      freq: 2600 + Math.random() * 1800,
      q: 0.8,
      type: 'highpass',
      gain: 0.012 + strength * 0.022,
      decay: 0.07 + Math.random() * 0.05,
    });
    this.burst({
      freq: 780 + Math.random() * 260,
      q: 1.5,
      gain: 0.01 + strength * 0.014,
      decay: 0.1 + Math.random() * 0.06,
    });
  }

  impact(strength: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.effects || !this.noiseBuffer) return;
    const source = ctx.createBufferSource();
    this.track(source);
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(Math.min(0.45, strength * 0.3), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.effects);
    source.start(now);
    source.stop(now + 0.3);
  }

  /** Sortie stéréo pour les voix du décor ; retombe sur les effets si absente. */
  private panned(pan: number): AudioNode | null {
    const ctx = this.ctx;
    const output = this.effects;
    if (!ctx || !output) return null;
    if (typeof ctx.createStereoPanner !== 'function') return output;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    panner.connect(output);
    return panner;
  }

  /** Sons de la bête sur le bus d'effets, spatialisés sauf le screamer. */
  deerSound(event: keyof typeof DEER_SAMPLES, pan = 0, strength = 1): number {
    const ctx = this.ctx;
    const buffer = this.samples.get(DEER_SAMPLES[event]);
    const output = this.panned(pan);
    if (!ctx || !buffer || !output) return 0;
    if (event === 'caught') this.stopDeerSounds();
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = Math.max(0, Math.min(1, strength));
    source.connect(gain);
    gain.connect(output);
    this.deerVoices.add(source);
    source.onended = () => this.deerVoices.delete(source);
    source.start();
    this.events++;
    return buffer.duration;
  }

  stopDeerSounds(): void {
    for (const voice of this.deerVoices) voice.stop();
    this.deerVoices.clear();
  }

  /**
   * Brame du cerf : un souffle grave et nasal, avec un vibrato lent. Ce n'est
   * pas un cri d'animal de dessin animé : le fondamental reste sous 130 Hz et
   * le formant descend avec lui, comme une gorge qui se referme.
   */
  deerCall(pan = 0, strength = 1): void {
    const ctx = this.ctx;
    const output = this.panned(pan);
    if (!ctx || !output) return;
    this.events++;
    const level = Math.max(0.05, Math.min(1, strength));
    const now = ctx.currentTime;
    const base = 104 + Math.random() * 18;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.72, now + 0.62);

    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 17 + Math.random() * 5;
    const vibratoGain = ctx.createGain();
    vibratoGain.gain.value = 2.4;
    vibrato.connect(vibratoGain);
    vibratoGain.connect(osc.frequency);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.Q.value = 4.2;
    formant.frequency.setValueAtTime(560, now);
    formant.frequency.exponentialRampToValueAtTime(320, now + 0.68);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.2 * level, now + 0.07);
    gain.gain.setValueAtTime(0.2 * level, now + 0.38);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.78);

    osc.connect(formant);
    formant.connect(gain);
    gain.connect(output);
    osc.start(now);
    vibrato.start(now);
    osc.stop(now + 0.8);
    vibrato.stop(now + 0.8);

    // Souffle rauque sous la voix.
    this.burst({
      freq: 780,
      q: 0.8,
      type: 'bandpass',
      gain: 0.035 * level,
      attack: 0.05,
      decay: 0.55,
      sweepTo: 300,
      output,
    });
  }

  /**
   * Choc avec le cerf : le poids du corps, un craquement d'os et une plainte
   * courte. Séparé de `impact` pour que le choc organique ne se confonde pas
   * avec celui d'une barrière.
   */
  deerHit(strength = 1, pan = 0): void {
    const ctx = this.ctx;
    const output = this.panned(pan);
    if (!ctx || !output) return;
    this.events++;
    const level = Math.max(0.1, Math.min(1, strength));
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(92, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.24);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.exponentialRampToValueAtTime(0.34 * level, now + 0.008);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    thud.connect(thudGain);
    thudGain.connect(output);
    thud.start(now);
    thud.stop(now + 0.32);

    this.burst({
      freq: 1500 + Math.random() * 700,
      q: 0.9,
      type: 'bandpass',
      gain: 0.12 * level,
      decay: 0.09,
      output,
    });
    this.burst({
      freq: 260,
      q: 1.4,
      type: 'lowpass',
      gain: 0.16 * level,
      decay: 0.18,
      output,
    });

    const cry = ctx.createOscillator();
    cry.type = 'sawtooth';
    cry.frequency.setValueAtTime(430, now + 0.03);
    cry.frequency.exponentialRampToValueAtTime(190, now + 0.32);
    const cryGain = ctx.createGain();
    cryGain.gain.setValueAtTime(0.0001, now);
    cryGain.gain.exponentialRampToValueAtTime(0.07 * level, now + 0.05);
    cryGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    cry.connect(cryGain);
    cryGain.connect(output);
    cry.start(now);
    cry.stop(now + 0.36);
  }

  /** Stones and gravel ticking under the sills. */
  gravelTick(): void {
    this.burst({
      freq: 900 + Math.random() * 1500,
      q: 1.4,
      type: 'bandpass',
      gain: 0.025 + Math.random() * 0.025,
      decay: 0.04,
    });
  }
}
