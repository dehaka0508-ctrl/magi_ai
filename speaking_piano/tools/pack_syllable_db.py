# 음절 DB 압축: build_syllable_db.py 결과(/tmp/claude-0/db/*.npz) → ../korean_syllables.b64.txt (gzip+base64)
# DB 압축 파일: 'KPD1' | u16 nKeys(76) | u16 nBands(19) | f32 vmin | 3192 × (u32 offset, u16 nFrames) | 프레임 데이터(u8 × (76+19+1))
import numpy as np, glob, struct, gzip, os
CODAS=[0,1,4,7,8,16,17,21]
recs=[]; allv=[]
for c in range(19):
    for j in range(21):
        for k in CODAS:
            d=np.load(f'/tmp/claude-0/db/{c}_{j}_{k}.npz')
            P=d['P'].astype(np.float64); N=d['N'].astype(np.float64); fold=d['fold'].astype(np.float64)
            Nb=N.reshape(len(N),19,4).mean(2)
            # 음절마다 소리 크기 맞춤: 프레임 총에너지 상위 10% 평균을 기준으로
            tot=P.sum(1)*200+N.sum(1)*100+fold
            ref=np.mean(np.sort(tot)[-max(1,len(tot)//10):])
            g=1.0/ref
            recs.append((P*g,Nb*g,fold*g))
for P,Nb,f in recs:
    for a in (P,Nb,f[:,None]):
        v=a[a>0]; allv.append(10*np.log10(v))
allv=np.concatenate(allv); vmax=np.percentile(allv,99.99); vmin=vmax-127
print('vmax',vmax,'vmin',vmin)
enc=lambda a: np.where(a>0, np.clip(np.round((10*np.log10(np.maximum(a,1e-300))-vmin)*2),1,255),0).astype(np.uint8)
head=b'KPD1'+struct.pack('<HHf',76,19,vmin)
index=b''; data=b''; off=0
for P,Nb,f in recs:
    fr=np.concatenate([enc(P),enc(Nb),enc(f[:,None])],1)  # T x 96
    index+=struct.pack('<IH',off,len(fr)); data+=fr.tobytes(); off+=fr.size
blob=head+index+data
open('/tmp/claude-0/eval/kdb.bin','wb').write(blob)
gz=gzip.compress(blob,9)
import base64
open(os.path.join(os.path.dirname(__file__),'..','korean_syllables.b64.txt'),'w').write(base64.b64encode(gz).decode())
lens=[len(r[0]) for r in recs]
print('syllables',len(recs),'frames avg',np.mean(lens),'min',min(lens),'max',max(lens),'raw MB',len(blob)/1e6,'gz MB',len(gz)/1e6)
