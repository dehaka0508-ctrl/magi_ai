# 사람이 읽은 녹음을 장면마다 문장 단위로 잘라 10ms 프레임(배음 세기 P, 숨소리 세기 N, 음높이 f0)으로 바꾼다.
# python3 voice.py <녹음 파일> <출력 폴더> "시작-끝,시작-끝,…"(초, 장면 순서대로. 문장 앞뒤 쉼은 빼고 적는다)
import os, sys, json, subprocess, numpy as np, pyworld as pw, scipy.signal as ss
src, out, cuts = sys.argv[1:4]; SR = 44100; SLOW = float(os.environ.get('SLOW', 1))      # SLOW=1.3이면 높이는 그대로 두고 1.3배 천천히
x = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, '<f4').astype(np.float64)
x = ss.sosfiltfilt(ss.butter(4, 60, 'hp', fs=SR, output='sos'), x)
KEYS = np.arange(33, 125); KF = 440 * 2 ** ((KEYS - 69) / 12); NB = len(KF) // 4
def analyze(y):
    f0, t = pw.harvest(y, SR, frame_period=5, f0_floor=65, f0_ceil=400); f0 = pw.stonemask(y, f0, t, SR)
    sp = pw.cheaptrick(y, f0, t, SR); ap = pw.d4c(y, f0, t, SR); df = SR / ((sp.shape[1] - 1) * 2); kb = KF / df; i = kb.astype(int); w = kb - i
    S = sp[:, i] * (1 - w) + sp[:, i + 1] * w; A = ap[:, i] * (1 - w) + ap[:, i + 1] * w; v = f0 > 0
    P = np.where(v[:, None], S * (1 - A), 0); N = (S * np.where(v[:, None], A, 1)).reshape(len(f0), NB, 4).mean(2); n = len(f0) // 2 * 2; pair = lambda a: (a[:n:2] + a[1:n:2]) / 2
    if v.any(): f0 = np.exp(ss.medfilt(np.interp(np.arange(len(f0)), np.where(v)[0], np.log(f0[v])), 9))
    return pair(P), pair(N), pair(f0), v[:n:2] | v[1:n:2]
for k, c in enumerate(cuts.split(',')):
    a, b = map(float, c.split('-')); y = x[max(0, round((a - 0.05) * SR)):round((b + 0.08) * SR)].copy(); m = round(0.02 * SR); r = np.linspace(0, 1, m); y[:m] *= r; y[-m:] *= r[::-1]
    P, N, f0, v = analyze(y); n = len(f0); t = np.linspace(0, n - 1, round(n * SLOW)); lerp = lambda M: np.array([np.interp(t, np.arange(n), c) for c in M.T]).T
    if SLOW != 1: P, N, f0, v = lerp(P), lerp(N), np.interp(t, np.arange(n), f0), v[np.round(t).astype(int)]
    sig = lambda M: [[float('%.4g' % q) for q in row] for row in M]
    json.dump({'P': sig(P), 'N': sig(N), 'f0': [round(float(q), 2) for q in f0], 'v': [int(q) for q in v]}, open(f'{out}/v{k}.json', 'w')); subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f64le', '-ar', str(SR), '-ac', '1', '-i', '-', f'{out}/v{k}.wav'], input=y.tobytes(), check=True)
    print(f'{k + 1}번 장면 {len(y) / SR:.2f}초, 목소리 높이 {np.median(f0[v]):.0f}Hz')
