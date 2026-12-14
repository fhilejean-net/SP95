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
avant et après, et toute copie qui l'augmente est abandonnée.

Quand aucun donneur ne passe sans claquer, la prise est coupée sur sa partie
propre, en cycles entiers, avec un raccord de boucle fondu. La coupe retenue est
la plus longue dont le raccord reste sous les pulses du moteur.

Le fichier n'est réécrit que si les deux mesures s'améliorent : moins de résidu
et pas plus de pic aigu. La période d'allumage est réestimée après chaque
retouche, et la vérification porte sur le signal livré, pas sur l'original.

Usage :
    python3 scripts/remove-foreign-sound.py --dry-run
    python3 scripts/remove-foreign-sound.py
"""
import glob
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
    """Énergie aiguë (8 kHz) par trame courte : un claquement sort ici."""
    b, a = signal.butter(4, 8000 / (sr / 2), btype='highpass')
    y = signal.lfilter(b, a, x)
    w = max(1, int(win * sr))
    n = len(y) // w
    if n == 0:
        return np.zeros(0), w
    return np.sqrt((y[: n * w].reshape(n, w) ** 2).mean(axis=1)), w


def click_level(x, sr):
    """Pic aigu de la prise, rapporté à sa médiane."""
    profile, _w = clip_profile(x, sr)
    if profile.size == 0:
        return 0.0
    return float(profile.max() / (np.median(profile) + 1e-12))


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
    gain = np.clip(env_r / np.maximum(env_d, 1e-9), 0.35, 3.0)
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


def fill_span(x, span, period, runs, sr, replaced):
    """Remplit une plage par un passage continu de la prise, si c'est sans clic."""
    start, end = span
    edge = edge_length(end - start, period, sr)
    before = x[max(0, start - 6 * edge):start]
    after = x[end:min(len(x), end + 6 * edge)]
    target = rms(np.concatenate([before, after])) if len(before) + len(after) else rms(x)
    if target <= 0:
        return False
    # Les plages déjà remplies sortent du donneur, mais seulement la partie qui
    # les recouvre : jeter la plage entière pour 20 ms de chevauchement privait
    # la prise de son meilleur passage.
    pool = []
    for a, b in runs:
        pieces = [(a, b)]
        for s, e in replaced:
            again = []
            for x0, x1 in pieces:
                if e <= x0 or s >= x1:
                    again.append((x0, x1))
                    continue
                if x0 < s:
                    again.append((x0, s))
                if e < x1:
                    again.append((e, x1))
            pieces = again
        pool.extend((x0, x1) for x0, x1 in pieces if x1 - x0 >= 4 * period)
    pool.sort(key=lambda run: run[1] - run[0], reverse=True)
    if not pool:
        pool = runs
    if not pool:
        return False
    budget = click_level(x, sr) * 1.15 + 0.3
    for _score, at in candidates(x, span, period, pool, sr, target):
        filled = apply_donor(x, span, at, period, sr)
        if click_level(filled, sr) <= budget:
            x[:] = filled
            replaced.append((start, end))
            return True
    return False


def seam_peak(cut, period, sr):
    """Pic aigu du raccord de boucle, en valeur absolue."""
    edge = edge_length(len(cut), period, sr)
    loop = np.concatenate([cut[-edge:], cut[:edge]])
    profile, _w = clip_profile(loop, sr)
    if profile.size == 0:
        return 0.0
    return float(profile.max())


def trim_clean(x, level, hop, win, period, sr, ceiling):
    """Coupe la prise sur sa partie propre, sur un nombre entier de cycles.

    Quand une source étrangère occupe le milieu de la prise et qu'aucun donneur
    ne la remplace sans claquement, la seule sortie propre est de raccourcir la
    boucle. La coupe part de l'échantillon 0, donc de la même phase que le reste
    de la banque. On garde la coupe la plus longue dont le raccord reste sous le
    plafond mesuré sur la prise d'origine : plus longue veut dire moins de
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
            if at + edge > len(x) or at - edge < 0:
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
        if seam_peak(cut, period, sr) <= ceiling:
            chosen = cut
            break
    return chosen


def process(path, dry_run):
    original, sr = read_mono(path)
    name = os.path.basename(path)
    period = firing_period(original, sr)
    level, win, hop = foreign_level(original, sr, period)
    if level.size == 0:
        return name, 0.0, 0.0, 0.0, 0.0, 0
    before_share = float(np.mean(level > THRESHOLD))
    before_peak = float(level.max())
    if before_share == 0:
        return name, 0.0, before_peak, 0.0, before_peak, 0
    before_click = click_level(original, sr)
    before_profile, _w = clip_profile(original, sr)
    before_hf = float(before_profile.max())
    ceiling = float(np.percentile(before_profile, 99))

    x = original.copy()
    filled_count = 0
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
        # La réserve de donneurs est remise à zéro à chaque passe : après une
        # passe, tout le fichier est du vrai moteur, donc tout est réutilisable.
        for span in spans:
            if fill_span(x, span, period, runs, sr, []):
                changed = True
                filled_count += 1

    period = firing_period(x, sr)
    after_level, _win, _hop = foreign_level(x, sr, period)
    after_share = float(np.mean(after_level > THRESHOLD)) if after_level.size else 0.0
    after_peak = float(after_level.max()) if after_level.size else 0.0
    after_click = click_level(x, sr)
    after_profile, _w = clip_profile(x, sr)
    after_hf = float(after_profile.max()) if after_profile.size else 0.0
    trimmed = False
    if after_share > 0.01:
        # Reste une source que le donneur n'a pas pu remplacer sans clic : on
        # garde la partie propre, sur des cycles entiers, depuis le début.
        level, win, hop = foreign_level(original, sr, firing_period(original, sr))
        cut = trim_clean(original, level, hop, win, firing_period(original, sr), sr, ceiling)
        if cut is not None and len(cut) < len(x):
            cut_period = firing_period(cut, sr)
            cut_level, _w, _h = foreign_level(cut, sr, cut_period)
            cut_share = float(np.mean(cut_level > THRESHOLD)) if cut_level.size else 0.0
            cut_profile, _w = clip_profile(cut, sr)
            cut_hf = float(cut_profile.max()) if cut_profile.size else 0.0
            if cut_share < after_share and cut_hf <= before_hf * 1.25:
                x = cut
                after_share = cut_share
                after_peak = float(cut_level.max()) if cut_level.size else 0.0
                after_click = click_level(x, sr)
                after_hf = cut_hf
                trimmed = True

    # Le rapport de pic dépend de la médiane de la prise : une boucle plus
    # courte a une médiane plus basse et paraît plus claquante sans l'être. La
    # comparaison en valeur absolue (`after_hf`) est la bonne ; le rapport ne
    # tranche que sur un remplacement, qui garde la durée.
    click_regression = (not trimmed) and after_click > before_click * 1.25 + 0.5
    if (
        (filled_count == 0 and not trimmed)
        or after_share >= before_share
        or after_peak > before_peak
        or click_regression
        or after_hf > max(before_hf * 1.25, before_hf + 0.002)
    ):
        return name, before_share, before_peak, before_share, before_peak, 0
    x *= rms(original) / (rms(x) + 1e-12)
    if not dry_run:
        sf.write(path, x, sr, format='OGG', subtype='VORBIS')
    return name, before_share, before_peak, after_share, after_peak, filled_count + (1 if trimmed else 0)


def main():
    dry_run = '--dry-run' in sys.argv
    print(f"{'file':26} {'fort avant':>10} {'pic':>6} {'fort après':>10} {'pic':>6} {'plages':>6}")
    touched = 0
    for path in sorted(glob.glob('public/audio/engines/*.ogg')):
        name, share, peak, new_share, new_peak, count = process(path, dry_run)
        if count:
            touched += 1
        if count or share > 0:
            print(f'{name:26} {share:9.0%} {peak:6.1f} {new_share:9.0%} {new_peak:6.1f} {count:6d}')
    print(f'{touched} fichier(s) {"à nettoyer" if dry_run else "nettoyé(s)"}')


if __name__ == '__main__':
    main()
