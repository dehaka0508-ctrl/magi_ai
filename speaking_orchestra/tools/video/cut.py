# 소리 섞기와 이어 붙이기.  python3 cut.py mix <폴더> | python3 cut.py join <폴더> <출력.mp4>
import sys, json, re, subprocess, glob, numpy as np
mode, D = sys.argv[1:3]; SR = 44100
SC = json.loads(subprocess.run(['node', '-e', "console.log(JSON.stringify(require('" + __file__.rsplit('/', 1)[0] + "/scenes.js').SCENES))"], capture_output=True, text=True, check=True).stdout)
def ff(*a, **k): return subprocess.run(['ffmpeg', '-hide_banner', '-y', *a], check=True, capture_output=True, **k)
RAW = ['-f', 'f32le', '-ar', str(SR), '-ac', '2']
def lufs(x): return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', ff(*RAW, '-i', '-', '-af', 'ebur128', '-f', 'null', '-', input=x.astype('<f4').tobytes()).stderr.decode())[-1])
P = [json.load(open(f'{D}/s{i}.json')) for i in range(len(SC))]; dur = [p['dur'] for p in P]
if mode == 'mix':
    Y = np.zeros((round(sum(dur) * SR) + 1, 2)); at = 0
    for i, s in enumerate(SC):      # 장마다 정한 크기로: 점점 커지다가 4장에서 한 번 낮추고, 마지막에 모두가 크게
        x = np.fromfile(f'{D}/s{i}.f32', '<f4').reshape(-1, 2); g = 10 ** ((s['db'] - lufs(x)) / 20); o = round((at + s['lead']) * SR); n = min(len(x), len(Y) - o); Y[o:o + n] += x[:n] * g; at += dur[i]; print(s['label'], '목표', s['db'], '배율 %.2f' % g, '최고 %.2f' % (abs(x).max() * g))
    ff(*RAW, '-i', '-', '-af', 'alimiter=limit=0.89:attack=4:release=80:level=false', '-c:a', 'pcm_s16le', f'{D}/mix.wav', input=Y.astype('<f4').tobytes()); print('전체 %.1f초' % sum(dur))
else:
    open(f'{D}/list.txt', 'w').write(''.join(f"file '{f}'\n" for f in sorted(glob.glob(f'{D}/c?_????.mp4'))))
    ff('-f', 'concat', '-safe', '0', '-i', f'{D}/list.txt', '-i', f'{D}/mix.wav', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-shortest', sys.argv[3])
