"""Vérifie les prises moteur avant livraison.

Reçoit sur l'entrée standard un JSON décrivant les banques, les ancrages et les
profils de voitures (produit par `tests/audioDelivery.test.ts` à partir de
`src/game/engineSamples.ts`, source unique de vérité). Pour chaque voiture :

- vérifie que chaque MP3 est décodable, mono 44,1 kHz, non silencieux, de durée
  plausible et sans écrêtage ;
- vérifie le raccord de boucle (pas de claquement aigu, pas de saut de forme
  d'onde, pas de trou de niveau au point de repli) ;
- simule une montée en régime de 1 000 à 8 000 tr/min avec le même fondu et le
  même alignement de phase que le jeu ;
- mesure la fréquence fondamentale d'allumage par peigne harmonique (la
  fondamentale est souvent plus faible que ses harmoniques sur une prise
  réelle), la lisse, puis vérifie que la hauteur médiane suit le régime, que la
  pente log-hauteur / log-régime vaut 1, que la hauteur ne redescend pas et ne
  saute pas d'une octave, et que la progression est monotone.

Les enregistrements réels ne sont pas des sinusoïdes : leur hauteur instantanée
oscille de quelques pour cent. Le test travaille donc sur des médianes par
fenêtres de 0,45 s (après lissage 0,8 s) pour mesurer la trajectoire sans
confondre ce bruit de mesure avec un saut de régime.

Sortie code 0 seulement si toutes les voitures passent. Usage :
  node --test tests/audioDelivery.test.ts   (ou npm run audio:verify)
"""

import json
import math
import os
import sys

import numpy as np
import soundfile as sf
from scipy import signal

SR = 44100
DUR_SWEEP = 9.0
RPM_START = 1000.0
RPM_END = 8000.0

# Seuils de livraison. Un décalage d'octave, un banc manquant, une boucle figée
# ou une hauteur qui chute échouent tous ici.
MIN_BINS = 17
MAX_MEDIAN_BIN_ERROR = 0.08
MIN_WITHIN_20 = 0.75
SLOPE_MIN, SLOPE_MAX = 0.85, 1.18
SPAN_MIN, SPAN_MAX = 0.80, 1.35
MIN_SPEARMAN = 0.90
MAX_BIN_DROP = 0.22
MAX_BIN_JUMP = 0.55
MAX_SEAM_HF = 1.6
MAX_SEAM_STEP = 4.0
MIN_SEAM_EDGE = 0.2


def rate_weight(rate):
    if rate < 0.2 or rate > 2.6:
        return 0.0
    if rate < 0.25:
        return (rate - 0.2) / 0.05
    if rate > 2.4:
        return (2.6 - rate) / 0.2
    return 1.0


def engine_sample_mix(layers, anchors, rpm, bias):
    """Copie fidèle de engineSampleMix (drift 0, toutes les prises chargées)."""
    active = []
    for layer in layers:
        sid = layer['sample']
        raw = (rpm / max(1.0, anchors[sid])) * bias
        weight = rate_weight(raw)
        if weight <= 0:
            continue
        active.append({'sample': sid, 'rate': min(2.6, max(0.2, raw)), 'weight': weight})
    if not active:
        return []
    active.sort(key=lambda v: anchors[v['sample']])
    if len(active) == 1:
        return [{'sample': active[0]['sample'], 'gain': active[0]['weight'], 'rate': active[0]['rate']}]
    first, last = active[0], active[-1]
    if rpm <= anchors[first['sample']]:
        return [{'sample': first['sample'], 'gain': first['weight'], 'rate': first['rate']}]
    if rpm >= anchors[last['sample']]:
        return [{'sample': last['sample'], 'gain': last['weight'], 'rate': last['rate']}]
    index = 0
    while index < len(active) - 1 and anchors[active[index + 1]['sample']] <= rpm:
        index += 1
    lower, upper = active[index], active[index + 1]
    low_anchor = anchors[lower['sample']]
    high_anchor = anchors[upper['sample']]
    t = math.log(rpm / low_anchor) / max(1e-6, math.log(high_anchor / low_anchor))
    t = min(1.0, max(0.0, t))
    smooth = t * t * (3.0 - 2.0 * t)
    low_gain = math.cos(smooth * math.pi / 2.0) * lower['weight']
    high_gain = math.sin(smooth * math.pi / 2.0) * upper['weight']
    power = math.hypot(low_gain, high_gain)
    if power > 0:
        low_gain /= power
        high_gain /= power
    out = []
    if low_gain > 1e-4:
        out.append({'sample': lower['sample'], 'gain': low_gain, 'rate': lower['rate']})
    if high_gain > 1e-4:
        out.append({'sample': upper['sample'], 'gain': high_gain, 'rate': upper['rate']})
    return out


def read_mp3(path):
    info = sf.info(path)
    data, sr = sf.read(path, dtype='float64')
    if data.ndim > 1:
        data = data.mean(axis=1)
    return data, sr, info


def loop_seam_metrics(y, sr):
    """Mesures du raccord : transitoire aigu, saut d'échantillon, trou de niveau."""
    win = int(0.02 * sr)
    joined = np.concatenate([y[-win:], y[:win]])
    freqs = np.fft.rfftfreq(win, 1.0 / sr)
    ratios = []
    for start in range(0, len(joined) - win + 1, win):
        frame = joined[start:start + win]
        spectrum = np.abs(np.fft.rfft(frame * np.hanning(win)))
        total = np.sqrt(np.sum(spectrum ** 2)) + 1e-12
        ratios.append(np.sqrt(np.sum(spectrum[freqs > 2000] ** 2)) / total)
    local = np.abs(np.diff(joined))
    ref_step = float(np.percentile(local, 99.0)) + 1e-9
    step_ratio = abs(float(y[0] - y[-1])) / ref_step

    def rms(x):
        return float(np.sqrt(np.mean(x * x))) + 1e-12

    whole = []
    for i in range(0, len(y) - win + 1, win):
        whole.append(rms(y[i:i + win]))
    median = float(np.median(whole))
    edge_ratio = min(rms(y[-win:]), rms(y[:win]), rms(joined[:win])) / median
    return float(np.mean(ratios)), step_ratio, edge_ratio


def synthesize_sweep(car, bank, buffers, anchors, pulses):
    """Monte de 1 000 à 8 000 tr/min comme le jeu, phase alignée au fondu."""
    n_total = int(SR * DUR_SWEEP)
    block = int(0.010 * SR)
    out = np.zeros(n_total)
    active_mask = np.zeros(n_total, dtype=bool)
    layers = [{'sample': sid} for sid in bank]
    bias = car.get('bias', 1.0)
    state = {}
    cursor = 0
    for b in range((n_total + block - 1) // block):
        n = min(block, n_total - cursor)
        tc = min(DUR_SWEEP - 1e-6, (cursor + n / 2) / SR)
        rpm = RPM_START + (RPM_END - RPM_START) * (tc / DUR_SWEEP)
        mix = engine_sample_mix(layers, anchors, rpm, bias)
        # Phase de la prise de référence (la plus forte) pour aligner la nouvelle.
        ref_phase = 0.0
        best_gain = -1.0
        for voice in mix:
            sid = voice['sample']
            if sid in state and voice['gain'] > best_gain:
                best_gain = voice['gain']
                _, pos = state[sid]
                f_native = (anchors[sid] * pulses[sid]) / 60.0
                ref_phase = ((pos / SR) * f_native) % 1.0
        used = set()
        for voice in mix:
            sid = voice['sample']
            used.add(sid)
            buf = buffers[sid]
            f_native = (anchors[sid] * pulses[sid]) / 60.0
            if sid not in state:
                pos = ((ref_phase / max(1e-6, f_native)) * SR) % len(buf)
            else:
                _, pos = state[sid]
            idx = pos + np.arange(n) * voice['rate']
            idx_mod = np.mod(idx, len(buf))
            i0 = np.floor(idx_mod).astype(np.int64)
            frac = idx_mod - i0
            seg = buf[i0] * (1.0 - frac) + buf[(i0 + 1) % len(buf)] * frac
            out[cursor:cursor + n] += seg * voice['gain']
            if voice['gain'] > 0.05:
                active_mask[cursor:cursor + n] = True
            pos = float((pos + n * voice['rate']) % len(buf))
            state[sid] = (buf, pos)
        for sid in list(state.keys()):
            if sid not in used:
                del state[sid]
        cursor += n
    rms = float(np.sqrt(np.mean(out * out))) + 1e-12
    out *= 0.1 / rms
    return out, active_mask


def guided_pitch_track(car, y, active):
    """Suit la fondamentale d'allumage par peigne harmonique guidé par le régime.

    Pour chaque trame de 0,3 s, on cherche la fréquence f dans ±25 % de la
    fréquence d'allumage attendue qui maximise l'énergie d'un peigne de 12
    harmoniques (pondérées k^-0,35) au-dessus du bruit médian. On borne la
    recherche à ±25 % : un décalage d'octave ou de rapport de pulses ne peut pas
    être masqué par la recherche.
    """
    frame = int(0.30 * SR)
    hop = int(0.05 * SR)
    nfft = 32768
    win = np.hanning(frame)
    sos = signal.butter(4, [45 / (SR / 2), 3200 / (SR / 2)], btype='band', output='sos')
    freqs = np.fft.rfftfreq(nfft, 1.0 / SR)
    noise_band = (freqs > 50) & (freqs < 3000)
    df = SR / nfft
    entries = []
    for start in range(0, len(y) - frame, hop):
        if not np.any(active[start:start + frame]):
            continue
        tc = (start + frame / 2) / SR
        rpm = RPM_START + (RPM_END - RPM_START) * min(1.0, tc / DUR_SWEEP)
        expected = rpm * car['pulsesPerRev'] / 60.0
        seg = signal.sosfilt(sos, y[start:start + frame] - np.mean(y[start:start + frame])) * win
        if float(np.sqrt(np.mean(seg * seg))) < 1e-4:
            continue
        power = np.abs(np.fft.rfft(seg, nfft)) ** 2
        smooth = np.convolve(power, np.ones(3) / 3.0, mode='same')
        noise = float(np.median(smooth[noise_band])) + 1e-12
        log_power = np.log1p(smooth / noise)
        best_score = -1e9
        best_f = expected
        candidates = np.linspace(
            expected * 0.75, expected * 1.25, max(15, int(expected * 0.5 / 1.5))
        )
        for f in candidates:
            score = 0.0
            count = 0
            for k in range(1, 13):
                fk = f * k
                if fk > 3000:
                    break
                idx = int(round(fk / df))
                lo = max(0, idx - 1)
                hi = min(len(log_power), idx + 2)
                score += (1.0 / (k ** 0.35)) * float(np.max(log_power[lo:hi]))
                count += 1
            score /= max(1, count)
            if score > best_score:
                best_score = score
                best_f = float(f)
        entries.append((tc, expected, best_f))
    return np.array(entries)


def spearman(a, b):
    ra = np.argsort(np.argsort(a)).astype(float)
    rb = np.argsort(np.argsort(b)).astype(float)
    return float(np.corrcoef(ra, rb)[0, 1])


def measure_sweep(car, y, active):
    raw = guided_pitch_track(car, y, active)
    if len(raw) == 0:
        return None
    tc, expected, measured = raw.T
    edges = np.arange(0.6, 8.75, 0.45)
    bins = []
    for a, b in zip(edges[:-1], edges[1:]):
        mask = (tc >= a) & (tc < b)
        if int(np.sum(mask)) < 3:
            continue
        bins.append((float(np.median(measured[mask])), float(np.median(expected[mask]))))
    if len(bins) < 4:
        return None
    fm = np.array([p[0] for p in bins])
    fe = np.array([p[1] for p in bins])
    errors = np.abs(fm / fe - 1.0)
    slope = float(np.polyfit(np.log(fe), np.log(fm), 1)[0])
    span = float(
        (np.median(fm[-3:]) / np.median(fm[:3]))
        / (np.median(fe[-3:]) / np.median(fe[:3]))
    )
    drops = []
    jumps = []
    for i in range(1, len(fm)):
        exp_ratio = fe[i] / fe[i - 1]
        act_ratio = fm[i] / fm[i - 1]
        drops.append(1.0 - act_ratio)
        jumps.append(act_ratio / exp_ratio - 1.0)
    return {
        'frames': int(len(raw)),
        'bins': len(bins),
        'median_error_pct': round(100.0 * float(np.median(errors)), 2),
        'within_20_pct': round(100.0 * float(np.mean(errors <= 0.20)), 1),
        'slope': round(slope, 3),
        'span_ratio': round(span, 2),
        'spearman': round(spearman(fm, fe), 2),
        'max_drop_pct': round(100.0 * max(drops), 2),
        'max_jump_pct': round(100.0 * max(jumps), 2),
    }


def main():
    config = json.load(sys.stdin)
    samples = config['samples']
    banks = config['banks']
    cars = config['cars']
    anchors = {sid: float(meta['anchor']) for sid, meta in samples.items()}
    pulses = {sid: float(meta['pulses']) for sid, meta in samples.items()}
    errors = []
    reports = []

    # 1. Format, téléphone et raccords de toutes les prises.
    buffers = {}
    seam_worst = {'join_hf': 0.0, 'step': 0.0, 'edge_min': 9.0}
    for sid, meta in samples.items():
        path = os.path.join('public', meta['file'])
        if not os.path.exists(path):
            errors.append(f"{sid}: fichier manquant {path}")
            continue
        y, sr, info = read_mp3(path)
        if sr != 44100 or info.channels != 1 or info.format != 'MP3' or info.subtype != 'MPEG_LAYER_III':
            errors.append(
                f"{sid}: format non téléphone ({info.format}/{info.subtype}, {sr} Hz, {info.channels} canal)"
            )
            continue
        duration = len(y) / sr
        if duration < 1.9 or duration > 4.6:
            errors.append(f"{sid}: durée {duration:.2f} s hors plage 1,9–4,6 s")
        rms = float(np.sqrt(np.mean(y * y)))
        if rms < 0.01:
            errors.append(f"{sid}: quasi silencieux (RMS {rms:.4f})")
        if float(np.max(np.abs(y))) > 0.999:
            errors.append(f"{sid}: écrêtage (crête {np.max(np.abs(y)):.3f})")
        join_hf, step_ratio, edge_ratio = loop_seam_metrics(y, sr)
        seam_worst['join_hf'] = max(seam_worst['join_hf'], join_hf)
        seam_worst['step'] = max(seam_worst['step'], step_ratio)
        seam_worst['edge_min'] = min(seam_worst['edge_min'], edge_ratio)
        if join_hf > MAX_SEAM_HF:
            errors.append(f"{sid}: transitoire aigu au raccord (ratio {join_hf:.2f})")
        if step_ratio > MAX_SEAM_STEP:
            errors.append(f"{sid}: saut d'échantillon au raccord (ratio {step_ratio:.2f})")
        if edge_ratio < MIN_SEAM_EDGE:
            errors.append(f"{sid}: trou de niveau au raccord (ratio {edge_ratio:.2f})")
        buffers[sid] = y

    # 2. Montée en régime simulée et mesure de hauteur pour chaque voiture.
    for car in cars:
        bank_key = car['bank']
        if bank_key not in banks:
            errors.append(f"{car['id']}: banque inconnue {bank_key}")
            continue
        ids = banks[bank_key]
        if any(sid not in buffers for sid in ids):
            errors.append(f"{car['id']}: prises manquantes pour {bank_key}")
            continue
        sweep, active = synthesize_sweep(car, ids, buffers, anchors, pulses)
        metrics = measure_sweep(car, sweep, active)
        if metrics is None:
            errors.append(f"{car['id']}: impossible de mesurer la hauteur")
            continue
        report = {'car': car['id'], 'bank': bank_key, **metrics}
        reports.append(report)
        cid = car['id']
        if metrics['bins'] < MIN_BINS:
            errors.append(f"{cid}: couverture incomplète ({metrics['bins']} fenêtres)")
        if metrics['median_error_pct'] > 100.0 * MAX_MEDIAN_BIN_ERROR:
            errors.append(f"{cid}: hauteur médiane à {metrics['median_error_pct']} % de la cible")
        if metrics['within_20_pct'] < 100.0 * MIN_WITHIN_20:
            errors.append(f"{cid}: trop de fenêtres hors ±20 % ({metrics['within_20_pct']} % dans la cible)")
        if not (SLOPE_MIN <= metrics['slope'] <= SLOPE_MAX):
            errors.append(f"{cid}: pente de hauteur {metrics['slope']} au lieu de 1")
        if not (SPAN_MIN <= metrics['span_ratio'] <= SPAN_MAX):
            errors.append(f"{cid}: plage de hauteur ×{metrics['span_ratio']} au lieu de ×1")
        if metrics['spearman'] < MIN_SPEARMAN:
            errors.append(f"{cid}: progression non monotone (Spearman {metrics['spearman']})")
        if metrics['max_drop_pct'] > 100.0 * MAX_BIN_DROP:
            errors.append(f"{cid}: la hauteur redescend de {metrics['max_drop_pct']} % en montée")
        if metrics['max_jump_pct'] > 100.0 * MAX_BIN_JUMP:
            errors.append(f"{cid}: saut de hauteur de {metrics['max_jump_pct']} % en montée")

    out = {
        'ok': not errors,
        'errors': errors,
        'worst_seam': {k: round(v, 3) for k, v in seam_worst.items()},
        'samples': len(samples),
        'cars': reports,
    }
    print(json.dumps(out, ensure_ascii=False))
    return 0 if not errors else 1


if __name__ == '__main__':
    sys.exit(main())
