import torch,numpy as np,json,base64,sys
sd,med=torch.load('/tmp/claude-0/pros/net%s.pt'%sys.argv[1]); o={}
for k,t in sd.items():
    a=t.numpy().astype(np.float64); s=np.abs(a).max()/32767; o[k]={'s':float(s),'n':list(a.shape),'d':base64.b64encode(np.round(a/s).astype('<i2').tobytes()).decode()}
json.dump(o,open('/home/user/magi_ai/speaking_orchestra/prosody.json','w')); print(sum(len(v['d']) for v in o.values()))
