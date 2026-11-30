#!/usr/bin/env python3
"""
좋은 TTS로 '말하는 피아노' 음절 DB(korean_syllables.b64.txt)를 다시 만든다.

  python build_db_tts.py --tts edge                 # Microsoft 신경망 음성 (추천, 인터넷 필요)
  python build_db_tts.py --tts gtts                 # Google 번역 음성 (인터넷 필요)
  python build_db_tts.py --tts cmd --cmd 'say -v Yuna -o {out} {text}'     # macOS 내장 '유나'
  python build_db_tts.py --tts folder --folder 내녹음폴더                    # 이미 만든 음성 파일(가.wav, 각.wav …)

만드는 것: 초성19 × 중성21 × 받침소리8 = 3,192음절 + 받침 ㄹ 뒤 설측음 ㄹ[l] 첫소리 168음절
  - 설측음 음절은 TTS에 "알라", "알리"…처럼 읽혀 두 번째 음절을 잘라 쓴다(DTW 정렬로 경계 찾기).
  - 각 음절을 WORLD(pyworld)로 10ms마다 분해: 배음 세기 76건반 + 소음 19대역 + 4.3kHz 이상 소음
  - 중간 결과(음성 파일)는 --work 폴더에 저장돼 중단해도 이어서 실행된다.
필요: python 3.9+, ffmpeg, pip install numpy scipy pyworld (+ edge-tts 또는 gTTS)
"""
import argparse, asyncio, base64, gzip, os, shlex, struct, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np

SA = 16000
KEYS = np.arange(33, 109); KF = 440 * 2 ** ((KEYS - 69) / 12)
CODAS = [0, 1, 4, 7, 8, 16, 17, 21]          # 받침 소리: 없음 ㄱ ㄴ ㄷ ㄹ ㅁ ㅂ ㅇ
RIEUL = 5                                     # 초성 ㄹ


def syl(cho, jung, jong): return chr(0xAC00 + (cho * 21 + jung) * 28 + jong)


# ------------------------------------------------------------------ TTS 백엔드
def tts_edge(text, out, voice):
    import edge_tts
    async def run():
        await edge_tts.Communicate(text, voice, rate="-10%").save(out)
    asyncio.run(run())


def tts_gtts(text, out, _):
    from gtts import gTTS
    gTTS(text, lang="ko").save(out)


def tts_cmd(text, out, template):
    subprocess.run(template.format(out=shlex.quote(out), text=shlex.quote(text)), shell=True, check=True)


def make_audio(args, text, name):
    """text를 읽은 음성 파일 경로 (캐시)"""
    ext = {"edge": ".mp3", "gtts": ".mp3", "cmd": args.ext, "folder": None}[args.tts]
    if args.tts == "folder":
        for e in (".wav", ".mp3", ".m4a", ".flac", ".ogg"):
            p = os.path.join(args.folder, name + e)
            if os.path.exists(p): return p
        raise FileNotFoundError(f"{name}.wav 가 {args.folder}에 없음")
    out = os.path.join(args.work, name + ext)
    if os.path.exists(out) and os.path.getsize(out) > 0: return out
    fn = {"edge": tts_edge, "gtts": tts_gtts, "cmd": tts_cmd}[args.tts]
    opt = {"edge": args.voice, "gtts": None, "cmd": args.cmd}[args.tts]
    for k in range(5):                          # 네트워크 오류 재시도
        try:
            fn(text, out + ".part" + ext, opt); os.replace(out + ".part" + ext, out); return out
        except Exception as e:
            if k == 4: raise
            time.sleep(2 * (k + 1))


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SA), "-f", "f32le", "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def trim(x, db=-40):
    e = np.convolve(x ** 2, np.ones(160) / 160, "same"); idx = np.where(e > e.max() * 10 ** (db / 10))[0]
    return x[max(0, idx[0] - 80): min(len(x), idx[-1] + 80)] if len(idx) else x


# ------------------------------------------------------------------ 설측음 경계 찾기 (DTW)
def feats(x):
    from scipy.signal import stft
    _, _, Z = stft(x, SA, nperseg=400, noverlap=240)
    S = np.log(np.abs(Z) ** 2 + 1e-9)[:200]
    S = S.reshape(40, 5, -1).mean(1).T
    return S - S.mean(1, keepdims=True)


def dtw_boundary(whole, first, second):
    """whole('알라')에서 first('알')가 끝나고 second('라')가 시작하는 샘플 위치"""
    C, R = feats(whole), np.vstack([feats(first), feats(second)])
    nb = len(feats(first))
    D = ((C[:, None, :] - R[None, :, :]) ** 2).sum(2)
    n, m = D.shape; acc = np.full((n + 1, m + 1), np.inf); acc[0, 0] = 0
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            acc[i, j] = D[i - 1, j - 1] + min(acc[i - 1, j], acc[i, j - 1], acc[i - 1, j - 1])
    i, j = n, m
    while i > 1 or j > 1:                       # 경로 역추적: second 첫 프레임에 대응하는 whole 프레임
        if j - 1 < nb: break
        step = np.argmin([acc[i - 1, j - 1], acc[i - 1, j], acc[i, j - 1]])
        i, j = (i - 1, j - 1) if step == 0 else (i - 1, j) if step == 1 else (i, j - 1)
    return max(0, (i - 1) * 160 - 160)          # 경계보다 10ms 앞(설측음 시작 포함)


# ------------------------------------------------------------------ WORLD 분해
def analyze(x):
    import pyworld as pw
    f0, t = pw.harvest(x, SA, frame_period=5, f0_floor=70, f0_ceil=500)
    # harvest가 모음을 무성으로 놓친 프레임 복구 (크고, 1kHz 미만 에너지가 60% 이상)
    from scipy.signal import stft
    _, _, Z = stft(x, SA, nperseg=512, noverlap=512 - 80, boundary="even", padded=True)
    Pz = np.abs(Z) ** 2; fz = np.fft.rfftfreq(512, 1 / SA); n = min(Pz.shape[1], len(f0))
    ez = Pz[:, :n].sum(0); lo = Pz[fz < 1000, :n].sum(0) / (ez + 1e-20)
    cand = np.zeros(len(f0), bool); cand[:n] = (f0[:n] == 0) & (ez > ez.max() * 0.01) & (lo > 0.6)
    if cand.any():
        vi = np.where(f0 > 0)[0]
        f0[cand] = np.interp(np.where(cand)[0], vi, f0[vi]) if len(vi) else 200.0
    sp = pw.cheaptrick(x, f0, t, SA); ap = pw.d4c(x, f0, t, SA)
    df = SA / ((sp.shape[1] - 1) * 2)
    kb = KF / df; i0 = np.floor(kb).astype(int); fr = kb - i0
    spk = sp[:, i0] * (1 - fr) + sp[:, i0 + 1] * fr; apk = ap[:, i0] * (1 - fr) + ap[:, i0 + 1] * fr
    v = f0[:, None] > 0
    P = np.where(v, spk * (1 - apk), 0.0); N = spk * np.where(v, apk, 1.0)
    hb = np.arange(int(np.ceil(KF[-1] * 1.03 / df)), sp.shape[1])
    fold = (sp[:, hb] * np.where(v, ap[:, hb], 1.0)).sum(1) * df
    n = len(f0) // 2 * 2
    pair = lambda a: (a[:n:2] + a[1:n:2]) / 2
    return pair(P), pair(N).reshape(-1, 19, 4).mean(2), pair(fold)


def job(args, key):
    cho, jung, jong = key
    if cho < 19:
        x = trim(load(make_audio(args, syl(cho, jung, jong), syl(cho, jung, jong))))
    else:                                       # 설측음 ㄹ[l]: "알" + ㄹ음절
        second = syl(RIEUL, jung, jong)
        w = trim(load(make_audio(args, "알" + second, "알" + second)))
        a = trim(load(make_audio(args, "알", "알")))
        b = trim(load(make_audio(args, second, second)))
        cut = int(np.clip(dtw_boundary(w, a, b), 0.3 * len(w), 0.7 * len(w)))   # 경계는 전체의 30~70% 안
        x = trim(w[cut:])
    return analyze(x)


def pack(recs, out):
    vals = []
    norm = []
    for P, Nb, f in recs:
        tot = P.sum(1) * 200 + Nb.sum(1) * 400 + f
        ref = np.mean(np.sort(tot)[-max(1, len(tot) // 10):])
        norm.append((P / ref, Nb / ref, f / ref))
    for P, Nb, f in norm:
        for a in (P, Nb, f):
            vals.append(10 * np.log10(a[a > 0]))
    vmax = np.percentile(np.concatenate(vals), 99.99); vmin = vmax - 127
    enc = lambda a: np.where(a > 0, np.clip(np.round((10 * np.log10(np.maximum(a, 1e-300)) - vmin) * 2), 1, 255), 0).astype(np.uint8)
    head = b"KPD2" + struct.pack("<HHfHH", 76, 19, vmin, 20, 0)
    index, data, off = b"", [], 0
    for P, Nb, f in norm:
        fr = np.concatenate([enc(P), enc(Nb), enc(f[:, None])], 1)
        index += struct.pack("<IH", off, len(fr)); data.append(fr.tobytes()); off += fr.size
    blob = head + index + b"".join(data)
    with open(out, "w") as fh:
        fh.write(base64.b64encode(gzip.compress(blob, 9)).decode())
    return len(blob)


def main():
    ap = argparse.ArgumentParser(description="좋은 TTS로 말하는 피아노 음절 DB 만들기")
    ap.add_argument("--tts", required=True, choices=["edge", "gtts", "cmd", "folder"])
    ap.add_argument("--voice", default="ko-KR-SunHiNeural", help="edge 음성 (ko-KR-SunHiNeural 여성, ko-KR-InJoonNeural 남성)")
    ap.add_argument("--cmd", help="cmd 백엔드 명령 틀: {text} 읽어 {out} 저장")
    ap.add_argument("--ext", default=".wav", help="cmd 백엔드 출력 확장자 (macOS say는 .aiff)")
    ap.add_argument("--folder", help="folder 백엔드: 음절 이름의 음성 파일 폴더")
    ap.add_argument("--work", default="tts_cache", help="중간 음성 저장 폴더")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "korean_syllables.b64.txt"))
    ap.add_argument("--jobs", type=int, default=4, help="동시 작업 수 (온라인 TTS는 4 이하 권장)")
    ap.add_argument("--limit", type=int, help="시험용: 앞의 N개만")
    args = ap.parse_args()
    os.makedirs(args.work, exist_ok=True)

    keys = [(c, j, k) for c in range(20) for j in range(21) for k in CODAS]
    todo = keys[:args.limit] if args.limit else keys
    recs, t0 = {}, time.time()
    with ThreadPoolExecutor(args.jobs) as ex:
        futs = {ex.submit(job, args, k): k for k in todo}
        for n, f in enumerate(futs, 1):
            recs[futs[f]] = f.result()
            if n % 100 == 0 or n == len(todo):
                el = time.time() - t0
                print(f"{n}/{len(todo)}  {el:.0f}초 경과, 남은 예상 {el / n * (len(todo) - n):.0f}초", flush=True)
    if args.limit:
        print("시험 실행 완료 (--limit 없이 실행하면 DB 파일을 만듭니다)"); return
    size = pack([recs[k] for k in keys], args.out)
    print(f"완료: {args.out}  ({len(keys)}음절, 원본 {size / 1e6:.1f}MB)")


if __name__ == "__main__":
    main()
