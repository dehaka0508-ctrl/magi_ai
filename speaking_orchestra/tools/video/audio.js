// 장면마다 그 인원만으로 편곡해 소리(f32 스테레오)와 악보(json)를 만든다.  node audio.js <출력 폴더> <풀어 둔 악기 소리 폴더>  (폴더에 voice.py가 만든 v0.json…이 있으면 그 목소리로)
const fs = require('fs'), path = require('path'), zlib = require('zlib'), R = path.join(__dirname, '../../'), O = require(R + 'engine.js'), {SCENES} = require('./scenes.js'), [out, inst] = process.argv.slice(2);
const meta = JSON.parse(fs.readFileSync(path.join(inst, 'instruments.json'))), pcm = {}; for (const k in meta) { const b = fs.readFileSync(path.join(inst, k + '.f32')); pcm[k] = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
const raw = zlib.gunzipSync(Buffer.from(fs.readFileSync(R + 'korean_syllables2.b64.txt', 'utf8').trim(), 'base64')); O.loadDB(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)); O.setInstruments(meta, pcm); O.setProsody(JSON.parse(fs.readFileSync(R + 'prosody.json')));
O.OPT.tempo = +process.env.TEMPO || 1.7; O.OPT.hall = 0.2; O.OPT.lift = +process.env.LIFT || 1; O.OPT.stroke = +process.env.STROKE || O.OPT.stroke;
SCENES.forEach((S, i) => {
  O.OPT.cast = S.cast; const text = S.lines.join('\n'), vf = `${out}/v${i}.json`, p = O.perform(text, fs.existsSync(vf) ? JSON.parse(fs.readFileSync(vf)) : null), a = p.render(), b = new Float32Array(a[0].length * 2); for (let j = 0; j < a[0].length; j++) { b[2 * j] = a[0][j]; b[2 * j + 1] = a[1][j]; } fs.writeFileSync(`${out}/s${i}.f32`, Buffer.from(b.buffer));
  const chars = [...text].map(() => null), words = []; let last = -1; p.ci.forEach((c, t) => { if (c < 0) return; if (c !== last) { words.push({c: text[c], t: t / 100, e: 0}); if (chars[c] === null) chars[c] = t / 100; last = c; } words[words.length - 1].e = t / 100 + 0.01; });
  const end = words[words.length - 1].e, dur = Math.round((S.lead + end + S.tail) * 30) / 30, used = new Set(p.notes.map(n => n.i * 9 + n.v)); fs.writeFileSync(`${out}/s${i}.json`, JSON.stringify({notes: O.forView(p), words, chars, end, dur}));
  console.log(S.label, '실제로 연주한 사람', used.size, '음', p.notes.length, '말', end.toFixed(1) + '초', '장면', dur.toFixed(1) + '초');
});
