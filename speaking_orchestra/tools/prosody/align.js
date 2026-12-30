const fs=require('fs'),zlib=require('zlib'),R='/home/user/magi_ai/speaking_orchestra/',D='/tmp/claude-0/pros/';
const O=require(R+'engine.js');const raw=zlib.gunzipSync(Buffer.from(fs.readFileSync(R+'korean_syllables2.b64.txt','utf8').trim(),'base64'));
O.loadDB(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length));Object.assign(O.OPT,JSON.parse(process.argv[4]||'{}'));
const NB=23,KF=Array.from({length:92},(_,k)=>440*2**((33+k-69)/12));
const bands=f=>{const o=new Float64Array(NB);for(let b=0;b<NB;b++){let e=f.N[b]*KF[b*4+2]*.238;for(let k=b*4;k<b*4+4;k++)e+=f.P[k]*KF[k]*.0595;o[b]=e;}return o;};
function norm(A){let m=1e-30;for(const a of A)for(const v of a)m=Math.max(m,v);const B=A.map(a=>Float64Array.from(a,v=>Math.max(-50,10*Math.log10(v/m+1e-9))));
 return B.map((b,i)=>{const p=B[Math.max(0,i-2)],q=B[Math.min(B.length-1,i+2)],o=new Float64Array(NB*2+1);let e=0;for(let k=0;k<NB;k++){o[k]=b[k];o[NB+k]=(q[k]-p[k])*.6;e+=10**(b[k]/10);}o[2*NB]=Math.max(-50,10*Math.log10(e))*3;return o;});}
const L=JSON.parse(fs.readFileSync(D+'corpus.json')),[w,W]=[+process.argv[2],4],out=[];
for(let q=w;q<L.length;q+=W){
 const p=D+'nat/'+q+'.f32';if(!fs.existsSync(p))continue;const b=fs.readFileSync(p),F=new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length)),n=F.length/24;
 let N=[];for(let t=0;t<n;t++)N.push({f0:F[t*24],b:Array.from(F.subarray(t*24+1,t*24+24)),e:0});for(const x of N)for(const v of x.b)x.e+=v;
 const mx=Math.max(...N.map(x=>x.e));let a=0,z=n-1;while(N[a].e<mx*3e-4)a++;while(N[z].e<mx*3e-4)z--;N=N.slice(Math.max(0,a-3),z+4);
 const sy=O.toSyllables(L[q]),fr=O.assembleDB(sy);
 // 낱말 경계마다 무음 1프레임(자연 낭독의 짧은 쉼이 들어갈 자리), 문장부호 쉼은 3프레임, 앞뒤 1프레임
 const G=[{z:9,si:-1}];let ps=-1;for(const f of fr){if(!f.P)continue;if(ps>=0&&f.si!==ps&&sy[f.si].w!==sy[ps].w){const n=f.ph!==G[G.length-1].ph?3:1;for(let k=0;k<n;k++)G.push({z:9,si:ps});}G.push(f);ps=f.si;}G.push({z:9,si:ps});
 const A=norm(G.map(f=>f.P?bands(f):new Float64Array(NB))),B=norm(N.map(x=>x.b)),I=A.length,J=B.length,C=new Float64Array(I*J).fill(1e18),T=new Uint8Array(I*J);
 const c=(i,j)=>{let s=0;const x=A[i],y=B[j];for(let k=0;k<x.length;k++)s+=(x[k]-y[k])**2;return Math.sqrt(s);};
 for(let i=0;i<I;i++)for(let j=0;j<J;j++){const d=c(i,j);let m=i+j?1e18:0,t=0;const sil=G[i].z===9;
  if(i&&j&&C[(i-1)*J+j-1]<m){m=C[(i-1)*J+j-1];t=0;}if(i&&C[(i-1)*J+j]+(sil?0:d*.35+4)<m){m=C[(i-1)*J+j]+(sil?0:d*.35+4);t=1;}if(j&&C[i*J+j-1]+(sil?0:d*.35+4)<m){m=C[i*J+j-1]+(sil?0:d*.35+4);t=2;}
  C[i*J+j]=m+d;T[i*J+j]=t;}
 const lo=new Int32Array(I).fill(1e9),hi=new Int32Array(I).fill(-1);let i=I-1,j=J-1;for(;;){lo[i]=Math.min(lo[i],j);hi[i]=Math.max(hi[i],j);if(!i&&!j)break;const t=T[i*J+j];if(t===0){i--;j--;}else if(t===1)i--;else j--;}
 // 경계: 프레임 i의 시작 시각
 const st=k=>k>=I?J:k===0?0:(hi[k-1]+lo[k]+1)/2;
 const rec=[];sy.forEach((o,si)=>{if(o.t!=='syl')return;const id=G.map((g,k)=>g.si===si&&g.z!==9?k:-1).filter(k=>k>=0);if(!id.length)return;const a=id[0],b=id[id.length-1]+1;
  const zs=[0,1,2].map(z=>id.filter(k=>G[k].z===z)),d=zs.map(v=>v.length?st(v[v.length-1]+1)-st(v[0]):0),ed=zs.map(v=>v.length);
  let pa=0;for(let k=b;k<I&&G[k].z===9;k++)pa=st(k+1)-st(b);
  const s=Math.round(st(a)),e=Math.max(s+1,Math.round(st(b))),V=N.slice(s,e);
  const vs=Math.round(st(zs[1][0]??a)),ve=Math.max(vs+1,Math.round(st((zs[1][zs[1].length-1]??b-1)+1)));let ev=0;for(let k=vs;k<ve;k++)ev=Math.max(ev,N[k]?N[k].e:0);
  rec.push({s,e,d,ed,pa,vs,ve,ev:10*Math.log10(ev+1e-12),cost:0,u:{cho:o.u.cho,ji:o.u.ji,coda:o.u.coda||'',linked:!!o.u.linked},w:o.w,ph:o.ph,si,lat:Math.floor(o.id/168)});});
 out.push({q,text:L[q],cost:C[I*J-1]/(I+J),f0:N.map(x=>Math.round(x.f0*10)/10),e:N.map(x=>+(10*Math.log10(x.e+1e-12)).toFixed(1)),rec,ends:sy.filter(o=>o.end).map(o=>[o.ph,L[q][o.ci]||'.'])});
}
fs.writeFileSync(D+(process.argv[3]||'al')+w+'.json',JSON.stringify(out));
