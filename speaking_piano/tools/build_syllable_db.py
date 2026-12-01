# 음절 DB 생성: 초성19×중성21×받침소리8 = 3,192 발음 음절을 VITS(mimic3 ko_KO-kss_low, sherpa-onnx 배포본)로 읽혀
# WORLD(pyworld)로 10ms마다 분해. 필요: espeak-ng, onnxruntime, pyworld, scipy, 모델 경로는 아래 T 변수.
import sys, os, numpy as np, subprocess
sys.path.insert(0,'/tmp/claude-0/eval')
from multiprocessing import Pool
KEYS=np.arange(33,109); KF=440*2**((KEYS-69)/12)
CODAS=[0,1,4,7,8,16,17,21]
def worker_init():
    global sess,tok,pw,ss
    import onnxruntime as ort, pyworld, scipy.signal
    pw=pyworld; ss=scipy.signal
    so=ort.SessionOptions(); so.intra_op_num_threads=1; so.inter_op_num_threads=1
    T='/tmp/claude-0/models/vits-mimic3-ko_KO-kss_low/'
    sess=ort.InferenceSession(T+'ko_KO-kss_low.onnx',so)
    tok={}
    for l in open(T+'tokens.txt',encoding='utf-8'):
        l=l.rstrip('\n')
        if l: s,i=l.rsplit(' ',1); tok[s if s else ' ']=int(i)
def synth(text):
    ipa=subprocess.run(['espeak-ng','-v','ko','-q','--ipa=1',text],capture_output=True,text=True).stdout.strip().split('\n')
    seq=['^','_']
    for li,line in enumerate(ipa):
        for wi,w in enumerate(line.split()):
            if li or wi: seq+=['#','_']
            for ch in w:
                if ch in tok: seq+=[ch,'_']
        seq+=['.','_']
    seq+=['$']
    ids=np.array([[tok[c] for c in seq]],np.int64)
    y=sess.run(None,{'input':ids,'input_lengths':np.array([ids.shape[1]],np.int64),'scales':np.array([0.4,1.0,0.5],np.float32)})[0].reshape(-1)
    return ss.resample_poly(y.astype(np.float64),320,441)
def analyze(x):
    f0,t=pw.harvest(x,16000,frame_period=5,f0_floor=70,f0_ceil=500)
    # harvest가 모음을 무성으로 놓치는 경우(약 1.5%) 복구: 무성 판정인데 크고 1kHz 미만이 60% 이상이면 이웃 음높이로 채움
    _,_,Z=ss.stft(x,16000,nperseg=512,noverlap=512-80,boundary='even',padded=True)
    Pz=np.abs(Z)**2; fz=np.fft.rfftfreq(512,1/16000); n=min(Pz.shape[1],len(f0))
    ez=Pz[:,:n].sum(0); lo=Pz[fz<1000,:n].sum(0)/(ez+1e-20)
    cand=np.zeros(len(f0),bool); cand[:n]=(f0[:n]==0)&(ez>ez.max()*0.01)&(lo>0.6)
    if cand.any():
        if (f0>0).any(): vi=np.where(f0>0)[0]; f0[cand]=np.interp(np.where(cand)[0],vi,f0[vi])
        else: f0[cand]=200.0
    sp=pw.cheaptrick(x,f0,t,16000); ap=pw.d4c(x,f0,t,16000)
    df=16000/((sp.shape[1]-1)*2)
    kb=KF/df; i0=np.floor(kb).astype(int); fr=kb-i0
    spk=sp[:,i0]*(1-fr)+sp[:,i0+1]*fr; apk=ap[:,i0]*(1-fr)+ap[:,i0+1]*fr
    P=np.where(f0[:,None]>0, spk*(1-apk), 0.0)           # 주기(배음) 성분 엔벨로프
    N=spk*np.where(f0[:,None]>0, apk, 1.0)                # 소음 성분 밀도
    hb=np.arange(int(np.ceil(KF[-1]*1.03/df)),sp.shape[1])
    fold=(sp[:,hb]*np.where(f0[:,None]>0,ap[:,hb],1.0)).sum(1)*df
    # 5ms → 10ms
    n=len(f0)//2*2
    pair=lambda a: (a[:n:2]+a[1:n:2])/2
    return pair(P),pair(N),pair(fold),np.maximum(f0[:n:2],f0[1:n:2])
def job(args):
    cho,jung,jong=args
    out=f'/tmp/claude-0/db/{cho}_{jung}_{jong}.npz'
    if os.path.exists(out): return
    ch=chr(0xAC00+(cho*21+jung)*28+jong)
    x=synth(ch)
    # 앞뒤 무음 제거 (프레임 에너지 -40dB)
    e=np.convolve(x**2,np.ones(160)/160,'same'); thr=e.max()*1e-4
    idx=np.where(e>thr)[0]; a=max(0,idx[0]-80); b=min(len(x),idx[-1]+80)
    x=x[a:b]
    P,N,fold,f0=analyze(x)
    np.savez_compressed(out,P=P.astype(np.float32),N=N.astype(np.float32),fold=fold.astype(np.float32),f0=f0.astype(np.float32),ch=ch)
if __name__=='__main__':
    jobs=[(c,j,k) for c in range(19) for j in range(21) for k in CODAS]
    if len(sys.argv)>1: jobs=jobs[:int(sys.argv[1])]
    import time; t0=time.time()
    with Pool(4,initializer=worker_init) as p:
        for i,_ in enumerate(p.imap_unordered(job,jobs,chunksize=8)):
            if i%400==0: print(i,round(time.time()-t0),flush=True)
    print('done',len(jobs),round(time.time()-t0))
