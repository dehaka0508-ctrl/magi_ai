import json,glob,numpy as np,torch,torch.nn as nn,sys,base64; torch.manual_seed(int(sys.argv[1]) if len(sys.argv)>1 else 0); torch.set_num_threads(2)
CHO=['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h','l'];COD=['','K','N','T','L','M','P','NG'];PU=['.','?','!',',']
P='/tmp/claude-0/pros/'
def feats(rec,ends):
    n=len(rec);X=np.zeros((n,49+4+4+4+4+4+3),np.float32);E=dict((a,b) for a,b in ends);W=[r['w'] for r in rec];PH=[r['ph'] for r in rec]
    lastph=max(PH)
    for i,r in enumerate(rec):
        u=r['u'];X[i,CHO.index(u['cho'])]=1;X[i,20+u['ji']]=1;X[i,41+COD.index(u['coda'])]=1
        a=i-W.index(r['w']);wl=W.count(r['w']);b=wl-1-a
        X[i,49+min(a,3)]=1;X[i,53+min(b,3)]=1
        ws=sorted({w for w,p in zip(W,PH) if p==r['ph']});k=ws.index(r['w']);m=len(ws)-1-k
        X[i,57+min(k,3)]=1;X[i,61+min(m,3)]=1
        X[i,65+PU.index(E.get(r['ph'],'.') if E.get(r['ph'],'.') in PU else '.')]=1
        X[i,69]=r['ph']==0;X[i,70]=r['ph']==lastph;X[i,71]=min(wl,8)/8
    return X
def load():
    D=[x for f in sorted(glob.glob(P+'al[0-9].json')) for x in json.load(open(f))]; D.sort(key=lambda x:x['q']); allf=np.concatenate([np.array(x['f0']) for x in D]); med=np.median(allf[allf>0]); out=[]
    for x in D:
        if x['cost']>42: continue
        f=np.array(x['f0']);R=x['rec'];n=len(R);Y=np.zeros((n,8),np.float32);M=np.zeros((n,8),np.float32)
        st=np.where(f>0,12*np.log2(np.maximum(f,1)/med),np.nan);lev=np.array([r['ev'] for r in R])
        for i,r in enumerate(R):
            last=i==n-1;Y[i,0]=np.log(r['d'][0]+1);Y[i,1]=np.log(max(1,r['d'][1]+r['d'][2]));M[i,:2]=1
            a,b=r['vs'],r['ve']
            for k in range(3):
                s=st[int(a+(b-a)*k/3):max(int(a+(b-a)*k/3)+1,int(np.ceil(a+(b-a)*(k+1)/3)))];s=s[~np.isnan(s)]
                if len(s): Y[i,2+k]=np.median(s)/4;M[i,2+k]=1
            Y[i,5]=(r['ev']-lev.max()+6)/6;M[i,5]=1
            if not last and R[i+1]['w']!=r['w']: Y[i,6]=r['pa']>4;M[i,6]=1;Y[i,7]=np.log(r['pa']+1);M[i,7]=r['pa']>4
        out.append((x['q'],feats(R,x['ends']),Y,M))
    return out,med
class Net(nn.Module):
    def __init__(s,ni,h=48):
        super().__init__();s.i=nn.Linear(ni,h);s.g=nn.GRU(h,h,2,batch_first=True,bidirectional=True,dropout=.25);s.o=nn.Linear(2*h,8);s.d=nn.Dropout(.25)
    def forward(s,x): return s.o(s.d(s.g(s.d(torch.tanh(s.i(x))))[0]))
if __name__=='__main__':
    D,med=load(); va=[d for d in D if d[0]%10==3]; tr=[d for d in D if d[0]%10!=3]; print(len(tr),len(va),'중앙 음높이',med)
    net=Net(D[0][1].shape[1]); opt=torch.optim.AdamW(net.parameters(),2e-3,weight_decay=1e-2); EP=60; W=torch.tensor([1,2,1,1,1,1,.5,.5]); sch=torch.optim.lr_scheduler.OneCycleLR(opt,4e-3,total_steps=EP*(len(tr)//16+1))
    def pad(B):
        L=max(len(b[1]) for b in B);f=lambda k:torch.tensor(np.stack([np.pad(b[k],((0,L-len(b[1])),(0,0))) for b in B]));return f(1),f(2),f(3)
    def loss(o,y,m):
        l=nn.functional.smooth_l1_loss(o,y,reduction='none',beta=.5);l=torch.cat([l[...,:6],nn.functional.binary_cross_entropy_with_logits(o[...,6:7],y[...,6:7],reduction='none'),l[...,7:]],-1);return ((l*m).sum((0,1))/m.sum((0,1)).clamp(min=1)*W).sum()
    best=9;vb=pad(va)
    for e in range(EP):
        net.train();ix=np.random.permutation(len(tr))
        # 줄 단위 묶음 (길이 비슷한 것끼리는 아님: 작아서 충분히 빠름)
        for k in range(0,len(tr),16):
            x,y,m=pad([tr[i] for i in ix[k:k+16]]);opt.zero_grad();l=loss(net(x),y,m);l.backward();nn.utils.clip_grad_norm_(net.parameters(),1.);opt.step();sch.step()
        net.eval()
        with torch.no_grad(): v=float(loss(net(vb[0]),vb[1],vb[2]))
        if v<best: best=v;sd={k:t.clone() for k,t in net.state_dict().items()}
        if e%10==9: print(e,round(float(l),3),round(v,3),round(best,3),flush=True)
    net.load_state_dict(sd);net.eval();torch.save([sd,float(med)],P+f'net{sys.argv[1] if len(sys.argv)>1 else 0}.pt')
    def rep(S,nm):
        with torch.no_grad(): O=[net(torch.tensor(d[1])[None])[0].numpy() for d in S]
        o=np.concatenate(O);y=np.concatenate([d[2] for d in S]);m=np.concatenate([d[3] for d in S])>0
        r=[];
        for k in (0,1,2,3,4,5,7): r.append('%.2f(%.2f)'%(np.corrcoef(o[m[:,k],k],y[m[:,k],k])[0,1],o[m[:,k],k].std()/y[m[:,k],k].std()))
        p=1/(1+np.exp(-o[m[:,6],6]));print(nm,'상관(표준편차비) 첫소리,모음,음높이×3,세기,쉼길이',r,'쉼 여부 정확도',round(((p>.5)==y[m[:,6],6]).mean(),3),'기저',round(1-y[m[:,6],6].mean(),3))
    rep(va,'검증');rep([d for d in va if d[0]<139],'직접 쓴 문장');rep(tr,'학습')
