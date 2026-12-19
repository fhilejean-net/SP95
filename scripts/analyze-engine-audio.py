"""Mesure les boucles de moteur : sonie, niveau utile et raccord.

Sert à vérifier que les 70 prises (plus le kart et la moto) ont le même niveau
perçu, que leur ancrage correspond bien au fondamental d'allumage et que la
boucle ne claque pas.
Usage : python3 scripts/analyze-engine-audio.py
"""
import glob
import os

import numpy as np
import soundfile as sf
from scipy import signal


def k_weight(x, sr):
    """Pondération K du BS.1770 : shelve à 1,5 kHz puis passe-haut à 38 Hz."""
    f0 = 1681.974450955533
    gain_db = 3.999843853973347
    q = 0.7071752369554196
    k = np.tan(np.pi * f0 / sr)
    vh = 10 ** (gain_db / 20)
    vb = vh ** 0.4996667741545416
    a0 = 1 + k / q + k * k
    b = [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0]
    a = [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
    y = signal.lfilter(b, a, x)

    f0 = 38.13547087602444
    q = 0.5003270373238773
    k = np.tan(np.pi * f0 / sr)
    a0 = 1 + k / q + k * k
    b = [1, -2, 1]
    a = [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
    return signal.lfilter(b, a, y)


def lufs(x, sr):
    """LUFS intégré, avec gating absolu à -70 et relatif à -10 LU."""
    y = k_weight(x, sr)
    block = int(0.4 * sr)
    hop = int(0.1 * sr)
    if len(y) < block:
        return 10 * np.log10(np.mean(y * y) + 1e-12) - 0.691
    powers = []
    for start in range(0, len(y) - block + 1, hop):
        chunk = y[start:start + block]
        powers.append(np.mean(chunk * chunk))
    powers = np.array(powers)
    loud = -0.691 + 10 * np.log10(powers + 1e-12)
    powers = powers[loud > -70]
    if len(powers) == 0:
        return -70.0
    threshold = -0.691 + 10 * np.log10(np.mean(powers)) - 10
    powers = powers[-0.691 + 10 * np.log10(powers + 1e-12) > threshold]
    return -0.691 + 10 * np.log10(np.mean(powers) + 1e-12)


def rms_useful(x, sr):
    """RMS après le passe-haut 30 Hz que le jeu applique à la lecture."""
    b, a = signal.butter(2, 30 / (sr / 2), btype='highpass')
    y = signal.lfilter(b, a, x)
    return float(np.sqrt(np.mean(y * y)))


def bands(x, sr):
    spectrum = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2
    freqs = np.fft.rfftfreq(len(x), 1 / sr)
    total = spectrum.sum() + 1e-12
    low = spectrum[freqs < 200].sum() / total
    mid = spectrum[(freqs >= 200) & (freqs < 2000)].sum() / total
    high = spectrum[freqs >= 2000].sum() / total
    return low, mid, high


def join_hf_ratio(x, sr):
    """Rapport d'énergie aiguë au point de bouclage, sur des fenêtres de 20 ms.

    Un claquement de raccord produit un transitoire large bande : la fenêtre
    qui chevauche la fin et le début du fichier sort nettement au-dessus des
    fenêtres normales. Un rapport proche de 1 signifie que le raccord est
    inaudible, même si la forme d'onde ne se prolonge pas à l'échantillon près.
    """
    win = int(0.02 * sr)
    if len(x) < win * 3:
        return 1.0
    y = np.concatenate([x, x])
    frames = len(y) // win
    ratios = []
    freqs = np.fft.rfftfreq(win, 1 / sr)
    for i in range(frames):
        spectrum = np.abs(np.fft.rfft(y[i * win:(i + 1) * win] * np.hanning(win)))
        total = np.sqrt(np.sum(spectrum ** 2)) + 1e-12
        ratios.append(np.sqrt(np.sum(spectrum[freqs > 2000] ** 2)) / total)
    ratios = np.array(ratios)
    join = ratios[max(0, len(x) // win - 1):len(x) // win + 1].mean()
    return float(join / (np.percentile(ratios, 95) + 1e-12))


rows = []
for path in sorted(glob.glob('public/audio/engines/*.mp3')):
    x, sr = sf.read(path, dtype='float64')
    if x.ndim > 1:
        x = x.mean(axis=1)
    rms = float(np.sqrt(np.mean(x * x)))
    useful = rms_useful(x, sr)
    loud = lufs(x, sr)
    low, mid, high = bands(x, sr)
    peak = float(np.max(np.abs(x)))
    rows.append(
        {
            'name': os.path.basename(path),
            'dur': len(x) / sr,
            'rms': rms,
            'useful': useful,
            'lufs': loud,
            'bias': loud - 20 * np.log10(useful + 1e-12),
            'low': low,
            'mid': mid,
            'high': high,
            'peak': peak,
            'join': join_hf_ratio(x, sr),
        }
    )

car_bias = [r['bias'] for r in rows if not r['name'].startswith(('kart', 'motorbike'))]
median_bias = float(np.median(car_bias))
print(f"{'file':26} {'sec':>5} {'rms':>6} {'useful':>6} {'LUFS':>6} {'bias':>6} {'trim':>5} {'join':>5}")
for r in rows:
    trim = float(np.clip(10 ** ((median_bias - r['bias']) / 20), 0.7, 1.5))
    # Marge de +0,6 dB sur la Civic 2 000 pour rester audible sur le
    # haut-parleur d'un téléphone : c'est la valeur réellement appliquée par
    # ENGINE_SAMPLE_LOUDNESS_TRIMS (engineSamples.ts).
    if r['name'] == 'i4civic-2000.mp3':
        trim = round(trim + 0.072, 3)
    r['trim'] = trim
    print(
        f"{r['name']:26} {r['dur']:5.2f} {20 * np.log10(r['rms'] + 1e-12):6.1f} "
        f"{20 * np.log10(r['useful'] + 1e-12):6.1f} {r['lufs']:6.1f} {r['bias']:6.1f} "
        f"{trim:5.2f} {r['join']:5.2f}"
    )

print()
print('médiane de biais :', round(median_bias, 2))
print('écart de sonie après correction :', round(
    max(r['bias'] + 20 * np.log10(r['trim']) for r in rows)
    - min(r['bias'] + 20 * np.log10(r['trim']) for r in rows), 1), 'dB')
print('raccord le plus chargé :', max(r['join'] for r in rows), '(1 = aucun transitoire)')
print()
print('Table TypeScript :')
for r in rows:
    key = r['name'][:-4].replace('kart_engine_loop', 'kart') \
        .replace('motorbike_idle_loop', 'bikeIdle').replace('motorbike_rev_loop', 'bikeRev') \
        .replace('-', '_')
    print(f"  {key}: {r['trim']:.3f},")
