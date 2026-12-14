"""Répare les trous des boucles de moteur.

Certaines prises contiennent un silence de 15 à 90 ms : le moteur se coupe une
fois par boucle, et l'oreille retient la boucle au lieu du moteur. Le trou est
remplacé par un passage du même enregistrement, décalé d'un nombre entier de
cycles d'allumage pour garder la phase du fondamental, puis fondu sur 12 ms de
chaque côté. Un trou qui touche le raccord est d'abord ramené à l'intérieur du
fichier par une rotation d'un nombre entier de cycles.

Usage :
    python3 scripts/repair-engine-loops.py --dry-run   # montre les trous
    python3 scripts/repair-engine-loops.py             # répare et réécrit

Ni la durée ni le niveau du fichier ne changent : les corrections de sonie de
`public/audio/engines/` restent valables, et `scripts/analyze-engine-audio.py`
les revérifie après coup.
"""
import glob
import sys

import numpy as np
import soundfile as sf

FLOOR = 0.45       # une fenêtre sous 45 % de la médiane est un trou
MIN_HOLE = 0.012   # secondes : en dessous, c'est une baisse naturelle
EDGE = 0.012       # fondu de raccord de part et d'autre du trou, en secondes


def read_mono(path):
    x, sr = sf.read(path, dtype='float64')
    return (x.mean(axis=1) if x.ndim > 1 else x), sr


def level(block):
    return float(np.sqrt(np.mean(block ** 2))) if len(block) else 0.0


def envelope(x, sr, win=0.005):
    w = max(1, int(win * sr))
    n = len(x) // w
    frames = x[: n * w].reshape(n, w)
    return np.sqrt((frames * frames).mean(axis=1)), w


def firing_period(x, sr):
    """Période d'allumage, par autocorrélation sur 2 à 45 ms."""
    y = x - x.mean()
    y = y / (np.sqrt(np.mean(y * y)) + 1e-12)
    size = 1
    while size < 2 * len(y):
        size *= 2
    spectrum = np.fft.rfft(y, size)
    corr = np.fft.irfft(spectrum * np.conj(spectrum), size)[: len(y)]
    corr = corr / (corr[0] + 1e-12)
    lo = max(2, int(0.002 * sr))
    hi = min(len(y) - 1, int(0.045 * sr))
    band = corr[lo:hi]
    if len(band) == 0:
        return max(lo, int(0.01 * sr))
    return int(np.argmax(band)) + lo


def holes(x, sr):
    """Plages [début, fin) en échantillons, sous le plancher d'énergie."""
    rms, w = envelope(x, sr)
    med = float(np.median(rms))
    if med <= 0:
        return []
    spans = []
    start = None
    for i, flag in enumerate(rms < FLOOR * med):
        if flag and start is None:
            start = i
        elif not flag and start is not None:
            spans.append((start * w, i * w))
            start = None
    if start is not None:
        spans.append((start * w, len(x)))
    return [s for s in spans if s[1] - s[0] >= MIN_HOLE * sr]


def median_level(x, sr):
    """Niveau médian du moteur, hors trous."""
    rms, _w = envelope(x, sr)
    return float(np.median(rms)) if len(rms) else level(x)


def fill_holes(x, sr, spans, period):
    """Remplace chaque trou par le même enregistrement, décalé de cycles entiers."""
    out = x.copy()
    edge = max(1, int(EDGE * sr))
    doubled = np.concatenate([x, x])
    for start, end in spans:
        before = x[max(0, start - edge * 6):start]
        after = x[end:min(len(x), end + edge * 6)]
        # Niveau normal du fichier : au ras d'une fin déjà faible, la moyenne
        # des deux bords vaudrait moins que le moteur et le trou resterait.
        target = max(0.5 * (level(before) + level(after)), median_level(x, sr))
        length = end - start
        best = None
        for shift in range(period, len(x) - length - edge, period):
            donor = doubled[start + shift:end + edge + shift]
            donor_level = level(donor[:length])
            if donor_level < 0.7 * target:
                continue
            head = donor[:edge]
            tail = donor[length:length + edge]
            ref_head = x[start - edge:start] if start >= edge else np.zeros(edge)
            ref_tail = x[end:end + edge] if end + edge <= len(x) else np.zeros(edge)
            score = 0.0
            for a, b in ((head, ref_head), (tail, ref_tail)):
                denom = np.sqrt(np.sum(a * a) * np.sum(b * b)) + 1e-12
                score += float(np.sum(a * b) / denom)
            if best is None or score > best[0]:
                best = (score, donor, donor_level)
        if best is None:
            print(f"  aucun donneur pour un trou de {length / sr * 1000:.0f} ms")
            continue
        _score, donor, donor_level = best
        donor = donor * (target / donor_level)
        lead = min(edge, start, length)
        if lead > 0:
            ramp = np.sin(np.linspace(0, np.pi / 2, lead)) ** 2
            out[start:start + lead] = out[start:start + lead] * (1 - ramp) + donor[:lead] * ramp
        out[start + lead:end] = donor[lead:length]
        trail = min(edge, len(x) - end, length)
        if trail > 0:
            ramp = np.sin(np.linspace(0, np.pi / 2, trail)) ** 2
            out[end:end + trail] = (
                donor[length - trail:length] * ramp[::-1]
                + out[end:end + trail] * (1 - ramp[::-1])
            )
        print(
            f"  trou de {length / sr * 1000:.0f} ms à {start / sr:.2f} s remplacé "
            f"(cycle {period / sr * 1000:.1f} ms)"
        )
    return out


def repair(path, dry_run):
    original, sr = read_mono(path)
    x = original
    spans = holes(x, sr)
    if not spans:
        return 0
    period = firing_period(x, sr)
    print(f"  {path.split('/')[-1]} :")
    # Un trou au ras du raccord se répare après une rotation d'un cycle entier :
    # la phase du fondamental ne bouge pas, le trou devient intérieur.
    guard = 0
    while spans and spans[0][0] == 0 and guard < len(x) // max(1, period):
        x = np.roll(x, -period)
        spans = holes(x, sr)
        guard += 1
    if not spans:
        return 0
    out = fill_holes(x, sr, spans, period)
    # Le comblement peut laisser un creux à sa suite : deux tours de plus.
    for _pass in range(4):
        left = holes(out, sr)
        if not left:
            break
        out = fill_holes(out, sr, left, period)
    # Le niveau d'origine est rendu tel quel : les corrections de sonie
    # mesurées sur les fichiers livrés restent justes.
    out = out * (level(original) / (level(out) + 1e-12))
    if not dry_run:
        sf.write(path, out, sr, format='OGG', subtype='VORBIS')
    return len(spans)


def main():
    dry_run = '--dry-run' in sys.argv
    total = 0
    for path in sorted(glob.glob('public/audio/engines/*.ogg')):
        total += repair(path, dry_run)
    print(f"{total} trou(s) {'détecté(s)' if dry_run else 'réparé(s)'}")
    if dry_run or total == 0:
        return
    remaining = 0
    for path in sorted(glob.glob('public/audio/engines/*.ogg')):
        x, sr = read_mono(path)
        left = holes(x, sr)
        remaining += len(left)
        if left:
            print(f"  reste {len(left)} trou(s) dans {path.split('/')[-1]}")
    print('trous restants :', remaining)


if __name__ == '__main__':
    main()
