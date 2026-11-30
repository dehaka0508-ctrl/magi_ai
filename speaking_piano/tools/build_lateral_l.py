# 설측음 ㄹ[l] 첫소리 음절 168개 (중성21 × 받침소리8) 생성 — 받침 ㄹ 뒤 ㄹ(빨래·몰라·신라→실라)용
# 방식 A: 'l'로 시작하는 음소열을 단독 합성 / 방식 B(채택): 'ɐ'+음절을 합성해 l 시작 시점부터 잘라냄
# (VITS 음소 길이 출력은 원본 onnx의 Ceil 노드 출력을 그래프 출력으로 추가해 얻음: vits_dur.onnx)
import sys, os, numpy as np, subprocess
sys.path.insert(0,'/tmp/claude-0/eval')
import gen_db, onnxruntime as ort, scipy.signal as ss
CODAS=[0,1,4,7,8,16,17,21]
gen_db.worker_init()
so=ort.SessionOptions(); so.intra_op_num_threads=4
dsess=ort.InferenceSession('/tmp/claude-0/models/vits_dur.onnx',so)
tok=gen_db.tok
def ipa(t): return subprocess.run(['espeak-ng','-v','ko','-q','--ipa',t],capture_output=True,text=True).stdout.strip()
def run(seq):
    ids=np.array([[tok[c] for c in seq]],np.int64)
    y,d=dsess.run(None,{'input':ids,'input_lengths':np.array([ids.shape[1]],np.int64),'scales':np.array([0.4,1.0,0.5],np.float32)})
    return y.reshape(-1),d.reshape(-1)
def lateral_ipa(jung,jong):
    p=ipa(chr(0xAC00+(5*21+jung)*28+jong))   # ㄹ 첫소리 음절
    p=[c for c in p if c in tok and c!=' ']
    assert p[0]=='ɾ', (jung,jong,p)
    return ['l']+p[1:]
def strategyA(ph):
    seq=['^','_']+[t for c in ph for t in (c,'_')]+['.','_','$']
    y,d=run(seq); return y
def strategyB(ph):
    pre=['ɐ']
    seq=['^','_']+[t for c in pre for t in (c,'_')]
    start=len(seq)
    seq+=[t for c in ph for t in (c,'_')]
    end=len(seq)
    seq+=['.','_','$']
    y,d=run(seq); cum=np.concatenate([[0],np.cumsum(d)])*256
    return y[int(cum[start]):int(cum[end])]
for name,fn in (('A',strategyA),('B',strategyB)):
    out=f'/tmp/claude-0/dbl_{name}'; os.makedirs(out,exist_ok=True)
    for jung in range(21):
        for jong in CODAS:
            y=ss.resample_poly(fn(lateral_ipa(jung,jong)).astype(np.float64),320,441)
            e=np.convolve(y**2,np.ones(160)/160,'same'); idx=np.where(e>e.max()*1e-4)[0]
            y=y[max(0,idx[0]-80):min(len(y),idx[-1]+80)]
            P,N,fold,f0=gen_db.analyze(y)
            np.savez_compressed(f'{out}/19_{jung}_{jong}.npz',P=P.astype(np.float32),N=N.astype(np.float32),fold=fold.astype(np.float32),f0=f0.astype(np.float32),ch='l'+chr(0xAC00+(5*21+jung)*28+jong))
    print(name,'done',flush=True)
