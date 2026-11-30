#!/usr/bin/env python3
"""
Speaking Piano — 텍스트(또는 음성 파일)를 피아노 연주로 바꿔 '말하는 피아노'를 만든다.

원리
  1. 텍스트 → TTS 음성 (gTTS 온라인 / espeak-ng 오프라인) 또는 직접 녹음한 음성 파일
  2. 음성을 짧은 프레임(기본 초당 16회)으로 잘라 스펙트럼 분석
  3. 스펙트럼을 피아노 88건반 주파수 대역으로 묶음 (저음은 긴 창, 고음은 짧은 창)
  4. 각 건반 음이 가진 배음까지 고려해 NNLS(비음수 최소제곱)로
     "어떤 건반을 얼마나 세게 치면 이 스펙트럼이 되는가"를 역산
  5. 프레임마다 가장 중요한 N개의 건반을 해당 세기(velocity)로 동시에 타건
  6. 결과를 MIDI(.mid)와 합성 피아노 WAV(.wav)로 저장
     (사운드폰트가 있으면 fluidsynth로 실제 피아노 음색 렌더링)
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from scipy.optimize import nnls
from scipy.signal import stft

SR = 22050
MIDI_LO, MIDI_HI = 21, 108  # A0 ~ C8 (88건반)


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
        wav = out_path + ".wav"
        subprocess.run([exe, "-v", lang, "-s", str(rate), "-w", wav, text], check=True)
        return wav
    errors.append("espeak-ng 없음")
    sys.exit("TTS를 사용할 수 없습니다: " + "; ".join(errors) +
             "\n  pip install gTTS (인터넷 필요) 또는 espeak-ng 설치, 또는 --audio 로 음성 파일 지정")


def load_audio(path):
    """ffmpeg로 아무 형식이나 mono float32 22.05kHz로 읽는다."""
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg가 필요합니다.")
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        check=True, capture_output=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    # 앞뒤 무음 제거
    env = np.abs(x)
    idx = np.where(env > env.max() * 0.02)[0]
    if len(idx):
        x = x[max(0, idx[0] - SR // 20): idx[-1] + SR // 10]
    return x / (np.abs(x).max() + 1e-9)


def write_wav(path, y, sr=SR):
    from scipy.io import wavfile
    wavfile.write(path, sr, (np.clip(y, -1, 1) * 32767).astype(np.int16))


# --------------------------------------------------------------------------- 분석
def midi_hz(m):
    return 440.0 * 2 ** ((np.asarray(m, dtype=float) - 69) / 12)


def key_filterbank(n_fft, keys):
    """STFT 빈 → 건반 대역(로그 주파수 삼각 필터) 행렬 [len(keys) x bins]"""
    freqs = np.fft.rfftfreq(n_fft, 1 / SR)
    W = np.zeros((len(keys), len(freqs)))
    with np.errstate(divide="ignore"):
        lf = np.log2(np.maximum(freqs, 1e-3))
    for i, m in enumerate(keys):
        c = np.log2(midi_hz(m))
        w = 1 - np.abs(lf - c) * 12  # 반음 거리 1에서 0
        w = np.clip(w, 0, None)
        if w.sum() == 0:  # 대역이 빈보다 좁으면 가장 가까운 빈
            w[np.argmin(np.abs(freqs - midi_hz(m)))] = 1
        W[i] = w / w.sum()
    return W


def analyze(x, fps, keys, preemph_db_per_oct):
    """프레임별 건반 에너지(진폭) 행렬 [frames x keys]"""
    hop = int(round(SR / fps))
    out = []
    # 저음은 주파수 해상도, 고음은 시간 해상도 위주
    for n_fft in (4096, 1024):
        _, _, Z = stft(x, SR, window="hann", nperseg=n_fft, noverlap=n_fft - hop,
                       boundary="even", padded=True)
        P = np.abs(Z) ** 2
        out.append((key_filterbank(n_fft, keys) @ P).T)  # [frames x keys]
    n = min(len(out[0]), len(out[1]))
    lo, hi = out[0][:n], out[1][:n]
    split = np.clip((np.array(keys) - 55) / 12, 0, 1)  # G3~G4 사이에서 크로스페이드
    E = np.sqrt(lo * (1 - split) + hi * split)
    # 고음역 강조 (말소리 자음/포먼트가 묻히지 않도록)
    oct_ = np.log2(midi_hz(keys) / 500.0)
    E *= 10 ** (np.clip(oct_, 0, None) * preemph_db_per_oct / 20)
    return E, hop


def piano_templates(keys, n_harm=10):
    """각 건반 음이 건반 대역들에 남기는 배음 분포 [keys x keys] (열 = 한 음)"""
    k = np.array(keys)
    D = np.zeros((len(k), len(k)))
    for j, m in enumerate(k):
        for h in range(1, n_harm + 1):
            mh = m + 12 * np.log2(h)
            i = int(round(mh)) - k[0]
            if 0 <= i < len(k):
                D[i, j] += 1.0 / h ** 1.2
    return D / np.linalg.norm(D, axis=0, keepdims=True)


def pick_notes(E, keys, max_notes, gate_db, floor_db, use_nnls):
    """프레임마다 (midi, velocity) 리스트"""
    D = piano_templates(keys) if use_nnls else None
    gmax = E.max() + 1e-12
    frame_level = 20 * np.log10(E.max(axis=1) / gmax + 1e-12)
    frames = []
    for t in range(len(E)):
        if frame_level[t] < gate_db:  # 무음 구간
            frames.append([])
            continue
        e = E[t]
        a = nnls(D, e, maxiter=500)[0] if use_nnls else e.copy()
        order = np.argsort(a)[::-1][:max_notes]
        notes = []
        for i in order:
            if a[i] <= 0:
                break
            db = 20 * np.log10(a[i] / gmax + 1e-12)
            if db < floor_db:
                continue
            # dB -> velocity (floor_db..0 dB → 12..127)
            v = int(np.clip(12 + (db - floor_db) / -floor_db * 115, 1, 127))
            notes.append((keys[i], v))
        frames.append(notes)
    return frames


# --------------------------------------------------------------------------- 출력: MIDI
def write_midi(path, frames, hop, note_len_ratio):
    import mido
    tpb, tempo = 480, 500000  # 120bpm → 1초 = 960틱
    sec2tick = lambda s: int(round(mido.second2tick(s, tpb, tempo)))
    dt = hop / SR
    ev = []
    for t, notes in enumerate(frames):
        for m, v in notes:
            ev.append((sec2tick(t * dt), 1, m, v))
            ev.append((sec2tick((t + note_len_ratio) * dt), 0, m, 0))
    ev.sort(key=lambda e: (e[0], e[1]))  # 같은 시각이면 note_off 먼저
    mf = mido.MidiFile(ticks_per_beat=tpb)
    tr = mido.MidiTrack()
    mf.tracks.append(tr)
    tr.append(mido.MetaMessage("set_tempo", tempo=tempo))
    tr.append(mido.Message("program_change", program=0))  # Acoustic Grand Piano
    now = 0
    for tick, on, m, v in ev:
        tr.append(mido.Message("note_on" if on else "note_off", note=m, velocity=v, time=tick - now))
        now = tick
    mf.save(path)


# --------------------------------------------------------------------------- 출력: 합성 피아노
def piano_tone(m, length, sr=SR, bright=1.0):
    """간단한 물리 흉내 피아노음: 비조화 배음 + 배음별 감쇠 + 3현 디튠 + 해머 노이즈"""
    f0 = midi_hz(m)
    t = np.arange(length) / sr
    B = 0.00008 * 2 ** ((m - 21) / 24)  # 비조화 계수 (고음일수록 큼)
    base_decay = 0.6 + 2.5 * ((m - 21) / 87) ** 1.5  # 고음일수록 빨리 사라짐 (1/s)
    y = np.zeros(length)
    nmax = int(min(24, (sr / 2 * 0.9) / f0))
    for n in range(1, nmax + 1):
        fn = n * f0 * np.sqrt(1 + B * n * n)
        amp = (1.0 / n ** (1.6 - 0.5 * bright)) * (1.15 if n == 2 else 1.0)
        dec = base_decay * (1 + 0.45 * (n - 1))
        env = np.exp(-dec * t)
        for det in (-0.6, 0.0, 0.7):  # 센트 단위 3현
            y += amp / 3 * env * np.sin(2 * np.pi * fn * 2 ** (det / 1200) * t + n)
    att = int(0.003 * sr)
    y[:att] *= np.linspace(0, 1, att)
    rng = np.random.default_rng(m)
    nz = rng.standard_normal(int(0.012 * sr)) * np.exp(-np.linspace(0, 6, int(0.012 * sr)))
    nz = np.convolve(nz, np.ones(3) / 3, "same") * 0.04 * bright
    y[: len(nz)] += nz[: length]
    return y / (np.abs(y).max() + 1e-9)


def render_wav(frames, hop, note_len_ratio, release=0.08):
    dt = hop / SR
    hold = int(note_len_ratio * hop)
    rel = int(release * SR)
    L = hold + rel
    fade = np.ones(L)
    fade[hold:] = np.exp(-np.linspace(0, 7, rel))  # 댐퍼
    cache = {}
    out = np.zeros(int((len(frames) + 2) * hop + L))
    for t, notes in enumerate(frames):
        s = int(round(t * dt * SR))
        for m, v in notes:
            vb = round(v / 127, 1)  # 세기별 음색(밝기)
            key = (m, vb)
            if key not in cache:
                cache[key] = piano_tone(m, L, bright=0.4 + 0.8 * vb) * fade
            out[s:s + L] += cache[key] * (v / 127) ** 2
    out = np.tanh(out / (np.abs(out).max() + 1e-9) * 1.5) / np.tanh(1.5)
    return out * 0.9


def render_fluidsynth(mid_path, sf2, wav_path):
    exe = shutil.which("fluidsynth")
    if not exe:
        print("  ! fluidsynth가 없어 사운드폰트 렌더링을 건너뜁니다.")
        return False
    subprocess.run([exe, "-ni", "-g", "1.0", "-r", str(SR * 2), "-F", wav_path, sf2, mid_path],
                   check=True, capture_output=True)
    return True


# --------------------------------------------------------------------------- main
def main():
    p = argparse.ArgumentParser(description="텍스트를 '말하는 피아노'로 변환합니다.")
    p.add_argument("text", nargs="?", help="말할 문장")
    p.add_argument("-o", "--out", default="speaking_piano", help="출력 파일 이름 접두사")
    p.add_argument("--audio", help="TTS 대신 사용할 음성 파일 (직접 녹음하면 가장 잘 들림)")
    p.add_argument("--lang", default="ko", help="TTS 언어 (ko, en, ja ...)")
    p.add_argument("--tts", default="auto", choices=["auto", "gtts", "espeak"])
    p.add_argument("--rate", type=int, default=130, help="espeak 말 속도 (단어/분)")
    p.add_argument("--fps", type=float, default=16, help="초당 타건 횟수 (높을수록 또렷, 낮을수록 피아노다움)")
    p.add_argument("--notes", type=int, default=14, help="프레임당 최대 동시 타건 수")
    p.add_argument("--floor", type=float, default=-38, help="이보다 작은 음(dB)은 치지 않음")
    p.add_argument("--gate", type=float, default=-30, help="프레임 최대가 이보다 작으면 무음 처리(dB)")
    p.add_argument("--preemph", type=float, default=4.0, help="500Hz 이상 고음 강조 (dB/옥타브)")
    p.add_argument("--low", type=int, default=33, help="가장 낮은 건반 MIDI 번호 (33=A1)")
    p.add_argument("--high", type=int, default=MIDI_HI, help="가장 높은 건반 MIDI 번호 (108=C8)")
    p.add_argument("--no-nnls", action="store_true", help="배음 역산 없이 단순 스펙트럼 피크 사용")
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
    write_wav(a.out + "_voice.wav", x)

    keys = list(range(max(MIDI_LO, a.low), min(MIDI_HI, a.high) + 1))
    print(f"[2/4] 스펙트럼 분석: {len(x)/SR:.2f}초, {a.fps} fps, 건반 {len(keys)}개")
    E, hop = analyze(x, a.fps, keys, a.preemph)

    print("[3/4] 건반 선택" + (" (배음 역산 NNLS)" if not a.no_nnls else ""))
    frames = pick_notes(E, keys, a.notes, a.gate, a.floor, not a.no_nnls)
    total = sum(len(f) for f in frames)
    print(f"      타건 {total}회 / 프레임 {len(frames)}개")

    print("[4/4] 저장")
    ratio = 0.95
    write_midi(a.out + ".mid", frames, hop, ratio)
    wav = a.out + "_piano.wav"
    if not (a.soundfont and render_fluidsynth(a.out + ".mid", a.soundfont, wav)):
        write_wav(wav, render_wav(frames, hop, ratio))
    print(f"  원본 음성 : {a.out}_voice.wav\n  피아노 WAV: {wav}\n  MIDI      : {a.out}.mid")
    shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
