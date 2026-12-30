# 새 원본(Supertonic 2)으로 음절 낭독: iso(단독) 3192, med("아"+음절) 378, lat("알"+ㄹ음절) 168
import sys,os,numpy as np,scipy.signal as ss
from multiprocessing import Pool
CODAS=[0,1,4,7,8,16,17,21]; OUT='/tmp/claude-0/sdb/'; V=os.environ.get('VOICE','F1')
ch=lambda c,j,k: chr(0xAC00+(c*21+j)*28+k)
def lump(y):
    n=240; e=np.array([ (y[i:i+n]**2).mean() for i in range(0,len(y)-n,n)]); db=10*np.log10(e/e.max()+1e-12)
    L=np.where(db>-20)[0]; a,b=L[0],L[-1]; gap=(db[a:b+1]<-32).sum(); return (b-a+1)*.01,gap,db
def job(a):
    from st import st
    kind,c,j,k=a; out=f'{OUT}{kind}_{c}_{j}_{k}.npy'
    if os.path.exists(out): return
    t=ch(5 if c==19 else c,j,k); text={'iso':t+'.','med':'아'+t+'.','lat':'알'+t+'.'}[kind]; best=None
    for s in range(4):
        y,_=st(text,V,steps=6,speed=.95,seed=s*7919+c*441+j*8+k,threads=1); y=ss.resample_poly(y,80,147)   # 24kHz
        d,gap,_=lump(y); lo,hi=(.16,.62) if kind=='iso' else (.3,.95)
        bad=max(0,lo-d)*5+max(0,d-hi)*3+(gap*.05 if kind=='iso' and k in(0,4,8,16,21) else max(0,gap-(0 if kind!='iso' else 0))*.02)
        if best is None or bad<best[0]: best=(bad,y,s)
        if bad==0: break
    y=best[1]; e=np.convolve(y**2,np.ones(240)/240,'same'); i=np.where(e>e.max()*1e-4)[0]; y=y[max(0,i[0]-240):i[-1]+240]
    np.save(out,(y/np.abs(y).max()*32000).astype(np.int16)); return best[0]
if __name__=='__main__':
    J=[('med',c,j,0) for c in range(19) if c!=11 for j in range(21)]+[('iso',c,j,0) for c in range(19) for j in range(21)]+[('lat',19,j,k) for j in range(21) for k in CODAS]+[('iso',c,j,k) for k in CODAS[1:] for c in range(19) for j in range(21)]
    with Pool(4) as p:
        for i,_ in enumerate(p.imap(job,J,chunksize=4)):
            if i%200==0: print(i,len(J),flush=True)
    print('done')
