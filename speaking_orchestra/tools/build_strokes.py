#!/usr/bin/env python3
"""짧은 주법(스타카토·스피카토) 음원 가공. VSCO 2 CE(CC0)와 Sonatina(CC Sampling Plus 1.0) 원본 →
inst/<이름>.mp3 (음마다 번갈아 쓰는 녹음 2개)와 inst/instruments.json (조율·배음·시간에 따른 세기).
  python3 build_strokes.py <vsco-2-ce 폴더> <tiny-orchestra 폴더> <피아노 mp3 폴더> <출력 폴더> <sso 폴더> [만들 악기,...]
"""
import sys, re, glob, json, os, subprocess, numpy as np
A = sys.argv
SR = 44100; NH = 40; GAP = .06; OUT = A[4]; V = A[1]; MAN = json.load(open(A[2] + '/samples/manifest.json'))['instruments']
D = dict(flute='Woodwinds/Flute/stac', oboe='Woodwinds/Oboe/Stacc', clarinet='Woodwinds/Clarinet/stac', bassoon='Woodwinds/Bassoon/stac', horn='Brass/F Horn/stac',
         trumpet='Brass/Trumpet/stac', trombone='Brass/Tenor Trombone/stac', tuba='Brass/Tuba/stac', harp=None, piano=None,
         violin='Strings/Violin Section/Spic', viola='Strings/Viola Section/spic', cello='Strings/Cello Section/spic', bass='Strings/Solo Contrabass/Spic')
# 뒤에 더한 악기: (파일 묶음, 옥타브 표기 차이, 울리다 사라지는 악기인가). 표기 차이 2 = 가운데 도가 C3, 1 = C4
S = A[5] + '/Sonatina Symphonic Orchestra/Samples' if len(A) > 5 else ''
X = dict(piccolo=(f'{V}/Woodwinds/Piccolo/Stac/*.wav', 2, False), ehorn=(f'{S}/Cor Anglais/*.wav', 1, False), bassclarinet=(f'{S}/Bass Clarinet/*.wav', 1, False),
         contrabassoon=(f'{S}/Contrabassoon/*.wav', 1, False), basstrombone=(f'{S}/Bass Trombone/*.wav', 1, False), celesta=(f'{S}/Celeste/*-soft.flac', 1, True),
         timpani=(f'{V}/Percussion/Timpani/*_v3_*.wav', None, True), marimba=(f'{V}/Percussion/Marimba/*.wav', 2, True), glockenspiel=(f'{V}/Percussion/Glock/*.wav', 2, True))
DRUM = [42, 47, 49, 52, 55]                                        # 팀파니 다섯 대의 음
D.update({k: None for k in X}); ONLY = A[6].split(',') if len(A) > 6 else list(D)
PC = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)
def load(p):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(r, np.float32).astype(np.float64)
def env(x, ms=8):
    k = int(ms * SR / 1000); w = np.hanning(k); return np.sqrt(np.convolve(x ** 2, w / w.sum(), 'same'))
def tune(x, m, nh=6):
    f0 = 440 * 2 ** ((m - 69) / 12); n = 1 << 18; X = np.abs(np.fft.rfft(x * np.hanning(len(x)), n)); fr = SR / n; e = []; w = []
    for h in range(1, nh + 1):
        a, b = int(h * f0 * 2 ** (-.7 / 12) / fr), int(h * f0 * 2 ** (.7 / 12) / fr) + 1
        if b < len(X): P = X[a:b] ** 2; k = a + int(P.argmax()); e.append(k * fr / h); w.append(P.max())
    o = np.argsort(e); c = np.cumsum(np.array(w)[o]); return float(np.array(e)[o][np.searchsorted(c, c[-1] / 2)])
def harm(x, f0):
    n = 1 << 16; X = np.abs(np.fft.rfft(x * np.hanning(len(x)), n)) ** 2; fr = SR / n
    H = np.array([X[int((h - .35) * f0 / fr):int((h + .35) * f0 / fr) + 1].sum() if (h + .35) * f0 < SR / 2 else 0 for h in range(1, NH + 1)]); return H / H.sum()
os.makedirs(OUT, exist_ok=True); meta = json.load(open(f'{OUT}/instruments.json')) if len(A) > 6 else {}
for name, d in D.items():
    if name not in ONLY: continue
    items = {}; ring = name in ('harp', 'piano')
    if d:
        for p in sorted(glob.glob(f'{V}/{d}/*.wav')):
            b = os.path.basename(p); q = re.search(r'_([A-G]#?)(\d)_v(\d)_rr(\d)', b, re.I)
            if q: items.setdefault((q[1], int(q[2])), []).append((int(q[3]), int(q[4]), p))
        L = []
        for k, v in items.items():
            top = max(a for a, _, _ in v); vs = sorted({a for a, _, _ in v}); use = vs[-2] if len(vs) > 2 else top      # 너무 센 소리 대신 한 단계 아래
            for a, r, p in sorted(v): 
                if a == use and r <= 2: L.append((k, p))
    elif name in X:
        pat, up, ring = X[name]; L = []
        for p in sorted(glob.glob(pat)):
            b = os.path.basename(p)
            if up is None: L.append((DRUM[int(b[7]) - 1], p)); continue
            q = re.search(r'[_-]([A-Ga-g]#?)(\d)[_.-]', b); L.append((PC[q[1][0].upper()] + (len(q[1]) > 1) + 12 * (int(q[2]) + up), p))
    elif name == 'harp': L = [(s['midi'], f"{A[2]}/samples/{s['file']}") for s in MAN['harp']['samples'] if s.get('vel', 1) > .9]
    else: L = [(m, f'{A[3]}/{m}.mp3') for m in range(33, 109, 5)]
    N = []
    for k, p in L:
        x = load(p); e = env(x); on = int(np.argmax(e > (.06 if ring else .16) * e.max())); x = x[max(0, on - 88):][:int((1.1 if ring else .62) * SR)]
        if len(x) < .12 * SR: continue
        x[:88] *= np.linspace(0, 1, 88); f = min(len(x), int(.08 * SR)); x[-f:] *= np.linspace(1, 0, f); e = env(x, 12); pk = int(np.argmax(e[:int(.25 * SR)] > .75 * e[:int(.25 * SR)].max())) if not ring else 0
        s = x[pk:pk + int(.16 * SR)]; s = s if len(s) > 4000 else x[:7000]
        m = PC[k[0][0]] + (len(k[0]) > 1) + 12 * (k[1] + 2) if d else k      # 이 음원의 옥타브 표기는 가운데 도가 C3
        f0 = tune(s, m, 1 if name in ('celesta', 'timpani', 'marimba', 'glockenspiel') else 6);      # 판과 북은 배음이 정수배가 아니라 으뜸음만 본다
        r = np.sqrt((x[pk:pk + int(.09 * SR)] ** 2).mean()); x = x / r
        E = [round(float((x[pk + int(i * .01 * SR):pk + int((i + 1) * .01 * SR)] ** 2).mean()) if pk + int((i + 1) * .01 * SR) <= len(x) else 0, 4) for i in range(105 if ring else 60)]
        N.append(dict(m=m, f=round(f0, 3), pk=round(pk / SR, 4), h=[round(float(v), 5) for v in harm(s, f0)], e=E, x=x, src=os.path.basename(p)))
    N.sort(key=lambda n: n['m']); pos = 0; parts = []
    for n in N: n['t'] = round(pos, 5); n['d'] = round(len(n['x']) / SR, 5); parts += [n.pop('x'), np.zeros(int(GAP * SR))]; pos += (len(parts[-2]) + len(parts[-1])) / SR
    y = np.concatenate(parts); g = .95 / np.abs(y).max()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-b:a', '80k', f'{OUT}/{name}.mp3'], input=(y * g).astype(np.float32).tobytes(), check=True)
    print(name, len(N), f'{pos:.1f}s', [(n['src'].split('_v')[0].split('_')[-1], n['m'], round(1200 * np.log2(n['f'] / 440) - 100 * (n['m'] - 69)), int(1000 * n['pk'])) for n in N][::2])
    for n in N: n.pop('src')
    meta[name] = dict(gain=round(1 / g, 5), decay=ring, notes=N)
json.dump(meta, open(f'{OUT}/instruments.json', 'w'), separators=(',', ':'))
