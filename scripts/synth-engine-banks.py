"""Synthèse hors ligne des quatre banques moteur V12, flat-6, V8 et birotor.

Produit les 29 prises MP3 de `public/audio/engines/` (v12, flat6, v8, rotary)
qui ne contiennent aucun échantillon enregistré (voir
`public/audio/engines/CREDITS.md`). Chaque prise est un modèle source-filtre
périodique : train d'impulsions d'échappement par allumage avec le motif de
l'architecture, dispersion de combustion (gigue — renforcée sur le V12 à haut
régime pour disperser les harmoniques aiguës responsables du sifflement de
`v12-8000` — allumages faibles ou forts rares, poids croc/compression
découplés), tuyauterie à modes résonants fixes
dont les modes aigus sont amortis, couches de bruit synchronisées (bruits
aigus et métalliques réduits), sous-harmoniques de vilebrequin, respiration
lente aléatoire périodique, saturation douce et égalisation par bandes vers
la courbe de référence du moteur visé.

La boucle compte un nombre entier de cycles d'allumage (multiple de 24) : la
fondamentale tombe sur une raie exacte, le raccord est continu et le régime
vaut exactement le palier. Le rendu est déterministe (graine dérivée du nom de
la banque et du régime) : relancer le script reproduit les fichiers livrés.

Dépendances : numpy, scipy, soundfile et ffmpeg avec libmp3lame (ou
imageio-ffmpeg). Usage :
  python3 scripts/synth-engine-banks.py [--banks v12 flat6 v8 rotary]
                                        [--rpm 3000 | --rpm 950 3000]
                                        [--out public/audio/engines]
                                        [--wav-dir dossier_pour_les_wav]
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import zlib

import numpy as np
import soundfile as sf
from scipy import signal


SR = 44100
BAND_EDGES = (20.0, 60.0, 120.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0)


def pulse_kernel(tr, td, sr=SR):
    """Onde de pression d'un allumage, de moyenne nulle (pas de composante DC).

    Un noyau strictement positif ajoutait une valeur moyenne énorme au train
    d'impulsions : le RMS normalisé était presque tout en continu, et une fois
    ce continu retiré par l'égalisation il ne restait que le bruit. La
    soupape d'échappement crée bien une alternance compression/raréfaction :
    on retire la moyenne du noyau.
    """
    n = max(8, int(np.ceil(7 * td * sr)))
    t = np.arange(n) / sr
    p = (1.0 - np.exp(-t / tr)) * np.exp(-t / td)
    p = p - np.mean(p)
    return p


def deposit(N, events, weights, kernel):
    """Somme circulaire de noyaux aux instants fractionnaires donnés.

    L'interpolation linéaire entre les deux échantillons encadrants évite de
    recaler chaque allumage sur la grille d'échantillonnage : sans elle, le
    motif de quantification (période T non entière) créait des raies parasites
    à f_allumage/8 sur les harmoniques hautes et un timbre métallique.
    """
    out = np.zeros(N)
    L = len(kernel)
    for t, w in zip(events, weights):
        t0 = np.floor(t)
        frac = t - t0
        i0 = t0.astype(np.int64) % N
        idx0 = (i0 + np.arange(L)) % N
        idx1 = (idx0 + 1) % N
        out[idx0] += w * kernel * (1.0 - frac)
        out[idx1] += w * kernel * frac
    return out


def event_envelope(N, events, weights, tau_s, sr=SR):
    n = max(4, int(np.ceil(6 * tau_s * sr)))
    k = np.exp(-np.arange(n) / (tau_s * sr))
    return deposit(N, events, weights, k)


def formant_ir(modes, sr=SR):
    """Réponse percussionnelle : modes résonants amortis (f, Q, gain)."""
    length = 16
    for f, q, g in modes:
        tau = q / (np.pi * f)
        length = max(length, int(np.ceil(7.5 * tau * sr)))
    t = np.arange(length) / sr
    h = np.zeros(length)
    rng = np.random.default_rng(12345)
    for f, q, g in modes:
        tau = q / (np.pi * f)
        ph = rng.uniform(-0.6, 0.6)
        h += g * np.exp(-t / tau) * np.sin(2 * np.pi * f * t + ph)
    return h


def circ_convolve(x, h):
    N = len(x)
    H = np.fft.rfft(h, N)
    return np.fft.irfft(np.fft.rfft(x) * H, N)


def resonance_curve(freqs, modes):
    amp = np.zeros_like(freqs)
    for f0, q, g in modes:
        r = 1.0 / np.sqrt((1.0 - (freqs / f0) ** 2) ** 2 + (freqs / (q * f0)) ** 2)
        amp += g * r
    return np.maximum(amp, 0.0)


def periodic_noise(N, rng, curve):
    """Bruit périodique sur N échantillons, de DSP `curve(freqs)`."""
    nf = N // 2 + 1
    freqs = np.fft.rfftfreq(N, 1.0 / SR)
    X = rng.standard_normal(nf) + 1j * rng.standard_normal(nf)
    X *= curve(freqs)
    X[0] = 0.0
    x = np.fft.irfft(X, N)
    rms = np.sqrt(np.mean(x * x)) + 1e-15
    return x / rms


def band_energy_db(x, sr=SR, edges=BAND_EDGES):
    f, P = signal.welch(x, sr, nperseg=min(8192, len(x)))
    out = []
    for a, b in zip(edges[:-1], edges[1:]):
        m = (f >= a) & (f < b)
        out.append(10 * np.log10(P[m].sum() + 1e-20))
    out = np.array(out)
    return out - out.max()


def match_bands(x, target_db, sr=SR, edges=BAND_EDGES, clamp=24.0):
    """Égalise la courbe par bandes (réponse en fréquence, boucle périodique)."""
    N = len(x)
    X = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(N, 1.0 / sr)
    P = np.abs(X) ** 2
    cur = []
    for a, b in zip(edges[:-1], edges[1:]):
        m = (freqs >= a) & (freqs < b)
        cur.append(10 * np.log10(P[m].sum() + 1e-20))
    cur = np.array(cur)
    cur -= cur.max()
    diff = np.clip(np.array(target_db) - cur, -clamp, clamp)
    centers = np.sqrt(np.array(edges[:-1]) * np.array(edges[1:]))
    # interpolate zero-phase gain in log-frequency, flatten at extremes
    lf = np.log2(np.maximum(freqs, 1.0))
    lc = np.log2(centers)
    gain_db = np.interp(lf, lc, diff)
    # smooth transitions between band centers
    gain = 10 ** (gain_db / 20.0)
    y = np.fft.irfft(X * gain, N)
    return y


def align_fundamental(x, cycles):
    """Tourne la boucle (décalage circulaire fractionnaire) pour phase nulle du fondamental."""
    N = len(x)
    X = np.fft.rfft(x)
    ph = np.angle(X[cycles])
    # rotation circulaire de Δ = ph·N/(2π·cycles) échantillons : le bin k est
    # multiplié par exp(-j·k·ph/cycles), donc le fondamental revient à phase 0.
    k = np.arange(len(X))
    Xr = X * np.exp(-1j * ph * k / cycles)
    y = np.fft.irfft(Xr, N)
    return y


def smooth_random_mod(N, rng, ncomp=3, kmin=1, kmax=4):
    """Modulation aléatoire lisse, strictement périodique sur la boucle.

    Somme de sinusoïdes de fréquences entières (k cycles par boucle) : le
    retour de la modulation coïncide avec le raccord de la boucle, au lieu
    d'une sinusoïde de période fixe reconnaissable.
    """
    t = np.arange(N) / N
    y = np.zeros(N)
    lo = max(1, int(kmin))
    hi = max(lo, int(kmax))
    ks = rng.integers(lo, hi + 1, size=ncomp)
    for k in ks:
        y += rng.uniform(0.5, 1.0) * np.sin(2.0 * np.pi * int(k) * t + rng.uniform(0.0, 2.0 * np.pi))
    y -= y.mean()
    y /= np.sqrt(np.mean(y * y)) + 1e-12
    return np.clip(y, -2.5, 2.5)


EDGES = (20.0, 60.0, 120.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0)

BANKS = {
    'v12': {
        'pulses': 6,
        'rpms': [950, 2000, 3000, 4000, 5000, 6000, 7000, 8000],
        'pattern': [1.0, 0.95, 0.98, 0.97, 0.99, 0.94, 1.0, 0.96, 0.98, 0.97, 0.99, 0.94],
        'jitter_frac': 0.0025,
        # Gigue d'allumage supplémentaire qui croît avec le régime : à 8 000 tr/min
        # les raies harmoniques à 7–12 kHz ressortaient de 25 dB et sonnaient comme
        # un sifflement aigu. Avec 0,03 cycle de gigue à 8 000 tr/min, elles
        # retombent à 10 dB (même ordre que les enregistrements réels à 8 000 tr/min).
        'jitter_ramp': (0.0275, 2.2),
        'amp_jitter': 0.055,
        'crack': (0.00018, 0.00090, 1.0),
        'thump': (0.00120, 0.00600, 0.50),
        'burst': (0.0040, 0.45),
        'modes': [(85, 2.0, 0.55), (170, 2.6, 0.80), (330, 3.2, 1.00), (580, 3.8, 0.95),
                  (980, 4.5, 0.85), (1500, 5.2, 0.60), (2250, 6.0, 0.35), (3300, 7.0, 0.16)],
        'sub': [(2, 0.22, [(80, 2.0, 0.7), (170, 3.0, 0.8), (300, 3.0, 0.5)])],
        'am_orders': [(2, 0.03)],
        'noises': {'exhaust': (0.15, 0.45), 'intake': (0.11, 0.55), 'air': (0.0245, 0.20), 'mech': (0.0098, 0.15)},
        'slow': [(1, 0.050), (2, 0.040), (3, 0.030)],
        'drive': 0.45,
        'targets': {
            950:  [-27, -4,  0, -6,  -8, -14, -15, -18, -27],
            2000: [-22, -4,  0, -5,  -7, -12, -15, -18, -26],
            3000: [-18, -5, -2,  0,  -5, -10, -13, -17, -25],
            4000: [-16, -6, -4,  0,  -4,  -9, -12, -16, -24],
            5000: [-16, -7, -5,  0,  -3,  -8, -11, -15, -23],
            6000: [-18, -8, -6,  0,  -2,  -7, -10, -14, -22],
            7000: [-20, -9, -7, -1,   0,  -6,  -9, -13, -21],
            8000: [-22, -10, -8, -2,  0,  -5,  -8, -12, -20],
        },
    },
    'v8': {
        'pulses': 4,
        'rpms': [900, 2000, 3000, 4000, 5000, 6000],
        'pattern': [1.0, 0.80, 0.96, 0.76, 0.94, 0.82, 1.0, 0.78],
        'jitter_frac': 0.0035,
        'amp_jitter': 0.060,
        'crack': (0.00016, 0.00080, 1.0),
        'thump': (0.00100, 0.00700, 0.75),
        'burst': (0.0045, 0.50),
        'modes': [(72, 2.0, 0.60), (145, 2.6, 0.85), (280, 3.2, 1.00), (500, 3.8, 0.92),
                  (880, 4.6, 0.78), (1450, 5.4, 0.55), (2250, 6.2, 0.32), (3300, 7.2, 0.14)],
        'sub': [(2, 0.34, [(48, 2.0, 0.6), (100, 2.6, 0.8), (200, 3.0, 0.6)]),
                (4, 0.22, [(36, 2.0, 0.6), (70, 2.5, 0.8), (120, 3.0, 0.6)])],
        'am_orders': [(2, 0.18), (4, 0.10)],
        'noises': {'exhaust': (0.22, 0.55), 'intake': (0.13, 0.45), 'air': (0.028, 0.20), 'mech': (0.014, 0.20)},
        'slow': [(1, 0.060), (2, 0.045), (3, 0.030)],
        'drive': 0.40,
        'targets': {
            900:  [-3, -4,  0, -3,  -6, -12, -17, -23, -34],
            2000: [-6, -3,  0, -2,  -3,  -8, -12, -18, -30],
            3000: [-6, -2, -1,  0,  -2,  -7, -11, -17, -29],
            4000: [-8, -3, -2,  0,  -1,  -6, -10, -16, -28],
            5000: [-10, -4, -3,  0,   0,  -5,  -9, -15, -27],
            6000: [-12, -5, -4,  0,   0,  -4,  -8, -14, -26],
        },
    },
    'flat6': {
        'pulses': 3,
        'rpms': [900, 2000, 3000, 4000, 5000, 6000, 7000, 8000],
        'pattern': [1.0, 0.82, 0.95, 0.98, 0.85, 0.94],
        'jitter_frac': 0.0035,
        'amp_jitter': 0.060,
        'crack': (0.00014, 0.00070, 1.0),
        'thump': (0.00100, 0.00600, 0.60),
        'burst': (0.0040, 0.55),
        'modes': [(98, 2.2, 0.55), (205, 2.8, 0.80), (430, 3.5, 1.00), (840, 4.4, 0.95),
                  (1500, 5.2, 0.72), (2350, 6.2, 0.42), (3600, 7.2, 0.18)],
        'sub': [(2, 0.30, [(75, 2.0, 0.6), (160, 2.6, 0.8), (320, 3.0, 0.5)]),
                (3, 0.14, [(50, 2.0, 0.6), (110, 2.5, 0.7)])],
        'am_orders': [(2, 0.14), (3, 0.08)],
        'noises': {'exhaust': (0.20, 0.50), 'intake': (0.22, 0.60), 'air': (0.042, 0.25), 'mech': (0.028, 0.30)},
        'slow': [(1, 0.055), (2, 0.045), (4, 0.035)],
        'drive': 0.40,
        'targets': {
            900:  [-4, -5,  0, -2,  -4,  -8, -12, -16, -26],
            2000: [-10, -4, 0, -2,  -3,  -7, -11, -16, -26],
            3000: [-14, -6, -3,  0,  -3,  -6, -10, -15, -25],
            4000: [-16, -8, -5, -1,  0,  -5,  -9, -14, -24],
            5000: [-18, -10, -7, -2, 0,  -4,  -9, -14, -24],
            6000: [-20, -12, -9, -3, 0,  -4,  -8, -13, -24],
            7000: [-22, -14, -11, -4, 0,  -3,  -8, -13, -24],
            8000: [-24, -16, -12, -5, -1,  0,  -7, -12, -23],
        },
    },
    'rotary': {
        'pulses': 2,
        'rpms': [900, 2000, 3000, 4000, 5000, 7000, 8000],
        'pattern': [1.0, 0.90, 0.99, 0.92],
        'jitter_frac': 0.0035,
        'amp_jitter': 0.055,
        'crack': (0.00013, 0.00060, 1.0),
        'thump': (0.00090, 0.00500, 0.40),
        'burst': (0.0035, 0.50),
        'modes': [(115, 2.2, 0.38), (235, 2.8, 0.58), (490, 3.5, 0.82), (940, 4.5, 1.00),
                  (1520, 5.0, 0.75), (2400, 6.0, 0.45), (3550, 7.0, 0.18)],
        'sub': [(2, 0.20, [(60, 2.0, 0.6), (125, 2.5, 0.8), (250, 3.0, 0.5)])],
        'am_orders': [(2, 0.06)],
        'noises': {'exhaust': (0.17, 0.50), 'intake': (0.13, 0.55), 'air': (0.035, 0.20), 'mech': (0.0154, 0.20)},
        'slow': [(1, 0.055), (2, 0.045), (4, 0.035)],
        'drive': 0.45,
        'targets': {
            900:  [-8, -2,  0, -3,  -4,  -9, -12, -15, -24],
            2000: [-10, -3, 0, -3,  -5,  -8, -12, -15, -24],
            3000: [-12, -4, -2,  0,  -4,  -7, -11, -15, -24],
            4000: [-14, -6, -4,  0,  -3,  -6, -10, -14, -24],
            5000: [-16, -8, -6, -1,  -2,  -5,  -9, -13, -24],
            7000: [-18, -10, -8, -3, 0,  -4,  -8, -13, -25],
            8000: [-18, -11, -9, -4, 0,  -4,  -8, -13, -25],
        },
    },
}


NOISE_CURVES = {
    'exhaust': dict(modes=[(90, 1.6, 0.50), (220, 1.8, 0.55), (520, 2.0, 0.60), (1050, 2.2, 0.55),
                           (2100, 2.4, 0.40), (3600, 2.6, 0.22)], floor=0.04, lp=5200.0),
    'intake':  dict(modes=[(320, 2.0, 0.30), (900, 2.6, 0.55), (1700, 2.8, 0.42), (2900, 3.0, 0.22)],
                    floor=0.03, lp=5200.0),
    'air':     dict(modes=[(1400, 1.5, 0.20), (2800, 1.6, 0.45), (5000, 1.8, 0.45)],
                    floor=0.015, lp=8000.0, hp=500.0),
    'mech':    dict(modes=[(1900, 2.5, 0.30), (2800, 3.0, 0.40), (3900, 3.5, 0.32), (5200, 3.5, 0.18)],
                    floor=0.01, lp=7000.0, hp=1200.0),
    'burst':   dict(modes=[(250, 1.5, 0.55), (800, 1.6, 0.65), (1900, 1.8, 0.55), (3400, 2.0, 0.32)],
                    floor=0.08, lp=5200.0),
}

def _curve_fn(spec):
    def fn(freqs):
        f = np.maximum(freqs, 1e-3)
        amp = resonance_curve(f, spec['modes']) + spec.get('floor', 0.0)
        amp = amp / (1.0 + (f / spec.get('lp', 20000.0)) ** 4)
        hp = spec.get('hp', 0.0)
        if hp > 0:
            amp = amp * (f / np.sqrt(f * f + hp * hp)) ** 2
        amp[f < 20.0] = 0.0
        return amp
    return fn

def _rms(x):
    return float(np.sqrt(np.mean(x * x)))

def _soften_high_modes(modes):
    """Amortit les modes aigus (au-dessus de 1 kHz) : moins de sifflement tenu."""
    return [(f, q * 0.65 if f > 1000.0 else q, g) for f, q, g in modes]

def render_take(bank_name, rpm, seed_extra=0, target_dur=3.0):
    cfg = BANKS[bank_name]
    pulses = cfg['pulses']
    f_fire = rpm * pulses / 60.0
    # multiple de 24 : divisible par 8 et par les diviseurs de sous-harmoniques (2, 3, 4)
    cycles = max(24, int(round(target_dur * f_fire / 24.0)) * 24)
    N = int(round(cycles * SR / f_fire))
    T = N / cycles
    f_act = cycles * SR / N
    rpm_act = f_act / pulses * 60.0
    seed = zlib.crc32(f'{bank_name}:{rpm}:{seed_extra}'.encode())
    rng = np.random.default_rng(seed)

    # 1. Événements d'allumage : motif d'architecture, gigue légère,
    # dispersion de combustion (rare allumage faible ou fort) et ondulation
    # lente aléatoire (fréquences entières : boucle sans raccord).
    idx = np.arange(cycles)
    ramp_extra, ramp_pow = cfg.get('jitter_ramp', (0.0, 1.0))
    jitter_frac = cfg['jitter_frac'] + ramp_extra * (rpm / 8000.0) ** ramp_pow
    jitter = jitter_frac / f_fire * SR
    times = idx * T + rng.normal(0.0, jitter, cycles)
    base_w = np.array([cfg['pattern'][int(i) % len(cfg['pattern'])] for i in range(cycles)])
    weights = base_w * (1.0 + rng.normal(0.0, cfg['amp_jitter'], cycles))
    weak = rng.random(cycles) < 0.03
    weights[weak] *= rng.uniform(0.84, 0.92, int(weak.sum()))
    strong = rng.random(cycles) < 0.015
    weights[strong] *= rng.uniform(1.08, 1.15, int(strong.sum()))
    ev_mod = smooth_random_mod(cycles, rng, ncomp=3, kmin=1, kmax=4)
    weights *= 1.0 + 0.06 * ev_mod
    ev_mod2 = smooth_random_mod(cycles, rng, ncomp=2, kmin=1, kmax=3)
    times = np.mod(times, N)
    w_crack = weights * (1.0 + rng.normal(0.0, 0.07, cycles))
    w_thump = weights * (1.0 + 0.07 * ev_mod2) * (1.0 + rng.normal(0.0, 0.07, cycles))

    # 2. Excitation : croc + coup de pression (forme qui respire lentement) +
    # rafale de bruit par allumage.
    tr, td, g = cfg['crack']; kc = pulse_kernel(tr, td) * g
    tr, td, g = cfg['thump']; kt = pulse_kernel(tr, td) * g
    kt_long = pulse_kernel(tr * 1.20, td * 1.45) * g
    pulse = (deposit(N, times, w_crack, kc)
             + deposit(N, times, w_thump, kt)
             + deposit(N, times, w_thump * (1.0 - 0.10 * ev_mod2), 0.55 * kt_long))
    tau_burst = min(cfg['burst'][0], 0.40 / f_fire)
    env = event_envelope(N, times, weights, tau_burst)
    env = env / (env.max() + 1e-12)
    burst_spec = dict(NOISE_CURVES['burst'])
    burst_spec['modes'] = [(m[0], m[1] * 0.7, m[2]) for m in cfg['modes'] if m[0] <= 4000] + [(2800, 1.6, 0.25)]
    bn = periodic_noise(N, rng, _curve_fn(burst_spec))
    burst = bn * env
    burst /= _rms(burst) + 1e-12
    E = pulse / (_rms(pulse) + 1e-12) + cfg['burst'][1] * burst

    # 3. Tuyauterie : modes résonants fixes (aigus amortis) + composante directe.
    ir = formant_ir(_soften_high_modes(cfg['modes']))
    ir /= np.sqrt(np.sum(ir * ir)) + 1e-12
    tone = circ_convolve(E, ir)
    tone = tone / (_rms(tone) + 1e-12) + 0.12 * E
    tone /= _rms(tone) + 1e-12
    y = tone.copy()

    # 4. Sous-harmoniques de vilebrequin.
    for div, sgain, smodes in cfg['sub']:
        nsub = cycles // div
        sub_times = np.arange(nsub) * (T * div)
        sw = np.ones(nsub)
        if div == 2:
            sw[1::2] = 0.85
        elif div == 4:
            sw[1::2] = 0.82
            sw[2::2] = 0.95
        sw *= 1.0 + rng.normal(0.0, 0.04, nsub)
        sub_times = np.mod(sub_times + rng.normal(0.0, 0.0001 * SR, nsub), N)
        sp = deposit(N, sub_times, sw, pulse_kernel(0.0006, 0.0035))
        sir = formant_ir(smodes); sir /= np.sqrt(np.sum(sir * sir)) + 1e-12
        s = circ_convolve(sp, sir)
        s /= _rms(s) + 1e-12
        y += sgain * s

    # 5. Battement de demi-ordre / quart d'ordre.
    tt = np.arange(N) / N
    for div, depth in cfg['am_orders']:
        y *= 1.0 + depth * np.sin(2 * np.pi * (cycles / div) * tt + rng.uniform(0, 6.283))

    # 6. Bruits continus, modulés par les allumages.
    am_env = env - env.mean()
    am_env /= np.max(np.abs(am_env)) + 1e-12
    for kind, (gain, am_depth) in cfg['noises'].items():
        nz = periodic_noise(N, rng, _curve_fn(NOISE_CURVES[kind]))
        if kind in ('air', 'intake'):
            gain *= 0.75 + 0.5 * (rpm / 8000.0)
        nz *= 1.0 + am_depth * am_env
        y += gain * nz

    # 7. Respiration lente aléatoire (fréquences entières : boucle sans raccord).
    d1 = cfg['slow'][0][1] * 0.95
    d2 = cfg['slow'][1][1] * 0.75
    y *= 1.0 + d1 * smooth_random_mod(N, rng, ncomp=3, kmin=1, kmax=3)
    y *= 1.0 + d2 * smooth_random_mod(N, rng, ncomp=2, kmin=1, kmax=2)

    # 8. Saturation douce.
    y /= _rms(y) + 1e-12
    drive = cfg['drive']
    y = np.tanh(drive * y) / np.tanh(drive)
    y /= _rms(y) + 1e-12

    # 9. Égalisation vers la cible de bandes (deux passes).
    target = cfg['targets'][rpm]
    for _ in range(2):
        y = match_bands(y, target, edges=BAND_EDGES)
        y /= _rms(y) + 1e-12

    # 10. Phase nulle du fondamental.
    y = align_fundamental(y, cycles)

    # 11. Passe-haut doux sous 25 Hz (la lecture coupe à 30 Hz).
    X = np.fft.rfft(y); freqs = np.fft.rfftfreq(N, 1.0 / SR)
    hpcur = np.clip((freqs - 10.0) / 14.0, 0.0, 1.0)
    y = np.fft.irfft(X * hpcur, N)
    y *= 0.1 / (_rms(y) + 1e-12)
    peak = float(np.max(np.abs(y)))
    if peak > 0.95:
        y *= 0.95 / peak
    meta = dict(bank=bank_name, rpm=rpm, rpm_actual=round(rpm_act, 3), f_fire=round(f_act, 3),
                cycles=cycles, dur=round(N / SR, 4))
    return y, meta

def render_bank(bank_name, seed_extra=0):
    out = {}
    for rpm in BANKS[bank_name]['rpms']:
        out[rpm] = render_take(bank_name, rpm, seed_extra)
    return out


def _ffmpeg():
    exe = shutil.which('ffmpeg')
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as exc:  # pragma: no cover
        raise SystemExit(f'ffmpeg introuvable (libmp3lame requis) : {exc}')


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    parser = argparse.ArgumentParser(description='Synthétise les banques v12, flat6, v8 et rotary.')
    parser.add_argument('--banks', nargs='+', default=list(BANKS), choices=list(BANKS))
    parser.add_argument('--rpm', type=int, nargs='+', default=None)
    parser.add_argument('--out', default=os.path.join(root, 'public', 'audio', 'engines'))
    parser.add_argument('--wav-dir', default=None, help='garder aussi les WAV dans ce dossier')
    args = parser.parse_args()
    ffmpeg = _ffmpeg()
    os.makedirs(args.out, exist_ok=True)
    if args.wav_dir:
        os.makedirs(args.wav_dir, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='sp95-synth-')
    try:
        for bank in args.banks:
            rpms = args.rpm or BANKS[bank]['rpms']
            for rpm in rpms:
                if rpm not in BANKS[bank]['rpms']:
                    raise SystemExit(f'{bank} : palier inconnu {rpm}')
                y, meta = render_take(bank, rpm)
                wav = os.path.join(args.wav_dir or tmp, f'{bank}-{rpm}.wav')
                sf.write(wav, y.astype(np.float32), SR, subtype='PCM_16')
                mp3 = os.path.join(args.out, f'{bank}-{rpm}.mp3')
                # -id3v2_version 0 : pas d'en-tête ID3, le test de livraison
                # exige que les trames MP3 couvrent tout le fichier.
                subprocess.run([
                    ffmpeg, '-y', '-loglevel', 'error', '-i', wav,
                    '-ac', '1', '-ar', str(SR), '-c:a', 'libmp3lame', '-q:a', '2',
                    '-id3v2_version', '0', mp3,
                ], check=True)
                print(f"{bank}-{rpm}: {meta['dur']} s, fondamentale {meta['f_fire']:.2f} Hz")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
