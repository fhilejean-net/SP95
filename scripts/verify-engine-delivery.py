"""Vérifie les prises moteur avant livraison.

Reçoit sur l'entrée standard un JSON décrivant les banques, les ancrages et les
profils de voitures (produit par `tests/audioDelivery.test.ts` à partir de
`src/game/engineSamples.ts`, source unique de vérité). Pour chaque voiture :

- vérifie que chaque MP3 est décodable, mono 44,1 kHz, non silencieux, de durée
  plausible et sans écrêtage ;
- vérifie le raccord de boucle (pas de claquement aigu, pas de saut de forme
  d'onde, pas de trou de niveau au point de repli) ;
- vérifie la stabilité de chaque prise à son régime constant (dérive, plage,
  bords, niveau minimal, confiance de la piste par pics harmoniques et
  présence de la fondamentale attendue) ;
- simule un maintien à 3 000 tr/min avec le fondu du jeu et vérifie que la
  hauteur ne dérive pas ni ne saute ;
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
from scipy.ndimage import median_filter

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
# Stabilité des prises à régime constant (mêmes seuils que la fabrication).
TAKE_FRAME_S = 0.26
TAKE_HOP_S = 0.04
TAKE_TOL = 0.08
MAX_TAKE_MEDIAN_ERROR = 1.2
MAX_TAKE_DRIFT = 0.75
MAX_TAKE_ENDS = 1.0
MAX_TAKE_SPREAD = 2.2
MAX_TAKE_OUTLIER = 0.25
MIN_TAKE_CONF = 1.0
MIN_TAKE_RMSMIN = 0.45
MIN_TAKE_FUND_AMP = 0.20
MIN_TAKE_FUND_PROM = 2.5
# Maintien simulé à 3 000 tr/min.
HOLD_RPM = 3000.0
HOLD_DUR_S = 4.0
MAX_HOLD_ERROR = 1.5
MAX_HOLD_SPREAD = 3.0
MAX_HOLD_DRIFT = 1.0
MIN_HOLD_RMSMIN = 0.30
# Ralenti tenu du V12 : plusieurs secondes sans dérive, oscillation ni bougé.
IDLE_DUR_S = 6.0
MAX_IDLE_ERROR = 1.2
MAX_IDLE_SPREAD = 2.0
MAX_IDLE_DRIFT = 0.8
MIN_IDLE_RMSMIN = 0.45
MAX_IDLE_AMP_CV = 0.12
NON_BANK_SAMPLES = ('kart', 'bikeIdle', 'bikeRev')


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


def guided_pitch_track(car, y, active, fixed_rpm=None):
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
        if fixed_rpm is None:
            rpm = RPM_START + (RPM_END - RPM_START) * min(1.0, tc / DUR_SWEEP)
        else:
            rpm = fixed_rpm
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


def fine_pitch_track(y, sr, f_ref, frame=TAKE_FRAME_S, hop=TAKE_HOP_S, tol=TAKE_TOL, harms=6):
    """Suit la fondamentale d'allumage par pics harmoniques, pour un régime constant."""
    n = int(frame * sr)
    h = int(hop * sr)
    if len(y) < n:
        return np.zeros((0, 3))
    nfft = 1 << int(np.ceil(np.log2(max(65536, n * 8))))
    win = np.hanning(n)
    df = sr / nfft
    sos = signal.butter(4, [35 / (sr / 2), 3600 / (sr / 2)], btype='band', output='sos')
    yb = signal.sosfiltfilt(sos, y)
    out = []
    for st in range(0, len(y) - n + 1, h):
        seg = yb[st:st + n] * win
        if float(np.sqrt(np.mean(seg * seg))) < 1e-5:
            continue
        sp = np.abs(np.fft.rfft(seg, nfft))
        fks = []
        wks = []
        for k in range(1, harms + 1):
            fc = k * f_ref
            if fc < 40:
                continue
            if fc > 3400:
                break
            lo = int(max(2, np.floor(fc * (1 - tol) / df)))
            hi = int(min(len(sp) - 3, np.ceil(fc * (1 + tol) / df)))
            if hi <= lo + 2:
                continue
            j = lo + int(np.argmax(sp[lo:hi]))
            a = np.log(sp[j - 1] + 1e-12)
            b = np.log(sp[j] + 1e-12)
            c = np.log(sp[j + 1] + 1e-12)
            den = a - 2 * b + c
            d = 0.5 * (a - c) / den if abs(den) > 1e-9 else 0.0
            d = float(np.clip(d, -0.5, 0.5))
            pk_f = (j + d) * df
            band = sp[max(2, j - 40):min(len(sp) - 2, j + 41)]
            prom = (sp[j] + 1e-12) / (float(np.median(band)) + 1e-12)
            if prom < 2.0:
                continue
            fks.append(pk_f / k)
            wks.append((prom ** 0.25) / np.sqrt(k))
        if not fks:
            continue
        fks = np.array(fks)
        wks = np.array(wks)
        order = np.argsort(fks)
        fks = fks[order]
        wks = wks[order]
        cw = np.cumsum(wks)
        med = fks[np.searchsorted(cw, 0.5 * cw[-1])]
        keep = np.abs(fks / med - 1) < 0.035
        if np.any(keep):
            f_est = float(np.sum(fks[keep] * wks[keep]) / np.sum(wks[keep]))
            conf = float(np.sum(wks[keep]))
        else:
            f_est = float(med)
            conf = 0.0
        out.append(((st + n / 2) / sr, f_est, conf))
    return np.array(out) if out else np.zeros((0, 3))


def expected_peak(y, sr, f_exp):
    """Cherche le pic spectral de la fondamentale attendue et sa proéminence."""
    n = len(y)
    nfft = 1 << 18
    sp = np.abs(np.fft.rfft((y - np.mean(y)) * np.hanning(n), nfft))
    df = sr / nfft
    freqs = np.fft.rfftfreq(nfft, 1.0 / sr)
    band = (freqs > 25) & (freqs < 1500)
    peak_max = float(np.max(sp[band])) + 1e-12
    lo = max(2, int(np.floor(f_exp * 0.97 / df)))
    hi = min(len(sp) - 3, int(np.ceil(f_exp * 1.03 / df)))
    j = lo + int(np.argmax(sp[lo:hi]))
    a = np.log(sp[j - 1] + 1e-12)
    b = np.log(sp[j] + 1e-12)
    c = np.log(sp[j + 1] + 1e-12)
    den = a - 2 * b + c
    d = 0.5 * (a - c) / den if abs(den) > 1e-9 else 0.0
    d = float(np.clip(d, -0.5, 0.5))
    f_peak = (j + d) * df
    local = sp[max(2, j - 160):min(len(sp) - 2, j + 161)]
    prom = (sp[j] + 1e-12) / (float(np.median(local)) + 1e-12)
    return {
        'f_peak': float(f_peak),
        'error_pct': round(100.0 * (f_peak / f_exp - 1.0), 2),
        'amp': float(sp[j] / peak_max),
        'prom': float(prom),
    }


def analyze_take(y, sr, f_exp):
    """Mesure la stabilité à régime constant d'une prise (piste fine + spectre)."""
    dur = len(y) / sr
    tr = fine_pitch_track(y, sr, f_exp)
    if len(tr) < 6:
        return {'fail': 'piste perdue', 'frames': int(len(tr)), 'dur': round(dur, 3)}
    t_all, f_all, c_all = tr.T
    pct_all = f_all / f_exp * 100.0
    # Tolérance ±6 % : un changement de rapport de 5 % doit entrer dans les
    # mesures au lieu d'être masqué comme un simple bruit de piste.
    good = (np.abs(pct_all - 100.0) < 6.0) & (c_all >= 0.35)
    if int(np.sum(good)) < max(5, len(tr) // 2):
        good = np.abs(pct_all - 100.0) < 8.0
    if int(np.sum(good)) < 5:
        return {'fail': 'piste perdue', 'frames': int(len(tr)), 'dur': round(dur, 3)}
    t = t_all[good]
    fg = median_filter(pct_all[good], size=3, mode='nearest')
    slope = float(np.polyfit(t, fg, 1)[0]) if len(t) >= 3 else 0.0
    drift = slope * dur
    k = max(1, min(5, len(fg) // 5))
    ends = float(np.median(fg[-k:]) - np.median(fg[:k]))
    spread = float(np.percentile(fg, 95) - np.percentile(fg, 5))
    med = float(np.median(fg))
    win = int(0.05 * sr)
    rmsf = np.array([np.sqrt(np.mean(y[i:i + win] ** 2)) for i in range(0, len(y) - win + 1, win)])
    rmsmin = float(rmsf.min() / (np.median(rmsf) + 1e-12)) if len(rmsf) else 0.0
    peak = expected_peak(y, sr, f_exp)
    return {
        'dur': round(dur, 3),
        'frames': int(len(tr)),
        'median_error_pct': round(abs(med - 100.0), 2),
        'drift_pct': round(drift, 2),
        'ends_pct': round(ends, 2),
        'spread_pct': round(spread, 2),
        'conf': round(float(np.median(c_all[good])), 2),
        'outlier_frac': round(float(1.0 - np.mean(good)), 2),
        'rmsmin': round(rmsmin, 2),
        'f_peak': peak['f_peak'],
        'peak_error_pct': peak['error_pct'],
        'fund_amp': round(peak['amp'], 2),
        'fund_prom': round(peak['prom'], 1),
    }


def take_stability_errors(sid, m):
    """Liste les défauts d'une prise instable, vide si elle est stable."""
    if 'fail' in m:
        return [f"{sid}: stabilité impossible ({m['fail']})"]
    out = []
    if not (2.0 <= m['dur'] <= 3.9):
        out.append(f"{sid}: durée {m['dur']} s hors plage 2,0–3,9 s")
    if m['median_error_pct'] > MAX_TAKE_MEDIAN_ERROR:
        out.append(f"{sid}: hauteur médiane à {m['median_error_pct']} % du palier")
    if abs(m['drift_pct']) > MAX_TAKE_DRIFT:
        out.append(f"{sid}: dérive de {m['drift_pct']} % en tenant la note")
    if abs(m['ends_pct']) > MAX_TAKE_ENDS:
        out.append(f"{sid}: écart début/fin de {m['ends_pct']} %")
    if m['spread_pct'] > MAX_TAKE_SPREAD:
        out.append(f"{sid}: hauteur qui oscille de {m['spread_pct']} %")
    if m['conf'] < MIN_TAKE_CONF:
        out.append(f"{sid}: confiance de piste {m['conf']} trop faible")
    if m['outlier_frac'] > MAX_TAKE_OUTLIER:
        out.append(f"{sid}: {round(100 * m['outlier_frac'])} % des trames hors du palier")
    if m['rmsmin'] < MIN_TAKE_RMSMIN:
        out.append(f"{sid}: trou de niveau dans la prise ({m['rmsmin']})")
    if m['fund_amp'] < MIN_TAKE_FUND_AMP or m['fund_prom'] < MIN_TAKE_FUND_PROM:
        out.append(
            f"{sid}: fondamentale attendue absente (amplitude {m['fund_amp']}, proéminence {m['fund_prom']})"
        )
    return out


def synthesize_hold(car, bank, buffers, anchors, pulses, rpm=HOLD_RPM, dur_s=HOLD_DUR_S):
    """Maintien à régime fixe avec le même fondu et le même alignement que le jeu."""
    n_total = int(SR * dur_s)
    block = int(0.010 * SR)
    out = np.zeros(n_total)
    active_mask = np.zeros(n_total, dtype=bool)
    layers = [{'sample': sid} for sid in bank]
    bias = car.get('bias', 1.0)
    state = {}
    cursor = 0
    for b in range((n_total + block - 1) // block):
        n = min(block, n_total - cursor)
        mix = engine_sample_mix(layers, anchors, rpm, bias)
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


def measure_hold(car, y, active, bank_pulses, rpm=HOLD_RPM, dur_s=HOLD_DUR_S):
    """Stabilité de la hauteur et du niveau pendant un maintien à régime fixe.

    La hauteur attendue est celle que le jeu produit réellement : régime ×
    allumages de la banque × biais de la voiture. La piste fine par pics
    harmoniques est la même que pour la stabilité des prises ; elle reste juste
    même quand les harmoniques hautes sont faibles (K24, birotor).
    """
    bias = car.get('bias', 1.0)
    f_exp = rpm * bank_pulses * bias / 60.0
    tr = fine_pitch_track(y, SR, f_exp, frame=0.30, hop=0.05, tol=TAKE_TOL)
    if len(tr) < 12:
        return None
    t_all, f_all, c_all = tr.T
    pct_all = f_all / f_exp * 100.0
    good = (t_all >= 0.5) & (t_all <= dur_s - 0.2) & (c_all >= 0.35) & (np.abs(pct_all - 100.0) < 4.0)
    if int(np.sum(good)) < 8:
        return None
    t = t_all[good]
    fg = median_filter(pct_all[good], size=3, mode='nearest')
    slope = float(np.polyfit(t, fg, 1)[0])
    drift = slope * float(t[-1] - t[0])
    win = int(0.1 * SR)
    rmsf = np.array(
        [np.sqrt(np.mean(y[i:i + win] ** 2)) for i in range(0, len(y) - win + 1, win) if np.any(active[i:i + win])]
    )
    rmsmin = float(rmsf.min() / (np.median(rmsf) + 1e-12)) if len(rmsf) else 0.0
    amp_cv = float(np.std(rmsf) / (np.mean(rmsf) + 1e-12)) if len(rmsf) else 9.0
    return {
        'frames': int(len(t)),
        'median_error_pct': round(abs(float(np.median(fg)) - 100.0), 2),
        'spread_pct': round(float(np.percentile(fg, 95) - np.percentile(fg, 5)), 2),
        'drift_pct': round(drift, 2),
        'rmsmin': round(rmsmin, 2),
        'amp_cv': round(amp_cv, 3),
    }


def self_test():
    """Auto-test : une prise stable passe, une prise qui dérive ou fausse échoue."""
    sr = 44100
    t = np.arange(int(2.5 * sr)) / sr
    rng = np.random.default_rng(7)

    def tone(f0, glide=0.0, rev=0.0, step=None):
        f = f0 * (1.0 + glide * t / t[-1])
        if rev:
            u = (t - t[-1] / 2) / 0.32
            f = f * (1.0 + rev * np.exp(-0.5 * u * u))
        if step is not None:
            # Changement de rapport (ou de vitesse) en plein milieu : la note
            # saute d'un coup au lieu de tenir le palier.
            f = np.where(t < t[-1] * 0.5, f, f * step)
        ph = 2 * np.pi * np.cumsum(f) / sr
        y = np.zeros_like(t)
        for k, a in enumerate([1.0, 0.55, 0.35, 0.22, 0.15, 0.1], start=1):
            y += a * np.sin(k * ph + 0.3 * k)
        y += 0.015 * rng.standard_normal(len(t))
        return y / np.max(np.abs(y)) * 0.5

    f_exp = 200.0
    clean = tone(f_exp)
    m_clean = analyze_take(clean, sr, f_exp)
    e_clean = take_stability_errors('clean', m_clean)
    # Prise instable : la hauteur monte de 10 % pendant la note.
    bad = tone(f_exp, glide=0.10)
    m_bad = analyze_take(bad, sr, f_exp)
    e_bad = take_stability_errors('glissando', m_bad)
    # Prise stable mais fausse : 160 Hz au lieu de 200.
    wrong = tone(160.0)
    m_wrong = analyze_take(wrong, sr, f_exp)
    e_wrong = take_stability_errors('fausse', m_wrong)
    # Coup de gaz au milieu d'un maintien : la hauteur monte puis revient.
    rev = tone(f_exp, rev=0.14)
    m_rev = analyze_take(rev, sr, f_exp)
    e_rev = take_stability_errors('coup de gaz', m_rev)
    # Changement de rapport (ou de vitesse) : la hauteur saute de 5 %.
    gear = tone(f_exp, step=0.95)
    m_gear = analyze_take(gear, sr, f_exp)
    e_gear = take_stability_errors('changement de rapport', m_gear)
    ok = (not e_clean) and bool(e_bad) and bool(e_wrong) and bool(e_rev) and bool(e_gear)
    out = {
        'ok': ok,
        'clean_errors': e_clean,
        'unstable_errors': e_bad,
        'wrong_pitch_errors': e_wrong,
        'rev_errors': e_rev,
        'gear_errors': e_gear,
        'clean_metrics': m_clean,
    }
    print(json.dumps(out, ensure_ascii=False))
    return 0 if ok else 1


def main():
    config = json.load(sys.stdin)
    samples = config['samples']
    banks = config['banks']
    cars = config['cars']
    anchors = {sid: float(meta['anchor']) for sid, meta in samples.items()}
    pulses = {sid: float(meta['pulses']) for sid, meta in samples.items()}
    errors = []
    reports = []
    hold_reports = []
    take_metrics = []

    # 1. Format, téléphone, raccords et stabilité de toutes les prises.
    buffers = {}
    seam_worst = {'join_hf': 0.0, 'step': 0.0, 'edge_min': 9.0}
    worst_take = {
        'median_error_pct': 0.0, 'drift_pct': 0.0, 'ends_pct': 0.0, 'spread_pct': 0.0,
        'rmsmin': 9.0, 'conf': 99.0, 'fund_amp': 9.0, 'fund_prom': 999.0,
    }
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
        if sid not in NON_BANK_SAMPLES:
            f_exp = (anchors[sid] * pulses[sid]) / 60.0
            m = analyze_take(y, sr, f_exp)
            take_metrics.append({'sample': sid, **m})
            for msg in take_stability_errors(sid, m):
                errors.append(msg)
            if 'fail' not in m:
                worst_take['median_error_pct'] = max(worst_take['median_error_pct'], m['median_error_pct'])
                worst_take['drift_pct'] = max(worst_take['drift_pct'], abs(m['drift_pct']))
                worst_take['ends_pct'] = max(worst_take['ends_pct'], abs(m['ends_pct']))
                worst_take['spread_pct'] = max(worst_take['spread_pct'], m['spread_pct'])
                worst_take['rmsmin'] = min(worst_take['rmsmin'], m['rmsmin'])
                worst_take['conf'] = min(worst_take['conf'], m['conf'])
                worst_take['fund_amp'] = min(worst_take['fund_amp'], m['fund_amp'])
                worst_take['fund_prom'] = min(worst_take['fund_prom'], m['fund_prom'])

    # 2. Maintien à 3 000 tr/min : la hauteur ne doit ni dériver ni sauter.
    for car in cars:
        bank_key = car['bank']
        if bank_key not in banks:
            continue
        ids = banks[bank_key]
        if any(sid not in buffers for sid in ids):
            continue
        hold, active = synthesize_hold(car, ids, buffers, anchors, pulses)
        hm = measure_hold(car, hold, active, pulses[ids[0]])
        if hm is None:
            errors.append(f"{car['id']}: maintien à 3 000 tr/min illisible")
            continue
        hold_reports.append({'car': car['id'], 'bank': bank_key, **hm})
        cid = car['id']
        if hm['median_error_pct'] > MAX_HOLD_ERROR:
            errors.append(f"{cid}: maintien à 3 000 tr/min à {hm['median_error_pct']} % de la cible")
        if hm['spread_pct'] > MAX_HOLD_SPREAD:
            errors.append(f"{cid}: hauteur qui oscille de {hm['spread_pct']} % à 3 000 tr/min")
        if abs(hm['drift_pct']) > MAX_HOLD_DRIFT:
            errors.append(f"{cid}: dérive de {hm['drift_pct']} % à 3 000 tr/min")
        if hm['rmsmin'] < MIN_HOLD_RMSMIN:
            errors.append(f"{cid}: trou de niveau à 3 000 tr/min ({hm['rmsmin']})")

    # 3. Montée en régime simulée et mesure de hauteur pour chaque voiture.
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

    # 2 bis. Ralenti tenu du V12 : régulier sur plusieurs secondes, sans
    # dérive de hauteur ni variation de niveau.
    idle_report = None
    v12_car = next((c for c in cars if c['bank'] == 'v12' and c['id'] == 'aventador'), None)
    if v12_car is None:
        v12_car = next((c for c in cars if c['bank'] == 'v12'), None)
    if v12_car is not None and 'v12' in banks and all(sid in buffers for sid in banks['v12']):
        idle_rpm = float(v12_car.get('idle', 850.0))
        idle_ids = banks['v12']
        idle_y, idle_active = synthesize_hold(
            v12_car, idle_ids, buffers, anchors, pulses, rpm=idle_rpm, dur_s=IDLE_DUR_S
        )
        idle_m = measure_hold(
            v12_car, idle_y, idle_active, pulses[idle_ids[0]], rpm=idle_rpm, dur_s=IDLE_DUR_S
        )
        if idle_m is None:
            errors.append("ralenti V12 illisible")
        else:
            idle_report = {'car': v12_car['id'], 'bank': 'v12', 'rpm': round(idle_rpm, 1), **idle_m}
            cid = v12_car['id']
            if idle_m['median_error_pct'] > MAX_IDLE_ERROR:
                errors.append(f"{cid}: ralenti V12 à {idle_m['median_error_pct']} % de la cible")
            if idle_m['spread_pct'] > MAX_IDLE_SPREAD:
                errors.append(f"{cid}: ralenti V12 qui oscille de {idle_m['spread_pct']} %")
            if abs(idle_m['drift_pct']) > MAX_IDLE_DRIFT:
                errors.append(f"{cid}: ralenti V12 qui dérive de {idle_m['drift_pct']} %")
            if idle_m['rmsmin'] < MIN_IDLE_RMSMIN:
                errors.append(f"{cid}: trou de niveau au ralenti V12 ({idle_m['rmsmin']})")
            if idle_m['amp_cv'] > MAX_IDLE_AMP_CV:
                errors.append(f"{cid}: niveau du ralenti V12 irrégulier (CV {idle_m['amp_cv']})")

    out = {
        'ok': not errors,
        'errors': errors,
        'worst_seam': {k: round(v, 3) for k, v in seam_worst.items()},
        'worst_take': {k: round(v, 3) for k, v in worst_take.items()},
        'takes': len(take_metrics),
        'holds': hold_reports,
        'idle_hold': idle_report,
        'samples': len(samples),
        'cars': reports,
    }
    print(json.dumps(out, ensure_ascii=False))
    return 0 if not errors else 1


if __name__ == '__main__':
    if '--self-test' in sys.argv:
        sys.exit(self_test())
    sys.exit(main())
