# 반음절 DB: CVi(낱말 첫, 단독 읽기) 399 + CVm(낱말 안, "아"+음절) 420(설측 ㄹ 포함) + VC(모음 뒤 반+받침) 168
import sys, os, numpy as np, subprocess, struct, gzip, base64
sys.path.insert(0,'/tmp/claude-0/eval')
import gen_db, onnxruntime as ort, scipy.signal as ss
from multiprocessing import Pool
CODAS=[0,1,4,7,8,16,17,21]
VOW=set('aeiouɐəɛɪɯʊʌ')
def syl(c,j,k): return chr(0xAC00+(c*21+j)*28+k)
def init():
    global dsess,tok
    gen_db.worker_init()
    so=ort.SessionOptions(); so.intra_op_num_threads=1; so.inter_op_num_threads=1
    dsess=ort.InferenceSession('/tmp/claude-0/models/vits_dur.onnx',so); tok=gen_db.tok
def ipa(t): return [c for c in subprocess.run(['espeak-ng','-v','ko','-q','--ipa',t],capture_output=True,text=True).stdout.strip() if c in tok and c!=' ']
def run(ph):
    seq=['^','_']; pos=[]
    for c in ph: pos.append(len(seq)); seq+=[c,'_']
    seq+=['.','_','$']
    ids=np.array([[tok[c] for c in seq]],np.int64)
    y,d=dsess.run(None,{'input':ids,'input_lengths':np.array([ids.shape[1]],np.int64),'scales':np.array([0.4,1.0,0.5],np.float32)})
    d=d.reshape(-1)*256/22050; cum=np.concatenate([[0],np.cumsum(d)])
    y=ss.resample_poly(y.reshape(-1).astype(np.float64),320,441)
    return y,cum,d,pos
def cut(y,a,b):
    P,N,fold,f0=gen_db.analyze(y)     # 전체 발화를 분석한 뒤 프레임만 잘라냄(가장자리 왜곡 없음)
    fa,fb=max(0,int(round(a*100))),min(len(P),int(round(b*100)))
    if fb-fa<2: fb=min(len(P),fa+2)
    return P[fa:fb],N[fa:fb],fold[fa:fb]
sys.path.insert(0,'/home/user/magi_ai/speaking_piano/tools')
import build_db_tts as BT
def energy(P,N,fold): return P.sum(1)*200+N.sum(1)*100+fold
def speech_span(e):
    idx=np.where(e>e.max()*1e-3)[0]; return idx[0], idx[-1]+1
def vowel_mid(P,e,a,b):
    """[a,b) 안에서 유성(P>0)이고 최대 -10dB 이내인 가장 긴 구간의 가운데"""
    if b-a<2: return a
    ok=(P[a:b].sum(1)>0)&(e[a:b]>e[a:b].max()*0.1)
    best=(0,a,a); i=0
    while i<len(ok):
        if ok[i]:
            j=i
            while j<len(ok) and ok[j]: j+=1
            if j-i>best[0]: best=(j-i,a+i,a+j)
            i=j
        else: i+=1
    return (best[1]+best[2])//2 if best[0] else (a+b)//2
def unit(kind,c,j,k):
    if kind=='CVi':
        y=gen_db.synth(syl(c,j,0)); P,N,fold,f0=gen_db.analyze(y); e=energy(P,N,fold)
        a,b=speech_span(e); m=vowel_mid(P,e,a,b); return P[a:m+1],N[a:m+1],fold[a:m+1]
    if kind=='CVm':
        if c==11: return None                              # ㅇ 첫소리: 앞 모음과 합쳐짐 → 단독형 사용
        first=('알' if c==19 else '아'); cv=syl(5 if c==19 else c,j,0)
        w=BT.trim(gen_db.synth(first+cv)); a0=BT.trim(gen_db.synth(first)); b0=BT.trim(gen_db.synth(cv))
        bd=int(np.clip(BT.dtw_boundary(w,a0,b0),0.25*len(w),0.75*len(w)))
        P,N,fold,f0=gen_db.analyze(w); e=energy(P,N,fold)
        _,fb=speech_span(e); c0=bd//160
        eP=P.sum(1); lo,hi=max(1,c0-6),min(fb-2,c0+7)
        if hi<=lo: return None
        mn=lo+int(np.argmin(eP[lo:hi]))                     # 자음(배음이 가장 약한 곳)
        fa=max(0,mn-2)
        if fb-fa<4: return None
        m=vowel_mid(P,e,mn,fb)
        return P[fa:m+1],N[fa:m+1],fold[fa:m+1]
    if kind=='VC':
        y=gen_db.synth(syl(11,j,k)); P,N,fold,f0=gen_db.analyze(y); e=energy(P,N,fold)
        a,b=speech_span(e); m=vowel_mid(P,e,a,b); return P[m:b],N[m:b],fold[m:b]
def job(key):
    out=f'/tmp/claude-0/demi/{key[0]}_{key[1]}_{key[2]}_{key[3]}.npz'
    if os.path.exists(out): return
    r=unit(*key)
    if r is None: np.savez(out,none=1); return
    P,N,fold=r
    np.savez_compressed(out,P=P.astype(np.float32),N=N.reshape(len(N),19,4).mean(2).astype(np.float32),fold=fold.astype(np.float32))
KEYS=[('CVi',c,j,0) for c in range(19) for j in range(21)]+[('CVm',c,j,0) for c in range(20) for j in range(21)]+[('VC',0,j,k) for j in range(21) for k in CODAS]
if __name__=='__main__':
    os.makedirs('/tmp/claude-0/demi',exist_ok=True)
    keys=KEYS[:int(sys.argv[1])] if len(sys.argv)>1 else KEYS
    with Pool(4,initializer=init) as p:
        for i,_ in enumerate(p.imap_unordered(job,keys,chunksize=4)):
            if i%200==0: print(i,flush=True)
    print('done',len(keys))
