import sys,json,os,numpy as np; sys.path.insert(0,'/tmp/claude-0/eval'); from st import st; import scipy.signal as ss
L=json.load(open('/tmp/claude-0/pros/corpus.json')); a=int(sys.argv[1]); os.makedirs('/tmp/claude-0/pros/nat',exist_ok=True)
for i in range(a,len(L),4):
    p=f'/tmp/claude-0/pros/nat/{i}.npy'
    if os.path.exists(p): continue
    y,_=st(L[i],'F1',8,1.0,1000+i,1); np.save(p,(np.clip(ss.resample_poly(y,80,147),-1,1)*32767).astype(np.int16))
print('done',a)
