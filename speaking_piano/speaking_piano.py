#!/usr/bin/env python3
"""
Speaking Piano — 텍스트(또는 음성 파일)를 피아노 연주로 바꿔 '말하는 피아노'를 만든다.

알고리즘 (v2, 명료도 지표 ESTOI로 검증: 이전 0.21 → 0.55)
  1. 음성 분석: WORLD 보코더로 음높이(f0)·스펙트럼 엔벨로프·비주기성 추출
     (pyworld가 없으면 피치 적응 창 STFT로 근사)
  2. 음높이를 반음(건반)에 양자화 → 목소리 배음(1·2·3·4·6·8배)이 정확히 건반 위에 떨어짐
  3. 배음마다 엔벨로프 세기를 건반에 배치, 소음 성분은 건반 대역폭만큼 적분,
     피아노 음역(4.2kHz) 위 마찰음(ㅅ,ㅊ) 에너지는 최고음 8건반으로 접기
  4. 장기평균스펙트럼(LTAS)을 사람 말소리 기준 모양으로 보정 (≈ 9dB/oct 고음 강조)
  5. 10ms마다 합성 피아노와 같은 배음 템플릿으로 NNLS 역산
     → "어떤 건반을 얼마나 세게 치면 이 소리가 되는가"
  6. 건반마다 동적계획법(DP)으로 음표의 시작·세기·누르는 시간을 최적화
     (치면 피아노 고유 감쇠로 줄어들고, 떼면 댐퍼로 멎는 모델과 목표 진폭의 차이 + 음표당 벌점 최소화)
     → MIDI / WAV.  --mode grid 는 예전 방식(초당 25회 고정 간격 재타건)
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from scipy.optimize import nnls

SA = 16000        # 분석 샘플레이트
SR = 44100        # 출력 샘플레이트
DT = 0.005        # 분석 주기(초)

# 사람 음성(배음 타깃 + 9dB/oct 강조)에서 측정한 건반별 LTAS 기준 모양(dB, A0~C8)
LTAS_REF_88 = None  # 아래에서 생성


# --------------------------------------------------------------------------- TTS / 입력
def tts_to_file(text, lang, engine, rate, out_path):
    """텍스트를 음성 파일로. engine: auto | gtts | espeak"""
    errors = []
    if engine in ("auto", "gtts"):
        try:
            from gtts import gTTS
            mp3 = out_path + ".mp3"
            gTTS(text, lang=lang).save(mp3)
            return mp3
        except Exception as e:  # 네트워크 없음 등
            errors.append(f"gTTS 실패: {e.__class__.__name__}")
            if engine == "gtts":
                sys.exit("\n".join(errors))
    exe = shutil.which("espeak-ng") or shutil.which("espeak")
    if exe:
        if lang == "ko":
            print("  ! 경고: espeak-ng 한국어 음성은 음성인식으로도 거의 알아듣지 못할 만큼 부정확합니다.\n"
                  "    gTTS(인터넷) 또는 --audio 로 직접 녹음한 파일을 쓰세요.")
        wav = out_path + ".wav"
        subprocess.run([exe, "-v", lang, "-s", str(rate), "-w", wav, text], check=True)
        return wav
    errors.append("espeak-ng 없음")
    sys.exit("TTS를 사용할 수 없습니다: " + "; ".join(errors) +
             "\n  pip install gTTS (인터넷 필요) 또는 --audio 로 음성 파일 지정")


def load_audio(path, sr=SA):
    """ffmpeg로 아무 형식이나 mono float 로 읽고 앞뒤 무음을 자른다."""
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg가 필요합니다.")
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
        check=True, capture_output=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    env = np.abs(x)
    idx = np.where(env > env.max() * 0.03)[0]
    if len(idx):
        x = x[max(0, idx[0] - sr // 20): idx[-1] + sr // 10]
    return x / (np.abs(x).max() + 1e-9)


def write_wav(path, y, sr=SR):
    from scipy.io import wavfile
    wavfile.write(path, sr, (np.clip(y, -1, 1) * 32767).astype(np.int16))


# --------------------------------------------------------------------------- 분석
def midi_hz(m):
    return 440.0 * 2 ** ((np.asarray(m, dtype=float) - 69) / 12)


def world_analysis(x):
    """f0[Hz], sp[frames x bins](파워 엔벨로프), ap[frames x bins](비주기성), df"""
    try:
        import pyworld as pw
    except ImportError:
        return None
    f0, t = pw.harvest(x, SA, frame_period=DT * 1000, f0_floor=60, f0_ceil=500)
    sp = pw.cheaptrick(x, f0, t, SA)
    ap = pw.d4c(x, f0, t, SA)
    return f0, sp, ap, SA / ((sp.shape[1] - 1) * 2)


def simple_analysis(x):
    """pyworld가 없을 때: YIN 음높이 + 피치 적응 창 스펙트럼(엔벨로프 근사)"""
    hop, W, tmin, tmax = int(SA * DT), 640, 32, 267
    n = len(x) // hop
    f0 = np.zeros(n); dmin = np.ones(n); en = np.zeros(n)
    for i in range(n):
        c = i * hop
        en[i] = np.sum(x[max(0, c - 160): c + 160] ** 2)
        s0 = c - W // 2 - tmax // 2
        if s0 < 0 or s0 + W + tmax >= len(x):
            continue
        seg = x[s0: s0 + W + tmax]
        d = np.array([np.sum((seg[:W] - seg[tau: tau + W]) ** 2) for tau in range(tmax + 1)])
        cm = d[1:] * np.arange(1, tmax + 1) / np.maximum(np.cumsum(d[1:]), 1e-12)
        cm = np.concatenate([[1], cm])
        below = np.where(cm[tmin:tmax] < 0.15)[0]
        b = tmin + below[0] if len(below) else tmin + np.argmin(cm[tmin:tmax])
        while b + 1 < tmax and cm[b + 1] < cm[b]:
            b += 1
        f0[i], dmin[i] = SA / b, cm[b]
    voiced = (dmin < 0.3) & (en > en.max() * 1e-4)
    f0 = np.where(voiced, f0, 0)
    nfft = 1024; df = SA / nfft
    sp = np.zeros((n, nfft // 2 + 1)); ap = np.ones_like(sp)
    fr = np.arange(nfft // 2 + 1) * df
    for i in range(n):
        L = min(nfft, int(3 * SA / f0[i])) if f0[i] > 0 else 320
        c = i * hop; seg = np.zeros(L)
        a, b = max(0, c - L // 2), min(len(x), c - L // 2 + L)
        seg[a - (c - L // 2): b - (c - L // 2)] = x[a:b]
        w = np.hanning(L)
        P = np.abs(np.fft.rfft(seg * w, nfft)) ** 2 / np.sum(w ** 2)
        hw = max(1, int((f0[i] if f0[i] > 0 else 60) / df))
        sp[i] = np.convolve(P, np.ones(hw) / hw, "same")
        if f0[i] > 0:
            ap[i] = np.clip(dmin[i] * 1.5 + 0.9 * np.clip((fr - 2500) / 4500, 0, 1), 0.02, 1)
    return f0, sp, ap, df


def quantize_f0(f0, hyst=0.85):
    """음높이를 반음 단위로 (히스테리시스로 떨림 방지)"""
    q = np.zeros_like(f0); cur = None
    for i, v in enumerate(f0):
        if v <= 0:
            cur = None
            continue
        m = 69 + 12 * np.log2(v / 440)
        if cur is None or abs(m - cur) > hyst:
            cur = round(m)
        q[i] = cur
    return q


def key_target(f0, sp, ap, df, keys, quant=True, fold=True):
    """5ms 스텝별 건반 진폭 [keys x steps]"""
    keys = np.asarray(keys); kf = midi_hz(keys); nk = len(keys)
    fmax = kf[-1] * 1.03
    mq = quantize_f0(f0) if quant else np.where(f0 > 0, 69 + 12 * np.log2(np.maximum(f0, 1) / 440), 0)
    T = np.zeros((nk, len(f0)))
    kb = np.minimum((kf / df).astype(int), sp.shape[1] - 1)
    hb = np.arange(int(np.ceil(fmax / df)), sp.shape[1])
    fw = np.linspace(0.5, 1.5, 8) / 8
    for i in range(len(f0)):
        s, a = sp[i], ap[i]
        if mq[i] > 0:
            fq = midi_hz(mq[i])
            h = np.arange(1, int(fmax / fq) + 1)
            b = np.minimum((h * fq / df).astype(int), len(s) - 1)
            P = s[b] * (1 - a[b]) * f0[i]
            m = mq[i] + 12 * np.log2(h) - keys[0]
            m0 = np.floor(m).astype(int); fr = m - m0
            for mm, ff, pp in zip(m0, fr, P):
                if 0 <= mm < nk: T[mm, i] += pp * (1 - ff)
                if 0 <= mm + 1 < nk: T[mm + 1, i] += pp * ff
        T[:, i] += s[kb] * a[kb] * kf * 0.0595 / df
        if fold and len(hb):
            T[-8:, i] += (s[hb] * a[hb]).sum() * fw
    return np.sqrt(T)


def frames(T, fps):
    step = max(1, int(round(1 / (fps * DT))))
    n = T.shape[1] // step
    G = np.sqrt((T[:, :n * step] ** 2).reshape(T.shape[0], n, step).mean(2))
    return G, step * DT


def equalize(G, keys, mode, pre):
    """LTAS 보정(mode='ltas') 또는 고정 고음 강조(dB/oct)"""
    kf = midi_hz(keys)
    if mode != "ltas":
        return G * (np.maximum(1, kf / 500) ** (pre / 6.02))[:, None]
    ref = np.interp(keys, np.arange(21, 109), LTAS_REF_88)
    fr = G.max(0); act = fr > fr.max() * 10 ** (-35 / 20)
    l = np.sqrt((G[:, act] ** 2).mean(1)); ldb = 20 * np.log10(l / l.max() + 1e-9)
    ldb = np.convolve(np.pad(ldb, 2, mode="edge"), np.ones(5) / 5, "valid")
    g = np.clip(ref - ldb, -15, 40)
    return G * (10 ** (g / 20))[:, None]


# --------------------------------------------------------------------------- 피아노 모델
def partials(m, bright=0.8):
    f0 = midi_hz(m); B = 0.00008 * 2 ** ((m - 21) / 24)
    n = np.arange(1, 19); fn = n * f0 * np.sqrt(1 + B * n * n)
    amp = 1 / n ** (1.6 - 0.5 * bright) * np.where(n == 2, 1.15, 1.0)
    ok = fn < SR * 0.45
    return fn[ok], amp[ok], n[ok]


def templates(keys):
    """각 건반 음이 건반 대역들에 남기는 배음 분포 [keys x keys] (열 = 한 음)"""
    keys = np.asarray(keys); nk = len(keys)
    D = np.zeros((nk, nk))
    for j, m in enumerate(keys):
        fn, amp, _ = partials(m)
        for x, a in zip(69 + 12 * np.log2(fn / 440) - keys[0], amp):
            i0 = int(np.floor(x)); fr = x - i0
            if 0 <= i0 < nk: D[i0, j] += a * a * (1 - fr)
            if 0 <= i0 + 1 < nk: D[i0 + 1, j] += a * a * fr
    D = np.sqrt(D)
    return D / np.linalg.norm(D, axis=0)


def activations(G, keys, gate_db):
    D = templates(keys)
    gm = G.max() + 1e-12
    A = np.zeros_like(G)
    for t in range(G.shape[1]):
        if 20 * np.log10(G[:, t].max() / gm + 1e-12) >= gate_db:
            A[:, t] = nnls(D, G[:, t], maxiter=500)[0]
    return A


def decay_rate(m):
    return 0.6 + 2.5 * ((m - 21) / 87) ** 1.5


def note_dp(A, keys, hop, lam=0.02, gamma=0.5, floor_db=-40):
    """건반마다 음표(시작, 세기, 길이)를 DP로 최적화 → [(midi, velocity, 시작초, 길이초)]"""
    T = A.shape[1]; amax = A.max() + 1e-12; fl = 10 ** (floor_db / 20)
    lmin, lmax = max(1, round(0.03 / hop)), round(1.2 / hop)
    notes = []
    for k, m in enumerate(keys):
        a = A[k] / amax
        y = np.where(a > fl, a ** gamma, 0.0)
        if not y.any():
            continue
        e = np.exp(-decay_rate(m) * gamma * hop * np.arange(lmax))
        best = np.full(T + 1, np.inf); best[0] = 0
        frm = np.full(T + 1, -1); vol = np.zeros(T + 1)
        for t in range(T):
            bt = best[t]
            if bt + y[t] ** 2 < best[t + 1]:
                best[t + 1] = bt + y[t] ** 2; frm[t + 1] = -1
            if y[t] == 0:
                continue
            L = min(lmax, T - t); yy = y[t:t + L]; ee = e[:L]
            sye = np.cumsum(yy * ee); see = np.cumsum(ee * ee); syy = np.cumsum(yy * yy)
            V = np.maximum(0, sye / see); c = bt + syy - V * sye + lam
            tgt = t + np.arange(1, L + 1)
            ok = (np.arange(1, L + 1) >= lmin) & (c < best[tgt])
            best[tgt[ok]] = c[ok]; frm[tgt[ok]] = t; vol[tgt[ok]] = V[ok]
        t = T
        while t > 0:
            s0 = frm[t]
            if s0 < 0:
                t -= 1
                continue
            amp = vol[t] ** (1 / gamma)
            notes.append((int(m), int(np.clip(round(127 * np.sqrt(amp)), 1, 127)), s0 * hop, (t - s0) * hop))
            t = s0
    return sorted(notes, key=lambda n: n[2])


def pick_notes(G, keys, max_notes, gate_db, floor_db):
    """고정 간격: 프레임마다 [(midi, velocity)]"""
    D = templates(keys)
    gm = G.max() + 1e-12
    A = np.zeros_like(G)
    for t in range(G.shape[1]):
        if 20 * np.log10(G[:, t].max() / gm + 1e-12) >= gate_db:
            A[:, t] = nnls(D, G[:, t], maxiter=500)[0]
    am = A.max() + 1e-12
    out = []
    for t in range(A.shape[1]):
        notes = []
        for i in np.argsort(A[:, t])[::-1][:max_notes]:
            a = A[i, t]
            if a <= 0 or 20 * np.log10(a / am) < floor_db:
                continue
            notes.append((int(keys[i]), int(np.clip(round(127 * np.sqrt(a / am)), 1, 127))))
        out.append(notes)
    return out


def piano_tone(m, length, bright=1.0):
    """간단한 물리 흉내 피아노음: 비조화 배음 + 배음별 감쇠 + 2현 디튠 + 해머 노이즈"""
    t = np.arange(length) / SR
    base = 0.6 + 2.5 * ((m - 21) / 87) ** 1.5
    y = np.zeros(length)
    for f, a, n in zip(*partials(m, bright)):
        env = np.exp(-base * (1 + 0.45 * (n - 1)) * t)
        for det in (-0.7, 0.7):
            y += a * 0.5 * env * np.sin(2 * np.pi * f * 2 ** (det / 1200) * t + n)
    att = int(0.003 * SR); y[:att] *= np.linspace(0, 1, att)
    rng = np.random.default_rng(m); nz = int(0.012 * SR)
    y[:nz] += rng.standard_normal(nz)[:length] * 0.04 * bright * np.exp(-np.linspace(0, 6, nz))
    return y / (np.abs(y).max() + 1e-9)


def grid_to_notes(frames_, hop, ratio=0.95):
    return [(m, v, t * hop, hop * ratio) for t, ns in enumerate(frames_) for m, v in ns]


def render_wav(notes, release=0.06):
    """notes: [(midi, velocity, 시작초, 길이초)] — 누르는 동안 자연 감쇠, 떼면 댐퍼"""
    rel = int(release * SR)
    need = {}
    for m, v, t0, d in notes:
        need[m] = max(need.get(m, 0), max(1, int(d * SR)) + rel)
    cache = {}
    end = max([t0 + d for m, v, t0, d in notes] + [0])
    out = np.zeros(int((end + 0.3) * SR) + rel)
    damp = np.exp(-np.linspace(0, 7, rel))
    for m, v, t0, d in notes:
        for b in (0.4, 1.2):
            if (m, b) not in cache:
                cache[(m, b)] = piano_tone(m, need[m], b)
        s = int(round(t0 * SR)); hold = max(1, int(d * SR)); vb = v / 127
        y = (cache[(m, 0.4)][:hold + rel] * (1 - vb) + cache[(m, 1.2)][:hold + rel] * vb) * vb * vb
        y[hold:] *= damp[:len(y) - hold]
        out[s:s + len(y)] += y
    out = np.tanh(out / (np.abs(out).max() + 1e-9) * 1.5) / np.tanh(1.5)
    return out * 0.9


def write_midi(path, notes):
    import mido
    tpb, tempo = 480, 500000
    s2t = lambda s: int(round(mido.second2tick(s, tpb, tempo)))
    ev = []
    for m, v, t0, d in notes:
        ev.append((s2t(t0), 1, m, v)); ev.append((s2t(t0 + d), 0, m, 0))
    ev.sort(key=lambda e: (e[0], e[1]))
    mf = mido.MidiFile(ticks_per_beat=tpb); tr = mido.MidiTrack(); mf.tracks.append(tr)
    tr.append(mido.MetaMessage("set_tempo", tempo=tempo))
    tr.append(mido.Message("program_change", program=0))
    now = 0
    for tick, on, m, v in ev:
        tr.append(mido.Message("note_on" if on else "note_off", note=m, velocity=v, time=tick - now)); now = tick
    mf.save(path)


def render_fluidsynth(mid_path, sf2, wav_path):
    exe = shutil.which("fluidsynth")
    if not exe:
        print("  ! fluidsynth가 없어 사운드폰트 렌더링을 건너뜁니다.")
        return False
    subprocess.run([exe, "-ni", "-g", "1.0", "-r", str(SR), "-F", wav_path, sf2, mid_path], check=True, capture_output=True)
    return True


def convert(x, fps=25, notes=20, low=21, high=108, eq="ltas", pre=9.0, gate=-35, floor=-40, quant=True, fold=True,
            mode="dp", lam=0.02):
    """음성(16kHz) → [(midi, velocity, 시작초, 길이초)]"""
    an = world_analysis(x) or simple_analysis(x)
    keys = np.arange(max(21, low), min(108, high) + 1)
    T = key_target(*an, keys, quant=quant, fold=fold)
    if mode == "dp":
        G, hop = frames(T, 100)
        G = equalize(G, keys, eq, pre)
        return note_dp(activations(G, keys, gate), keys, hop, lam=lam, floor_db=floor)
    G, hop = frames(T, fps)
    G = equalize(G, keys, eq, pre)
    return grid_to_notes(pick_notes(G, keys, notes, gate, floor), hop)


LTAS_REF_88 = np.array([
    -51.9, -51.8, -51.6, -51.3, -51.0, -50.8, -50.5, -50.3, -50.0, -49.7, -49.1, -48.9, -48.3, -48.0, -47.7,
    -47.8, -47.5, -47.3, -47.0, -46.7, -46.4, -46.1, -46.0, -45.7, -45.3, -44.7, -44.0, -42.7, -40.7, -37.5,
    -33.8, -30.9, -28.0, -25.6, -24.0, -23.4, -20.3, -18.3, -16.7, -15.8, -14.5, -15.3, -16.3, -18.2, -19.9,
    -21.8, -22.5, -23.5, -21.2, -19.0, -17.1, -16.1, -13.7, -14.2, -15.4, -15.2, -14.8, -15.1, -14.8, -13.9,
    -14.6, -15.7, -16.7, -18.0, -18.6, -19.2, -19.9, -19.7, -18.8, -18.2, -17.1, -14.9, -13.0, -11.4, -9.2,
    -7.7, -7.0, -6.8, -6.4, -6.4, -5.7, -4.9, -4.1, -3.6, -3.0, -2.2, -1.6, -0.8])


# --------------------------------------------------------------------------- main
def main():
    p = argparse.ArgumentParser(description="텍스트/음성을 '말하는 피아노'로 변환합니다.")
    p.add_argument("text", nargs="?", help="말할 문장")
    p.add_argument("-o", "--out", default="speaking_piano", help="출력 파일 이름 접두사")
    p.add_argument("--audio", help="TTS 대신 사용할 음성 파일 (직접 녹음하면 가장 잘 들림)")
    p.add_argument("--lang", default="ko", help="TTS 언어 (ko, en, ja ...)")
    p.add_argument("--tts", default="auto", choices=["auto", "gtts", "espeak"])
    p.add_argument("--rate", type=int, default=130, help="espeak 말 속도 (단어/분)")
    p.add_argument("--mode", default="dp", choices=["dp", "grid"], help="dp: 세기·누르는 시간 최적화 / grid: 고정 간격 재타건")
    p.add_argument("--lam", type=float, default=0.02, help="dp 음표당 벌점 (클수록 음표가 적고 길어짐)")
    p.add_argument("--fps", type=float, default=25, help="grid 모드: 초당 타건 프레임")
    p.add_argument("--notes", type=int, default=20, help="프레임당 최대 동시 타건 수")
    p.add_argument("--floor", type=float, default=-40, help="이보다 작은 음(dB)은 치지 않음")
    p.add_argument("--gate", type=float, default=-35, help="프레임 최대가 이보다 작으면 무음 처리(dB)")
    p.add_argument("--eq", default="ltas", choices=["ltas", "pre"], help="LTAS 자동 보정 또는 고정 고음 강조")
    p.add_argument("--pre", type=float, default=9.0, help="--eq pre 일 때 고음 강조 (dB/옥타브)")
    p.add_argument("--no-quant", action="store_true", help="음높이 반음 양자화 끄기")
    p.add_argument("--no-fold", action="store_true", help="4.2kHz 위 마찰음 접기 끄기")
    p.add_argument("--low", type=int, default=21, help="가장 낮은 건반 MIDI 번호 (21=A0)")
    p.add_argument("--high", type=int, default=108, help="가장 높은 건반 MIDI 번호 (108=C8)")
    p.add_argument("--soundfont", help="피아노 .sf2 경로 (fluidsynth로 실제 피아노 음색 렌더링)")
    a = p.parse_args()
    if not a.text and not a.audio:
        p.error("문장 또는 --audio 를 지정하세요.")

    tmp = tempfile.mkdtemp()
    if a.audio:
        src = a.audio
    else:
        print(f"[1/4] TTS 생성: {a.text!r}")
        src = tts_to_file(a.text, a.lang, a.tts, a.rate, os.path.join(tmp, "tts"))
    x = load_audio(src)
    write_wav(a.out + "_voice.wav", x, SA)

    print(f"[2/4] 음성 분석 ({'WORLD' if world_analysis is not None and _has_pyworld() else '간이 YIN'}): {len(x)/SA:.2f}초")
    print(f"[3/4] 건반 역산: {a.mode} 모드")
    notes = convert(x, a.fps, a.notes, a.low, a.high, a.eq, a.pre, a.gate, a.floor, not a.no_quant, not a.no_fold,
                    a.mode, a.lam)
    print(f"      타건 {len(notes)}회 ({len(notes) / (len(x) / SA):.0f}회/초)")

    print("[4/4] 저장")
    write_midi(a.out + ".mid", notes)
    wav = a.out + "_piano.wav"
    if not (a.soundfont and render_fluidsynth(a.out + ".mid", a.soundfont, wav)):
        write_wav(wav, render_wav(notes))
    print(f"  원본 음성 : {a.out}_voice.wav\n  피아노 WAV: {wav}\n  MIDI      : {a.out}.mid")
    shutil.rmtree(tmp, ignore_errors=True)


def _has_pyworld():
    try:
        import pyworld  # noqa: F401
        return True
    except ImportError:
        return False


if __name__ == "__main__":
    main()
