# 반음절 DB 압축: 'KPU1' | u16 nk(76) | u16 nb(19) | f32 vmin | u16 nUnits | u16 0 | nUnits×(u32 off,u16 len) | 프레임(u8×96)
# id: CVi c*21+j (0~398) | CVm 399+c*21+j (c 0~19, 19=설측 ㄹ) | VC 819+j*8+받침번호
import numpy as np, struct, gzip, base64, sys
CODAS=[0,1,4,7,8,16,17,21]
units=[('CVi',c,j,0) for c in range(19) for j in range(21)]+[('CVm',c,j,0) for c in range(20) for j in range(21)]+[('VC',0,j,k) for j in range(21) for k in CODAS]
recs=[]
for kind,c,j,k in units:
    d=np.load(f'/tmp/claude-0/demi/{kind}_{c}_{j}_{k}.npz')
    if 'none' in d or len(d['P'])==0: recs.append(None); continue
    P,N,f=d['P'].astype(float),d['N'].astype(float),d['fold'].astype(float)
    e=P.sum(1)*200+N.sum(1)*400+f
    ref=e[-2:].mean() if kind!='VC' else e[:2].mean()      # 모음 가운데(이음 지점) 세기를 1로 → 앞뒤 반음절 크기 일치
    recs.append((P/ref,N/ref,f/ref))
vals=np.concatenate([10*np.log10(a[a>0]) for r in recs if r for a in r])
vmax=np.percentile(vals,99.99); vmin=vmax-127
enc=lambda a: np.where(a>0,np.clip(np.round((10*np.log10(np.maximum(a,1e-300))-vmin)*2),1,255),0).astype(np.uint8)
head=b'KPU1'+struct.pack('<HHfHH',76,19,vmin,len(units),0); index=b''; data=[]; off=0
for r in recs:
    if r is None: index+=struct.pack('<IH',off,0); continue
    fr=np.concatenate([enc(r[0]),enc(r[1]),enc(r[2][:,None])],1); index+=struct.pack('<IH',off,len(fr)); data.append(fr.tobytes()); off+=fr.size
blob=head+index+b''.join(data)
out=sys.argv[1] if len(sys.argv)>1 else '/home/user/magi_ai/speaking_piano/korean_demisyllables.b64.txt'
open(out,'w').write(base64.b64encode(gzip.compress(blob,9)).decode())
print('units',len(units),'raw KB',len(blob)//1000,'b64 KB',len(open(out).read())//1000)
