#!/usr/bin/env python3
"""오케스트라 악기 음원 가공.
tiny-orchestra(VSCO-2 CE, CC0)의 실제 녹음 + 말하는 피아노의 피아노 음원(tonejs-instruments, CC BY 3.0) →
악기마다 음 여러 개를 이어 붙인 mp3 하나(inst/<이름>.mp3)와 조율·배음 분포표(inst/instruments.json).
  python3 build_instruments.py <tiny-orchestra 폴더> <피아노 mp3 폴더> <출력 폴더>
"""
import sys, json, subprocess, os
import numpy as np, pyworld as pw
SRC, PIANO, OUT = sys.argv[1:4]
SR = 44100; NH = 40; GAP = 0.06
MAN = json.load(open(f'{SRC}/samples/manifest.json'))['instruments']
INST = [('flute','flute'),('oboe','oboe'),('clarinet','clarinet'),('bassoon','bassoon'),
        ('horn','horn'),('trumpet','trumpet'),('trombone','trombone'),('tuba','tuba'),
        ('harp','harp'),('piano',None),
        ('violin','violins'),('viola','violas'),('cello','celli'),('bass','basses')]
def load(p):
    r = subprocess.run(['ffmpeg','-v','error','-i',p,'-ac','1','-ar',str(SR),'-f','f32le','-'], check=True, capture_output=True).stdout
    return np.frombuffer(r, np.float32).astype(np.float64)
def tune(x, midi):
    """실제 기본음(Hz): 배음 1~6 봉우리의 가중 평균"""
    f0 = 440 * 2 ** ((midi - 69) / 12)
    n = 1 << 18; X = np.abs(np.fft.rfft(x * np.hanning(len(x)), n)); fr = SR / n
    est, w = [], []
    for h in range(1, 7):
        a, b = int(h * f0 * 2 ** (-.6 / 12) / fr), int(h * f0 * 2 ** (.6 / 12) / fr) + 1
        if b >= len(X): break
        P = X[a:b] ** 2; c = (P * np.arange(a, b)).sum() / P.sum() * fr
        est.append(c / h); w.append(P.sum())
    return float(np.average(est, weights=w))
def harmonics(x, f0):
    """배음별 파워 (전체 합 = 1)"""
    n = 1 << 17; X = np.abs(np.fft.rfft(x * np.hanning(len(x)), n)) ** 2; fr = SR / n; out = []
    for h in range(1, NH + 1):
        a, b = int((h * f0 - .35 * f0) / fr), int((h * f0 + .35 * f0) / fr) + 1
        out.append(X[a:b].sum() if b < len(X) else 0)
    out = np.array(out); return out / out.sum()
os.makedirs(OUT, exist_ok=True); meta = {}
for name, src in INST:
    decay = name in ('harp', 'piano'); parts, notes, pos = [], [], 0.0
    if src: items = [(s['midi'], f"{SRC}/samples/{s['file']}", s) for s in MAN[src]['samples'] if s.get('vel', 1) > .9]
    else: items = [(m, f'{PIANO}/{m}.mp3', {}) for m in range(33, 109, 5)]
    for midi, path, s in items:
        x = load(path)
        if decay:
            on = np.argmax(np.abs(x) > .05 * np.abs(x).max()); x = x[max(0, on - 40):][:int(1.1 * SR)]
            if len(x) < .35 * SR: continue
            x[-int(.05 * SR):] *= np.linspace(1, 0, int(.05 * SR))
            x /= np.sqrt((x[:int(.15 * SR)] ** 2).mean()); st = x[:int(.15 * SR)]
        else:
            on = np.argmax(np.abs(x) > .1 * np.abs(x).max()); x = x[on + int(.03 * SR):]
            k = int(.08 * SR); env = np.sqrt(np.convolve(x ** 2, np.hanning(k) / np.hanning(k).sum(), 'same'))
            x = x / np.maximum(env, .15 * env.max()); x = x[int(.02 * SR):][:int(1.9 * SR)]
            x /= np.sqrt((x ** 2).mean()); st = x
        f = tune(st, midi); H = harmonics(st, f)
        dec = 0.
        if decay:
            e = lambda a, b: 10 * np.log10((x[int(a * SR):int(b * SR)] ** 2).mean() + 1e-12)
            dec = max(0., (e(0, .06) - e(.2, .26)) / .2)          # dB/초
        notes.append(dict(m=midi, f=round(f, 3), t=round(pos, 5), d=round(len(x) / SR, 5), dec=round(dec, 1),
                          h=[round(float(v), 5) for v in H]))
        parts += [x, np.zeros(int(GAP * SR))]; pos += (len(x) + int(GAP * SR)) / SR
    y = np.concatenate(parts); g = .9 / np.abs(y).max(); y *= g
    p = subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-b:a','80k',f'{OUT}/{name}.mp3'], input=y.astype(np.float32).tobytes(), check=True)
    meta[name] = dict(gain=round(1 / g, 5), decay=decay, notes=notes)
    print(name, len(notes), f'{pos:.1f}s', os.path.getsize(f'{OUT}/{name}.mp3') // 1024, 'KB', 'cents',
          [round(1200 * np.log2(n['f'] / (440 * 2 ** ((n['m'] - 69) / 12)))) for n in notes], 'H1-4', [n['h'][:4] for n in notes[len(notes)//2:len(notes)//2+1]], [n['dec'] for n in notes] if decay else '')
json.dump(meta, open(f'{OUT}/instruments.json', 'w'), separators=(',', ':'))
