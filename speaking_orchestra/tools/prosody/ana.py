import sys,numpy as np; sys.argv=['x','/tmp/claude-0/sdb','/dev/null']; sys.path.insert(0,'/home/user/magi_ai/speaking_orchestra/tools')
import pack_syllable_db as p, pyworld as pw, os, glob; from concurrent.futures import ProcessPoolExecutor
D='/tmp/claude-0/pros/nat/'
def f(q):
    o=q[:-4]+'.f32'
    if os.path.exists(o): return
    x=np.load(q)/32768.; P,N=p.analyze(x); T=len(P)
    f0,t=pw.harvest(x,24000,120,420,frame_period=10); f0=pw.stonemask(x,f0,t,24000); f0=np.pad(f0,(0,max(0,T-len(f0))))[:T]
    B=np.stack([(P[:,b*4:b*4+4]*p.KF[b*4:b*4+4]*.0595).sum(1)+N[:,b]*p.KF[b*4+2]*.238 for b in range(23)],1)
    np.concatenate([f0[:,None],B],1).astype(np.float32).tofile(o)
if __name__=='__main__':
    with ProcessPoolExecutor(4) as ex: list(ex.map(f,glob.glob(D+'*.npy'),chunksize=8))
    print(len(glob.glob(D+'*.f32')))
