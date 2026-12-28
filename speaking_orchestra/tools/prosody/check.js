// 신경망이 파이썬과 같은지 + 엔진이 실제로 낸 길이·음높이가 자연 낭독과 얼마나 맞는지 (학습에 안 쓴 130문장)
const fs=require('fs'),zlib=require('zlib'),R='/home/user/magi_ai/speaking_orchestra/',O=require(R+'engine.js');
const raw=zlib.gunzipSync(Buffer.from(fs.readFileSync(R+'korean_syllables2.b64.txt','utf8').trim(),'base64'));O.loadDB(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length));O.setProsody(JSON.parse(fs.readFileSync(R+'prosody.json')));
const D=[0,1,2,3].flatMap(w=>JSON.parse(fs.readFileSync(`/tmp/claude-0/pros/al${w}.json`))).filter(x=>x.q%10===3);
const cor=(a,b)=>{const m=v=>v.reduce((p,q)=>p+q,0)/v.length,x=m(a),y=m(b);let p=0,q=0,r=0;a.forEach((v,i)=>{p+=(v-x)*(b[i]-y);q+=(v-x)**2;r+=(b[i]-y)**2;});return p/Math.sqrt(q*r);};
for(const mode of ['ktobi','model']){O.OPT.prosody=mode;const du=[],dn=[],fu=[],fn=[],lu=[],ln=[];let rms=0,c=0;
 for(const x of D){const sy=O.toSyllables(x.text),fr=O.assembleDB(sy),S=sy.filter(o=>o.t==='syl');if(S.length!==x.rec.length)continue;const fs1=[],fs2=[];
  S.forEach((o,i)=>{const r=x.rec[i],ln1=o.f0span[1]-o.f0span[0];if(i<S.length-1){du.push(Math.log(ln1));dn.push(Math.log(r.e-r.s+1));}const a=fr.slice(o.f0span[0],o.f0span[1]).filter(f=>f&&f.f0&&f.z===1).map(f=>f.f0),b=x.f0.slice(r.vs,r.ve).filter(v=>v>0);if(a.length&&b.length)for(const q of [.2,.5,.8]){fs1.push(12*Math.log2(a[Math.floor(q*a.length)]));fs2.push(12*Math.log2(b[Math.floor(q*b.length)]));}});
  const m=v=>v.reduce((p,q)=>p+q,0)/v.length,p=m(fs1),q=m(fs2);fs1.forEach((v,i)=>{fu.push(v-p);fn.push(fs2[i]-q);rms+=(v-p-fs2[i]+q)**2;c++;});}
 console.log(mode,'음절 길이 상관',cor(du,dn).toFixed(2),'음높이 상관',cor(fu,fn).toFixed(2),'음높이 오차(반음)',Math.sqrt(rms/c).toFixed(2),'음절 평균(ms)',(10*du.reduce((a,b)=>a+Math.exp(b),0)/du.length).toFixed(0),'자연',(10*dn.reduce((a,b)=>a+Math.exp(b),0)/dn.length).toFixed(0));}
