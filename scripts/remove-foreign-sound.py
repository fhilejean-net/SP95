"""Enlève d'une prise ce qui n'est pas le moteur.

Une prise à régime constant est périodique à la période d'allumage. Tout ce qui
n'est pas synchrone de ce cycle — une voix derrière la caméra, une portière, une
autre voiture — reste dans le résidu, et son énergie y saute franchement
au-dessus de celle du moteur. C'est cette mesure qui sert de détecteur : le
résidu de la bande 400-3 500 Hz, par trame de 46 ms, comparé à la médiane de la
prise. Le repliement se fait sur la **médiane** des cycles : un événement qui ne
touche qu'une partie des cycles ne contamine donc pas le modèle du moteur.

Chaque plage trop forte est remplie avec un passage continu de la même prise,
décalé d'un nombre entier de cycles et pris dans sa partie la plus propre. La
phase du fondamental ne bouge pas, la dynamique du passage remplacé est
transférée au donneur et le fondu dure trois tours de moteur. Un donneur qui
contient déjà un claquement est écarté : le pic aigu de la prise est mesuré
avant et après, et toute copie qui le dépasse de plus de 10 % est abandonnée.

Quand aucun donneur ne passe sans claquer, la prise est coupée sur sa partie
propre, en cycles entiers, depuis le début, avec un raccord de boucle fondu. La
coupe retenue est la plus longue dont le raccord ne dépasse pas les pulses
aigus du moteur conservé.

Le fichier n'est réécrit que si le résidu baisse sans que le pic aigu monte (au
delà de 25 % ou 0,002). La période d'allumage est réestimée après chaque
retouche, et la vérification porte sur le signal livré, pas sur l'original.

Usage :
    python3 scripts/remove-foreign-sound.py --dry-run
    python3 scripts/remove-foreign-sound.py
"""
import glob
import io
import os
import sys

import numpy as np
import soundfile as sf
from scipy import signal

THRESHOLD = 6.0    # dB au-dessus de la médiane du résidu : source étrangère
MIN_SPAN = 0.030   # s : plus court, c'est un transitoire du moteur lui-même
EDGE_CYCLES = 3    # un fondu plus court qu'un tour de moteur claque
EDGE_MAX = 0.090   # s : au-delà, le fondu mange la plage à remplacer
FRAME = 0.046      # trame d'analyse, en secondes
BAND = (400.0, 3500.0)  # bande où vivent les voix
BLOCK = 1.5        # s : bloc de repliement du cycle
PASSES = 6
ROUNDS = 2         # tours de correction, le second compense l'encodage OGG
CANDIDATES = 6     # donneurs essayés avant d'abandonner une plage


def read_mono(path):
    x, sr = sf.read(path, dtype='float64')
    return (x.mean(axis=1) if x.ndim > 1 else x), sr


def rms(block):
    return float(np.sqrt(np.mean(block ** 2))) if len(block) else 0.0


def firing_period(x, sr):
    """Période d'allumage, par autocorrélation sur 2 à 50 ms."""
    y = x - x.mean()
    y = y / (np.sqrt(np.mean(y * y)) + 1e-12)
    size = 1
    while size < 2 * len(y):
        size *= 2
    spectrum = np.fft.rfft(y, size)
    corr = np.fft.irfft(spectrum * np.conj(spectrum), size)[: len(y)]
    corr = corr / (corr[0] + 1e-12)
    lo = max(2, int(0.003 * sr))
    hi = min(len(y) - 1, int(0.050 * sr))
    return int(np.argmax(corr[lo:hi])) + lo


def cycle_residual(x, sr, period):
    """Signal moins la médiane de ses cycles, par blocs de 1,5 s."""
    block = max(3 * period, int(BLOCK * sr))
    out = np.zeros(len(x))
    for start in range(0, len(x), block):
        end = min(len(x), start + block)
        chunk = x[start:end]
        rows = len(chunk) // period
        out[start:end] = chunk
        if rows < 3:
            continue
        folded = chunk[: rows * period].reshape(rows, period)
        out[start:start + rows * period] -= np.tile(np.median(folded, axis=0), rows)
    return out


def foreign_level(x, sr, period):
    """Niveau du résidu 400-3 500 Hz par trame, en dB au-dessus de la médiane."""
    res = cycle_residual(x, sr, period)
    nyq = sr / 2
    b, a = signal.butter(4, [BAND[0] / nyq, BAND[1] / nyq], btype='band')
    band = signal.lfilter(b, a, res)
    win = int(FRAME * sr)
    hop = win // 2
    frames = [
        20 * np.log10(np.sqrt(np.mean(band[start:start + win] ** 2)) + 1e-12)
        for start in range(0, len(band) - win, hop)
    ]
    if not frames:
        return np.zeros(0), win, hop
    frames = np.array(frames)
    frames -= np.median(frames)
    return frames, win, hop


def clip_profile(x, sr, win=0.005):
    """Énergie aiguë (8 kHz) par trame courte : un claquement sort ici.

    Le filtre démarre sur un miroir de la première trame, retiré ensuite : sans
    cela son transitoire de départ gonfle la première trame et fausse le pic.
    """
    b, a = signal.butter(4, 8000 / (sr / 2), btype='highpass')
    w = max(1, int(win * sr))
    pad = x[:w][::-1]
    y = signal.lfilter(b, a, np.concatenate([pad, x]))[len(pad):]
    n = len(y) // w
    if n == 0:
        return np.zeros(0), w
    return np.sqrt((y[: n * w].reshape(n, w) ** 2).mean(axis=1)), w


def hf_peak(x, sr):
    """Pic aigu de la prise, en valeur absolue."""
    profile, _w = clip_profile(x, sr)
    return float(profile.max()) if profile.size else 0.0


def measure(x, sr):
    """Les indicateurs d'une prise, mesurés avec sa propre période."""
    period = firing_period(x, sr)
    level, _win, _hop = foreign_level(x, sr, period)
    return {
        'period': period,
        'share': float(np.mean(level > THRESHOLD)) if level.size else 0.0,
        'peak': float(level.max()) if level.size else 0.0,
        'hf': hf_peak(x, sr),
    }


def spans_of(level, hop, win, length, sr):
    """Plages où le résidu dépasse le seuil, bords compris."""
    strong = level > THRESHOLD
    spans = []
    start = None
    for i, flag in enumerate(strong):
        if flag and start is None:
            start = i
        elif not flag and start is not None:
            spans.append((start, i))
            start = None
    if start is not None:
        spans.append((start, len(strong)))
    out = []
    for first, last in spans:
        a = max(0, first * hop - hop)
        b = min(length, last * hop + win + hop)
        if b - a >= MIN_SPAN * sr:
            out.append((a, b))
    return out


def transient_spans(x, sr, factor=6.0):
    """Plages d'un claquement : un pic aigu bref, hors des pulses du moteur.

    Le moteur sort de l'énergie aiguë à chaque allumage, mais elle reste dans
    les mêmes proportions d'un tour à l'autre. Un claquement, lui, dépasse
    franchement le reste : c'est ce que le facteur isole.
    """
    profile, w = clip_profile(x, sr)
    if profile.size == 0:
        return []
    flag = profile > factor * np.median(profile)
    spans = []
    start = None
    for i, hit in enumerate(flag):
        if hit and start is None:
            start = i
        elif not hit and start is not None:
            spans.append((start, i))
            start = None
    if start is not None:
        spans.append((start, len(flag)))
    out = []
    for first, last in spans:
        a = max(0, first * w - 2 * w)
        b = min(len(x), last * w + 2 * w)
        if b - a >= 0.010 * sr:
            out.append((a, b))
    return out


def clean_runs(level, hop, win, length, period):
    """Plages propres, les plus longues d'abord."""
    mask = np.ones(length, dtype=bool)
    for i, value in enumerate(level):
        if value > THRESHOLD:
            mask[i * hop:min(length, i * hop + win)] = False
    runs = []
    start = None
    for i, ok in enumerate(mask):
        if ok and start is None:
            start = i
        elif not ok and start is not None:
            runs.append((start, i))
            start = None
    if start is not None:
        runs.append((start, length))
    out = [(a, b) for a, b in runs if b - a >= 2 * period]
    out.sort(key=lambda run: run[1] - run[0], reverse=True)
    return out


def edge_length(length, period, sr):
    """Fondu de trois cycles : plus court, le passage d'un cycle à l'autre s'entend."""
    wanted = max(EDGE_CYCLES * period, int(0.048 * sr))
    return int(min(wanted, int(EDGE_MAX * sr), max(1, length // 3)))


def smoothed_rms(block, sr, win=0.030):
    """Enveloppe RMS lissée, pour raccorder deux passages au même niveau."""
    w = max(1, int(win * sr))
    n = len(block)
    if n == 0:
        return np.zeros(0)
    padded = np.concatenate([np.full(w, block[0]), block, np.full(w, block[-1])])
    smooth = np.convolve(padded, np.ones(w) / w, mode='same')[w:w + n]
    return np.sqrt(np.maximum(smooth, 1e-12))


def transfer_envelope(donor, reference, sr):
    """Donne au donneur la dynamique du passage remplacé.

    Sans cela, un donneur pris dans un passage plus fort laisse une marche de
    niveau au raccord, et une marche s'entend comme un claquement.
    """
    env_d = smoothed_rms(donor, sr)
    env_r = smoothed_rms(reference, sr)
    # Le gain suit les marches de niveau, pas les creux : un passage remplacé
    # qui contient une pause (la voix respire) ne doit pas creuser un trou.
    gain = np.clip(env_r / np.maximum(env_d, 1e-9), 0.7, 2.0)
    w = max(1, int(0.030 * sr))
    padded = np.concatenate([np.full(w, gain[0]), gain, np.full(w, gain[-1])])
    gain = np.convolve(padded, np.ones(w) / w, mode='same')[w:w + len(donor)]
    return donor * gain


def candidates(x, span, period, runs, sr, target):
    """Donneurs possibles, du meilleur raccord au moins bon."""
    start, end = span
    length = end - start
    edge = edge_length(length, period, sr)
    ref_head = x[start - edge:start] if start >= edge else np.zeros(edge)
    ref_tail = x[end - edge:end] if end >= edge else np.zeros(edge)
    found = []
    for run_start, run_end in runs:
        if run_end - run_start < length + 2 * edge:
            continue
        # La grille des donneurs doit tomber sur la même phase de cycle que la
        # plage : on cale le premier point de la réserve sur `start`.
        first = run_start + edge
        first += (start - first) % period
        last = run_end - edge - length
        for at in range(first, last + 1, period):
            donor = x[at:at + length]
            level = rms(donor)
            if level < 0.4 * target or level > 2.5 * target:
                continue
            score = 0.0
            for a, b in ((donor[:edge], ref_head), (donor[length - edge:], ref_tail)):
                denom = np.sqrt(np.sum(a * a) * np.sum(b * b)) + 1e-12
                score += float(np.sum(a * b) / denom)
            found.append((score, at))
    found.sort(key=lambda item: item[0], reverse=True)
    return found[:CANDIDATES]


def apply_donor(x, span, at, period, sr):
    """Copie de x avec la plage remplie par le donneur qui commence en `at`."""
    start, end = span
    length = end - start
    edge = edge_length(length, period, sr)
    donor = transfer_envelope(x[at:at + length], x[start:end], sr)
    ramp = np.sin(np.linspace(0, np.pi / 2, edge)) ** 2
    out = x.copy()
    out[start:start + edge] = out[start:start + edge] * (1 - ramp) + donor[:edge] * ramp
    out[start + edge:end - edge] = donor[edge:length - edge]
    out[end - edge:end] = (
        donor[length - edge:length] * ramp[::-1] + out[end - edge:end] * (1 - ramp[::-1])
    )
    return out


def fill_span(x, span, period, runs, sr):
    """Remplit une plage par un passage continu de la prise, si c'est sans clic."""
    start, end = span
    edge = edge_length(end - start, period, sr)
    before = x[max(0, start - 6 * edge):start]
    after = x[end:min(len(x), end + 6 * edge)]
    target = rms(np.concatenate([before, after])) if len(before) + len(after) else rms(x)
    if target <= 0 or not runs:
        return False
    # Le plafond est en valeur absolue : un rapport à la médiane de la prise
    # bouge quand le corps de la prise change, pas l'énergie du claquement.
    peak = hf_peak(x, sr)
    budget = max(peak * 1.10, peak + 0.0005)
    floor = 0.45 * float(np.median(volume_profile(x, sr)[0]))
    for _score, at in candidates(x, span, period, runs, sr, target):
        filled = apply_donor(x, span, at, period, sr)
        if hf_peak(filled, sr) > budget:
            continue
        if not hole_free(filled, span, floor, sr):
            continue
        x[:] = filled
        return True
    return False


def volume_profile(x, sr, win=0.005):
    """Niveau RMS par trame de 5 ms."""
    w = max(1, int(win * sr))
    n = len(x) // w
    if n == 0:
        return np.zeros(0), w
    return np.sqrt((x[: n * w].reshape(n, w) ** 2).mean(axis=1)), w


def hole_free(x, span, floor, sr):
    """Vrai si la plage ne contient pas de creux de plus de 12 ms sous le plancher.

    La dynamique transférée au donneur peut contenir une pause (la voix
    respire) : la copier telle quelle creuserait un trou que la boucle
    rejouerait à chaque tour.
    """
    profile, w = volume_profile(x, sr)
    first = span[0] // w
    last = min(len(profile), span[1] // w + 1)
    run = 0
    for value in profile[first:last]:
        run = run + 1 if value < floor else 0
        if run * w > 0.012 * sr:
            return False
    return True


def seam_excess(cut, period, sr):
    """Pic aigu du raccord de boucle, comparé aux pulses du moteur conservé.

    Le profil est calculé sur deux copies collées de la coupe : le filtre
    démarre sur la première copie, donc la couture n'est pas contaminée par son
    transitoire de départ. La valeur rendue est le pic des trames qui touchent
    la couture divisé par le pic des trames du corps (1 = le raccord ne dépasse
    pas l'allumage le plus aigu de la boucle).
    """
    edge = edge_length(len(cut), period, sr)
    doubled = np.concatenate([cut, cut])
    profile, w = clip_profile(doubled, sr)
    if profile.size == 0:
        return 0.0
    middle = len(cut)
    frames = len(profile)
    seam = 0.0
    body = 0.0
    for i in range(min(frames, len(doubled) // w)):
        a = i * w
        b = a + w
        value = float(profile[i])
        if b > middle - edge and a < middle + edge:
            seam = max(seam, value)
        elif a < middle:
            body = max(body, value)
    return seam / (body + 1e-12)


def trim_clean(x, level, hop, win, period, sr):
    """Coupe la prise sur sa partie propre, sur un nombre entier de cycles.

    Quand une source étrangère occupe le milieu de la prise et qu'aucun donneur
    ne la remplace sans claquement, la seule sortie propre est de raccourcir la
    boucle. La coupe part de l'échantillon 0, donc de la même phase que le reste
    de la banque. On garde la coupe la plus longue dont le raccord ne dépasse
    pas les pulses aigus de la partie conservée : plus longue veut dire moins de
    répétition.
    """
    runs = clean_runs(level, hop, win, len(x), period)
    best = 0
    for run_start, run_end in runs:
        if run_start > 2 * period:
            continue  # la boucle doit commencer à la phase de la banque
        best = max(best, int((run_end - run_start) // period) - 1)
    if best <= 0:
        return None
    chosen = None
    for cycles in range(best, 15, -1):
        length = cycles * period
        edge = edge_length(length, period, sr)
        if length < 0.35 * sr or length + 2 * edge > len(x):
            continue
        # La période mesurée n'est pas un nombre entier d'échantillons : après
        # `cycles` tours, la phase a glissé de quelques échantillons. On choisit
        # la coupe, à quelques dizaines d'échantillons près, dont la suite
        # ressemble le plus au début de la boucle.
        best_cut = None
        for delta in range(-period // 2, period // 2 + 1):
            at = length + delta
            # Le fondu de tête lit les échantillons qui suivent la coupe : ils
            # doivent rester dans la partie propre, sinon le fondu importe la
            # source étrangère au début de la boucle.
            if at + edge > min(len(x), run_end) or at - edge < 0:
                continue
            diff = float(np.sum((x[at:at + edge] - x[:edge]) ** 2)) / edge
            if best_cut is None or diff < best_cut[0]:
                best_cut = (diff, at)
        if best_cut is None:
            continue
        at = best_cut[1]
        cut = x[:at].copy()
        tail = x[at:at + edge]
        ramp = np.sin(np.linspace(0, np.pi / 2, edge)) ** 2
        cut[:edge] = tail * (1 - ramp) + cut[:edge] * ramp
        if seam_excess(cut, period, sr) <= 1.0:
            chosen = cut
            break
    return chosen


def decode_ogg(x, sr):
    """Ce que le lecteur entendra du fichier écrit en OGG Vorbis."""
    buffer = io.BytesIO()
    sf.write(buffer, x, sr, format='OGG', subtype='VORBIS')
    buffer.seek(0)
    y, _ = sf.read(buffer, dtype='float64')
    return y


def clean_take(original, sr):
    """Remplit les plages étrangères, puis coupe s'il reste une source.

    Rend (signal, mesure, état, nombre de plages remplies, coupé).
    """
    x = original.copy()
    filled_count = 0
    after = measure(x, sr)
    best_x, best_after, best_filled = x.copy(), after, 0
    for _pass in range(PASSES):
        # La période est réestimée sur le signal courant : une retouche change
        # la forme d'onde, et une période périmée ferait rater les plages
        # suivantes.
        period = firing_period(x, sr)
        level, win, hop = foreign_level(x, sr, period)
        spans = transient_spans(x, sr) + spans_of(level, hop, win, len(x), sr)
        # Le début et la fin du fichier portent le raccord de boucle : les
        # remplacer abîmerait le passage d'un tour au suivant.
        spans = [span for span in spans if span[0] > 0 and span[1] < len(x)]
        if not spans:
            break
        runs = clean_runs(level, hop, win, len(x), period)
        changed = False
        for span in spans:
            if fill_span(x, span, period, runs, sr):
                changed = True
                filled_count += 1
        if not changed:
            break
        now = measure(x, sr)
        better = now['share'] < best_after['share'] - 1e-6 or (
            abs(now['share'] - best_after['share']) <= 1e-6 and now['peak'] < best_after['peak'] - 1e-6
        )
        if better:
            best_x, best_after, best_filled = x.copy(), now, filled_count
        if now['share'] == 0:
            break
    # Une passe peut dégrader le résidu avant qu'une autre l'améliore : on rend
    # le meilleur état vu, pas le dernier.
    x, after, filled_count = best_x, best_after, best_filled
    trimmed = False
    if after['share'] > 0.01:
        # Reste une source que le donneur n'a pas pu remplacer sans clic : on
        # garde la partie propre, sur des cycles entiers, depuis le début.
        orig_period = firing_period(original, sr)
        level, win, hop = foreign_level(original, sr, orig_period)
        cut = trim_clean(original, level, hop, win, orig_period, sr)
        if cut is not None and len(cut) < len(x):
            cut_after = measure(cut, sr)
            if cut_after['share'] < after['share'] and cut_after['hf'] <= hf_limit(measure(original, sr)):
                x = cut
                after = cut_after
                trimmed = True
    status = 'coupé' if trimmed else ('rempli' if filled_count else '')
    return x, after, status, filled_count, trimmed


def hf_limit(before):
    """Plafond du pic aigu : le pic d'avant, +25 % ou +0,002."""
    return max(before['hf'] * 1.25, before['hf'] + 0.002)


def process(path, dry_run):
    original, sr = read_mono(path)
    name = os.path.basename(path)
    before = measure(original, sr)
    if before['share'] == 0:
        return name, before, before, '', 0

    limit = hf_limit(before)
    level_original = rms(original)
    best = None
    source = original
    for _round in range(ROUNDS):
        x, after, status, filled_count, trimmed = clean_take(source, sr)
        if not (filled_count or trimmed):
            break
        if after['share'] >= before['share'] or after['peak'] > before['peak'] or after['hf'] > limit:
            break
        if not trimmed:
            x = x * (level_original / (rms(x) + 1e-12))
        # La mesure qui décide est celle du fichier encodé, pas du signal avant
        # écriture : le Vorbis retouche un peu le résidu.
        heard = decode_ogg(x, sr)
        got = measure(heard, sr)
        if got['share'] >= before['share'] or got['peak'] > before['peak'] or got['hf'] > limit:
            break
        best = (x, got, status, filled_count + (1 if trimmed else 0))
        if got['share'] <= 0.01:
            break
        source = heard

    if best is None:
        return name, before, before, f'restant ({before["share"]:.0%})', 0
    x, got, status, count = best
    if not dry_run:
        sf.write(path, x, sr, format='OGG', subtype='VORBIS')
    return name, before, got, status, count


def main():
    dry_run = '--dry-run' in sys.argv
    print(f"{'file':26} {'fort avant':>10} {'pic':>6} {'fort après':>10} {'pic':>6} {'plages':>6}  état")
    touched = 0
    for path in sorted(glob.glob('public/audio/engines/*.ogg')):
        name, before, after, status, count = process(path, dry_run)
        if count:
            touched += 1
        if count or before['share'] > 0:
            print(
                f"{name:26} {before['share']:9.0%} {before['peak']:6.1f} "
                f"{after['share']:9.0%} {after['peak']:6.1f} {count:6d}  {status}"
            )
    print(f'{touched} fichier(s) {"à nettoyer" if dry_run else "nettoyé(s)"}')


if __name__ == '__main__':
    main()
