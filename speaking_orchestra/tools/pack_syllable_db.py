#!/usr/bin/env python3
"""음절 낭독(wav, 24kHz) → WORLD 분석 → 10ms 프레임 DB(korean_syllables2.b64.txt).
'KPD3' | u16 건반수 92(A1~E9) | u16 소음대역 23 | f32 vmin | u16 음절수 | u16 0 | n×(u32 위치, u16 프레임수) | u8 데이터(0.5dB)
번호: 0~3359 = (첫소리 20 × 중성 21 × 받침소리 8), 3360~3758 = 낱말 안 첫소리("아"+음절에서 잘라낸 첫소리 19 × 중성 21)
  python3 pack_syllable_db.py <낭독 폴더> <출력 파일>"""
import sys, struct, gzip, base64, numpy as np, os
from multiprocessing import Pool
SRC, OUT = sys.argv[1:3]
SR = 24000; KEYS = np.arange(33, 125); KF = 440 * 2 ** ((KEYS - 69) / 12); NK = 92; NB = 23
CODAS = [0, 1, 4, 7, 8, 16, 17, 21]
def analyze(x):
    import pyworld as pw, scipy.signal as ss
    f0, t = pw.harvest(x, SR, frame_period=5, f0_floor=90, f0_ceil=480)
    _, _, Z = ss.stft(x, SR, nperseg=768, noverlap=768 - 120, boundary='even', padded=True)
    Pz = np.abs(Z) ** 2; fz = np.fft.rfftfreq(768, 1 / SR); n = min(Pz.shape[1], len(f0))
    ez = Pz[:, :n].sum(0); lo = Pz[fz < 1000, :n].sum(0) / (ez + 1e-20)
    c = np.zeros(len(f0), bool); c[:n] = (f0[:n] == 0) & (ez > ez.max() * .1) & (lo > .85)     # 놓친 유성음 복구 (숨소리를 모음으로 바꾸지 않게 엄격히)
    if c.any() and (f0 > 0).any(): v = np.where(f0 > 0)[0]; f0[c] = np.interp(np.where(c)[0], v, f0[v])
    sp = pw.cheaptrick(x, f0, t, SR); ap = pw.d4c(x, f0, t, SR); df = SR / 2 / (sp.shape[1] - 1)
    kb = KF / df; i = np.floor(kb).astype(int); w = kb - i
    S = sp[:, i] * (1 - w) + sp[:, i + 1] * w; A = ap[:, i] * (1 - w) + ap[:, i + 1] * w; voiced = f0[:, None] > 0
    P = np.where(voiced, S * (1 - A), 0.); N = S * np.where(voiced, A, 1.)
    n = len(f0) // 2 * 2; pair = lambda a: (a[:n:2] + a[1:n:2]) / 2
    return pair(P), pair(N).reshape(n // 2, NB, 4).mean(2)
energy = lambda P, N: (P * KF * .0595).sum(1) + (N * KF[2::4] * .238).sum(1)
def cut(P, N):
    """앞에 붙인 '아'·'알'을 떼어 낸다: 두 모음 사이에서 1~4kHz 세기가 가장 낮은 골을 찾고, 그 골로 내려가기 시작하는 곳부터"""
    e = 10 * np.log10(energy(P, N) + 1e-12); act = np.where(e > e.max() - 20)[0]; t0, t1 = act[0], act[-1]; L = t1 - t0
    hf = 10 * np.log10((P * KF)[:, 32:58].sum(1) + 4 * (N * KF[2::4])[:, 8:15].sum(1) + 1e-12)
    hf = np.convolve(np.pad(hf, 1, 'edge'), [.25, .5, .25], 'valid')
    p1 = t0 + int(np.argmax(hf[t0:t0 + max(5, int(L * .3))])); top = hf.max()
    cand = [i for i in range(p1 + 2, t0 + int(L * .72)) if (hf[i + 1:t1 + 1] > max(top - 14, hf[i] + 2)).sum() >= 8]
    m = min(cand, key=lambda i: hf[i]) if cand else t0 + int(L * .35)
    half = (hf[p1] + hf[m]) / 2; s = m
    while s > p1 + 1 and hf[s - 1] < half: s -= 1
    return s
def job(a):
    kind, c, j, k = a; f = f'{SRC}/{kind}_{c}_{j}_{k}.npy'
    x = np.load(f).astype(np.float64) / 32768; P, N = analyze(x)
    if kind != 'iso': s = cut(P, N); P, N = P[s:], N[s:]
    e = energy(P, N); ref = np.mean(np.sort(e)[-max(1, len(e) // 10):]); P, N = P / ref, N / ref; e = e / ref
    ok = np.where(e > 1e-4)[0]; P, N = P[ok[0]:ok[-1] + 1], N[ok[0]:ok[-1] + 1]
    return P, N
if __name__ == '__main__':
    J = [('iso' if c < 19 else 'lat', c, j, k) for c in range(20) for j in range(21) for k in CODAS] + [('iso' if c == 11 else 'med', c, j, 0) for c in range(19) for j in range(21)]
    with Pool(4) as p: R = p.map(job, J, chunksize=16)
    v = np.concatenate([10 * np.log10(a[a > 0]) for r in R for a in r]); vmin = float(np.percentile(v, 99.99) - 127)
    enc = lambda a: np.where(a > 0, np.clip(np.round(10 * np.log10(np.maximum(a, 1e-300)) - vmin) * 2, 0, 254), 0).astype(np.uint8)
    idx = data = b''; off = 0; D = []
    for P, N in R: fr = np.concatenate([enc(P), enc(N)], 1); idx += struct.pack('<IH', off, len(fr)); D.append(fr.tobytes()); off += fr.size
    blob = b'KPD3' + struct.pack('<HHfHH', NK, NB, vmin, len(R), 0) + idx + b''.join(D)
    open(OUT, 'w').write(base64.b64encode(gzip.compress(blob, 9)).decode())
    L = [len(r[0]) for r in R]; print(len(R), '평균 프레임', np.mean(L), max(L), 'MB', os.path.getsize(OUT) / 1e6)
