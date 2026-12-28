// 말하는 오케스트라 화면: 불러오기, 총보 그리기, 재생, MP3
{
  const $ = id => document.getElementById(id), {INST, SR} = ORCH;
  const input = $('text'), btn = $('play'), btnLabel = btn.querySelector('span'), btnPath = btn.querySelector('path'), canvas = $('score'), stage = $('stage'), g = canvas.getContext('2d');
  const MAXLEN = 300, LEAD = 0.25;
  const hall = typeof THREE !== 'undefined' && typeof Stage3D !== 'undefined' && Stage3D.init($('hall3d')); if (!hall) document.body.classList.add('flat');
  let ready = false, playing = false, preparing = false, actx = null, src = null, startAt = 0, perf = null;
  const muted = new Set(); try { localStorage.removeItem('orch-mute'); } catch (e) {}      // 쉬는 악기는 저장하지 않는다: 새로 열면 늘 모두 연주

  function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2500); }
  function setBtn(s, label) {
    btn.disabled = s === 'load'; btn.classList.toggle('wait', s === 'load' || s === 'prep');
    btnLabel.textContent = label || {prep: '준비 중', play: '재생', stop: '정지'}[s];
    btnPath.setAttribute('d', s === 'stop' ? 'M2 2h10v10H2z' : s === 'play' ? 'M2 1l11 6-11 6z' : 'M7 1a6 6 0 1 0 6 6h-2a4 4 0 1 1-4-4z');
  }

  // ======================= 계산 (웹 워커, 안 되면 이 화면에서) =======================
  let worker = null, seq = 0; const waiting = new Map(); let keep = null;
  try {
    worker = new Worker('engine.js');
    worker.onmessage = e => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (w) e.data.err ? w.rej(new Error(e.data.err)) : w.res(e.data.r); };
    worker.onerror = () => { worker = null; if (keep) { ORCH.loadDB(keep.db); ORCH.setInstruments(keep.meta, keep.pcm); ORCH.setProsody(keep.net); } for (const w of waiting.values()) runHere(w.job).then(w.res, w.rej); waiting.clear(); };
  } catch (e) { worker = null; }
  const runHere = job => new Promise((res, rej) => setTimeout(() => { try { res(ORCH.run(job.text, job.mute)); } catch (e) { rej(e); } }, 30));
  const run = job => !worker ? runHere(job) : new Promise((res, rej) => { const id = ++seq; waiting.set(id, {res, rej, job}); worker.postMessage({id, ...job}); });
  const textNow = () => input.value.trim() || '안녕하세요', keyNow = () => [...muted].sort().join() + '|' + textNow();
  let inflight = null;
  function request() {
    const key = keyNow();
    if (perf && perf.key === key) return Promise.resolve(perf);
    if (inflight) return inflight.key === key ? inflight.p : inflight.p.catch(() => {}).then(request);
    const text = textNow(), p = run({text, mute: [...muted]}).then(r => {
      inflight = null; r.key = key; r.words = lyric(r.ci, text);
      if (key === keyNow()) { perf = r; if (hall) Stage3D.setPerf(r); if (!playing) draw(0); } return r;
    }, e => { inflight = null; throw e; });
    inflight = {key, p}; return p;
  }
  function lyric(ci, text) {                                  // 글자마다 처음 소리 나는 시각
    const ch = [...text], out = []; let last = -1;
    ci.forEach((c, t) => { if (c >= 0 && c !== last) { out.push({c: ch[c], t: t * 0.01, e: 0}); last = c; } if (c >= 0) out[out.length - 1].e = t * 0.01 + 0.01; }); return out;
  }

  // ======================= 불러오기 =======================
  async function bytes(url, on) {
    const r = await fetch(url); if (!r.ok) throw new Error(url); const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) { const {done, value} = await rd.read(); if (done) break; parts.push(value); n += value.length; on(value.length); }
    const u = new Uint8Array(n); let o = 0; for (const p of parts) { u.set(p, o); o += p.length; } return u;
  }
  async function loadAll() {
    const TOTAL = 16485615; let got = 0; const on = n => { got += n; setBtn('load', Math.min(99, Math.round(100 * got / TOTAL)) + '%'); };
    setBtn('load', '0%');
    try {
      const [meta, net] = await Promise.all(['inst/instruments.json', 'prosody.json'].map(async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); })), ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, SR, SR), pcm = {};
      const db = (async () => {
        const bin = atob(new TextDecoder().decode(await bytes('korean_syllables2.b64.txt', on)).trim()), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      })();
      await Promise.all([...new Set(INST.map(I => I.src || I.id))].map(async id => { const u = await bytes('inst/' + id + '.mp3', on); pcm[id] = (await new Promise((a, b) => { const p = ctx.decodeAudioData(u.buffer, a, b); if (p && p.then) p.then(a, b); })).getChannelData(0).slice(); }));
      keep = {db: await db, meta, pcm, net};
      if (worker) { worker.postMessage({type: 'db', buf: keep.db}); worker.postMessage({type: 'inst', meta, pcm}); worker.postMessage({type: 'prosody', net}); } else { ORCH.loadDB(keep.db); ORCH.setInstruments(meta, pcm); ORCH.setProsody(net); }
      ready = true; setBtn('play'); $('dl').disabled = false; request().catch(() => {});
    } catch (e) { setBtn('load', '실패'); btn.classList.remove('wait'); toast('악기 소리를 불러오지 못했어요. 새로고침해 주세요.'); }
  }

  // ======================= 총보 =======================
  let W = 0, H = 0, C = {};
  const FAM = INST.reduce((L, I, i) => { if (!i || INST[i - 1].fam !== I.fam) L.push([i, i + 1]); else L[L.length - 1][1] = i + 1; return L; }, []), PADT = 8, PADB = hall ? 28 : 54, HUE = {wood: ['#0f8f7e', '#35b7a4'], brass: ['#2c60d6', '#7ba6ff'], perc: ['#8c49d1', '#c79bf2'], string: ['#c63a1c', '#ff7657']};   // 음표 색 = 연주자 색 (밝은 화면, 어두운 화면)
  const colors = () => { const p = document.createElement('i'); stage.append(p); for (const k of ['paper', 'ink', 'soft', 'line', 'hit', 'field']) { p.style.color = `var(--${k})`; C[k] = getComputedStyle(p).color; } p.remove(); C.dark = getComputedStyle(document.documentElement).colorScheme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches); if (hall) Stage3D.theme(C.dark); };
  function resize() { const d = Math.min(3, devicePixelRatio || 1); W = stage.clientWidth; H = stage.clientHeight; canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); colors(); }
  const levels = new Float32Array(INST.length);
  function draw(now) {
    if (!W) return;
    const rh = (H - PADT - PADB) / INST.length, gap = Math.min(6, rh / 7.5), pps = Math.max(120, Math.min(230, W * 0.28)), x0 = Math.round(Math.max(38, W * 0.16)), X = t => x0 + (t - now) * pps;
    const gap2 = hall ? Math.max(2.6, Math.min(4.2, rh * 0.5)) : gap;
    g.clearRect(0, 0, W, H); g.lineWidth = 1; g.strokeStyle = C.line; g.beginPath();
    if (hall) FAM.slice(1).forEach(([a]) => { const y = Math.round(PADT + rh * a) + 0.5; g.moveTo(0, y); g.lineTo(W, y); });
    else INST.forEach((I, i) => { const c = PADT + rh * (i + 0.5); for (let l = -2; l <= 2; l++) { const y = Math.round(c + l * gap) + 0.5; g.moveTo(6, y); g.lineTo(W, y); } }); g.stroke();
    g.strokeStyle = C.ink; if (!hall) for (const [a, b] of FAM) { const y0 = PADT + rh * (a + 0.5) - 2 * gap, y1 = PADT + rh * (b - 0.5) + 2 * gap; g.lineWidth = 4; g.beginPath(); g.moveTo(3, y0); g.lineTo(3, y1); g.stroke(); g.lineWidth = 1; g.beginPath(); g.moveTo(8.5, y0); g.lineTo(8.5, y1); g.stroke(); }
    levels.fill(0);
    if (perf) {
      g.save(); g.beginPath(); g.rect(10, 0, W, H); g.clip();
      const t0 = now - x0 / pps - 1.5, t1 = now + (W - x0) / pps;
      for (const n of perf.notes) {
        if (n.t > t1) break; if (n.t + n.d < t0) continue;
        const I = INST[n.i], c = PADT + rh * (n.i + 0.5), y = c + (0.5 - (n.m - I.lo) / (I.hi - I.lo)) * (hall ? rh * 0.8 : Math.min(rh * 0.86, gap * 7)), x = X(n.t), x2 = X(n.t + n.d), live = playing && now >= n.t && now < n.t + n.d;
        if (live) levels[n.i] = Math.max(levels[n.i], n.pl ? n.v * Math.max(0, 1 - (now - n.t) * 3) : n.v);
        g.strokeStyle = g.fillStyle = live ? C.hit : hall ? HUE[I.fam][+C.dark] : C.ink; const r = gap2 * (0.5 + 0.42 * n.v);
        if (n.air) { g.lineWidth = 1.3; g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); for (let q = x + r + 2; q < x2; q += 4) { g.moveTo(q, y - 1); g.lineTo(q + 2, y + 1); } g.stroke(); continue; }
        g.beginPath(); g.ellipse(x + r, y, r * 1.25, r * 0.92, -0.35, 0, 7); g.fill();
        if (!n.pl) { g.globalAlpha = live ? 0.9 : 0.42; g.lineWidth = 0.8 + 2.4 * n.v; g.beginPath(); g.moveTo(x + r, y); g.lineTo(Math.max(x + r, x2 - 1), y); g.stroke(); g.globalAlpha = 1; }
        else { g.lineWidth = 1; g.beginPath(); g.moveTo(x + r * 2.1, y); g.lineTo(x + r * 2.1, y - gap * 2.4); g.stroke(); }
      }
      g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      const fs = W < 560 ? 18 : 23; for (const w of perf.words) { const x = X(w.t); if (x < -30 || x > W) continue; const on = playing && now >= w.t && now < w.e; g.font = `400 ${on ? fs + 2 : fs}px "Gowun Dodum","IBM Plex Sans KR",sans-serif`; g.fillStyle = on ? C.hit : C.ink; g.fillText(w.c, x, H - PADB + (hall ? 20 : 18)); }
      g.restore();
    }
    g.strokeStyle = C.hit; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x0, PADT); g.lineTo(x0, H - PADB - 6); g.stroke();
    bars.forEach((b, i) => { b.style.transform = `scaleX(${levels[TAGS[i].i].toFixed(3)})`; });
  }
  // 무대에서는 연주자마다 이름표 하나, 총보만 보일 때는 파트마다 하나
  const TAGS = INST.flatMap((I, i) => Array.from({length: hall && I.fam === 'string' ? I.voices || 1 : 1}, (_, n) => ({I, i, n})));
  $('names').innerHTML = TAGS.map(({I, n}) => `<button type="button" data-id="${I.id}" data-n="${n}"${n ? ' tabindex="-1" aria-hidden="true"' : ''}><i></i><span>${I.ko}</span></button>`).join('');
  const bars = [...document.querySelectorAll('#names i')], nameBtns = [...document.querySelectorAll('#names button')];
  // 악기 메뉴: 체크하면 연주하고 풀면 쉰다. 맨 위 칸은 한꺼번에
  const FAMKO = {wood: '목관', brass: '금관', perc: '타악기와 건반', string: '현악기'}, box = f => `<fieldset data-fam="${f}" aria-label="${FAMKO[f]}">${INST.filter(I => I.fam === f).map(I => `<label><input type="checkbox" value="${I.id}" checked>${I.ko}</label>`).join('')}</fieldset>`;
  $('parts').innerHTML = `<label class="whole"><input type="checkbox" checked>모든 악기</label><div>${box('wood')}${box('string')}</div><div>${box('brass')}${box('perc')}</div>`;
  const whole = $('parts').querySelector('.whole input'), boxes = [...$('parts').querySelectorAll('fieldset input')];
  const silent = () => muted.size === INST.length;
  const showMute = () => {
    boxes.forEach(b => { b.checked = !muted.has(b.value); }); whole.checked = !muted.size; whole.indeterminate = muted.size > 0 && !silent();
    $('menu').firstElementChild.textContent = muted.size ? `악기 ${INST.length - muted.size}/${INST.length}` : '악기';
    nameBtns.forEach(b => { const off = muted.has(b.dataset.id); b.setAttribute('aria-pressed', String(!off)); b.title = off ? '눌러서 다시 넣기' : '눌러서 쉬게 하기'; });
  };
  const openMenu = on => { $('parts').hidden = !on; $('menu').setAttribute('aria-expanded', String(on)); };
  $('menu').addEventListener('click', () => openMenu($('parts').hidden));
  $('parts').addEventListener('change', e => { const b = e.target; if (b === whole) { muted.clear(); if (!b.checked) INST.forEach(I => muted.add(I.id)); } else if (b.checked) muted.delete(b.value); else muted.add(b.value); remute(); });
  // 메뉴 밖을 누르면 닫는다. 무대를 눌렀을 때는 닫기만 하고 연주자는 건드리지 않는다
  document.addEventListener('click', e => { if ($('parts').hidden || e.target.closest('#parts,#menu')) return; openMenu(false); if (e.target.closest('#hall')) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('parts').hidden) { openMenu(false); $('menu').focus(); } });
  function toggle(id) {
    if (muted.has(id)) muted.delete(id); else muted.add(id);
    const ko = INST.find(I => I.id === id).ko; toast(muted.has(id) ? ko + ' 쉼 · 다시 누르면 연주해요' : ko + ' 다시 연주해요'); remute();
  }
  $('names').addEventListener('click', e => { const b = e.target.closest('button'); if (b) toggle(b.dataset.id); });
  if (hall) {
    Stage3D.setMuted(muted); const at = e => { const r = $('hall3d').getBoundingClientRect(); return Stage3D.pick(e.clientX - r.left, e.clientY - r.top); };
    $('hall3d').addEventListener('click', e => { const id = at(e); if (id) toggle(id); });
    // 무대를 끌면 시점이 돌아간다. 끌고 난 뒤의 클릭은 연주자를 누른 것으로 치지 않는다
    let drag = null, moved = false, due = 0; const box = $('hall'), show = () => { due = 0; placeNames(); if (!playing) Stage3D.frame(0, false); };
    box.addEventListener('pointerdown', e => { if (e.button || !e.isPrimary || !$('parts').hidden) return; drag = {x: e.clientX, y: e.clientY}; moved = false; });
    addEventListener('pointermove', e => { if (!drag || !e.isPrimary) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!moved && Math.hypot(dx, dy) < 6) return; moved = true; box.classList.add('drag'); drag = {x: e.clientX, y: e.clientY}; Stage3D.turn(dx, dy); if (!due) due = requestAnimationFrame(show); });
    const drop = () => { drag = null; box.classList.remove('drag'); }; addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
    box.addEventListener('click', e => { if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); } }, true); $('hall3d').addEventListener('pointermove', e => { if (e.pointerType === 'mouse') $('hall3d').style.cursor = !drag && at(e) ? 'pointer' : ''; });
  }
  // 이름표는 머리 바로 위에 띄운다. 서로 닿으면 제자리에서 조금만 비키고, 뒷사람 얼굴은 되도록 가리지 않는다
  const NUDGE = []; for (let dy = -16; dy <= 18; dy += 2) for (let dx = -30; dx <= 30; dx += 2) NUDGE.push([dx, dy, Math.hypot(dx, dy * 1.3)]); NUDGE.sort((a, b) => a[2] - b[2]);
  function placeNames() {
    if (!hall) return; const w = $('hall').clientWidth, h = $('hall').clientHeight, foot = document.querySelector('footer'), fixed = {x: w - foot.offsetWidth, y: h - foot.offsetHeight, w: foot.offsetWidth, h: foot.offsetHeight}, faces = Stage3D.faces();
    const T = Stage3D.spots().sort((a, b) => b.y - a.y).map(s => { const b = nameBtns.find(b => b.dataset.id === s.id && +b.dataset.n === s.n); return {s, b, w: b.offsetWidth, h: b.offsetHeight, x: null, y: 0}; });
    for (let pass = 0; pass < 4; pass++) for (const t of T) {
      let bc = 1e9, best = null;
      for (const [dx, dy, d] of NUDGE) {
        if (d >= bc) break; const x = Math.max(2, Math.min(w - t.w - 2, t.s.x - t.w / 2 + dx)), y = Math.max(2, Math.min(h - t.h - 2, t.s.y - t.h - 1 + dy)); let c = d;
        for (const o of [fixed, ...T]) { if (o === t || o.x === null) continue; const ox = Math.min(x + t.w, o.x + o.w) - Math.max(x, o.x) + 1, oy = Math.min(y + t.h, o.y + o.h) - Math.max(y, o.y) + 1; if (ox > 0 && oy > 0) c += 60 + ox * oy; }
        if (c < bc) for (const f of faces) { const ox = Math.min(x + t.w, f.x + f.r * 0.6) - Math.max(x, f.x - f.r * 0.6), oy = Math.min(y + t.h, f.y + f.r * 0.35) - Math.max(y, f.y - f.r * 0.35); if (ox > 0 && oy > 0) c += 40 * ox * oy / (f.r * f.r); }
        if (c < bc) { bc = c; best = [x, y]; }
      }
      [t.x, t.y] = best;
    }
    for (const t of T) t.b.style.translate = `${Math.round(t.x)}px ${Math.round(t.y)}px`;
  }
  let later; const remute = () => { showMute(); if (playing || preparing) stop(); clearTimeout(later); later = setTimeout(() => { if (ready && !silent()) request().catch(() => {}); }, 300); };

  // ======================= 재생 =======================
  function stop() { if (src) { src.onended = null; try { src.stop(); } catch (e) {} src = null; } playing = preparing = false; setBtn('play'); draw(0); }
  async function play() {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); if (!ready) return; if (silent()) { toast('악기를 하나 이상 켜 주세요'); return; }
    preparing = true; setBtn('prep'); let r;
    try { r = await request(); while (r.key !== keyNow()) r = await request(); } catch (e) { preparing = false; setBtn('play'); toast('연주를 만들지 못했어요'); return; }
    if (!preparing) return; preparing = false; if (!r.notes.length) { setBtn('play'); toast('읽을 글자가 없어요'); return; }
    const buf = actx.createBuffer(2, r.audio[0].length, SR); r.audio.forEach((a, c) => buf.getChannelData(c).set(a)); src = actx.createBufferSource(); src.buffer = buf; src.connect(actx.destination);
    startAt = actx.currentTime + LEAD; src.start(startAt); src.onended = stop; playing = true; setBtn('stop'); requestAnimationFrame(loop);
  }
  function loop() { if (!playing) return; const now = actx.currentTime - startAt - (actx.outputLatency || 0); draw(now); if (hall) Stage3D.frame(now, true); requestAnimationFrame(loop); }
  // 연주하지 않을 때: 숨 쉬고 눈 깜빡이는 정도만 (초당 20번)
  if (hall) setInterval(() => { if (!playing && !document.hidden) Stage3D.frame(0, false); }, 50);

  // ======================= MP3 내보내기 =======================
  // 연주에 쓰는 소리(r.audio, 44.1kHz 좌우 입체음)를 그대로 LAME(lamejs, LGPL)로 192kbps MP3로 만든다. 인코더는 처음 누를 때만 불러옴.
  const dlBtn = document.getElementById('dl');
  let lameP = null, dlBusy = false;
  const loadLame = () => lameP || (lameP = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'lame.min.js';
    s.onload = () => window.lamejs ? ok(window.lamejs) : no(new Error('lame'));
    s.onerror = () => { lameP = null; s.remove(); no(new Error('lame')); };
    document.head.appendChild(s);
  }));
  const dlCapP = (window.claude && typeof window.claude.use === 'function') ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : Promise.resolve(null);
  function encodeMp3(lame, chs) {
    const enc = new lame.Mp3Encoder(2, SR, 192), out = [], B = 1152, N = chs[0].length;
    const push = m => { if (m.length) out.push(new Uint8Array(m.buffer.slice(m.byteOffset, m.byteOffset + m.byteLength))); };
    for (let i = 0; i < N; i += B) {
      const n = Math.min(B, N - i), [l, r] = chs.map(x => { const b = new Int16Array(n); for (let k = 0; k < n; k++) { const v = Math.max(-1, Math.min(1, x[i + k])); b[k] = v < 0 ? v * 32768 : v * 32767; } return b; });
      push(enc.encodeBuffer(l, r));
    }
    push(enc.flush());
    return new Blob(out, {type: 'audio/mpeg'});
  }
  // 저장 창이 .mp3를 받지 않는 곳에서는 MP3 하나를 압축 없이 zip에 담아 저장
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function zipOne(name, data) {
    const nm = new TextEncoder().encode(name), d = new Date();
    let c = 0xFFFFFFFF; for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 255] ^ (c >>> 8); c = (c ^ 0xFFFFFFFF) >>> 0;
    const tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const head = (sig, central) => {
      const h = new DataView(new ArrayBuffer((central ? 46 : 30) + nm.length)); let o = 0;
      const u32 = v => { h.setUint32(o, v, true); o += 4; }, u16 = v => { h.setUint16(o, v, true); o += 2; };
      u32(sig); if (central) u16(20); u16(20); u16(0x0800); u16(0); u16(tm); u16(dt); u32(c); u32(data.length); u32(data.length); u16(nm.length); u16(0);
      if (central) { u16(0); u16(0); u16(0); u32(0); u32(0); }
      new Uint8Array(h.buffer).set(nm, o); return new Uint8Array(h.buffer);
    };
    const lh = head(0x04034b50, false), ch = head(0x02014b50, true), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
    end.setUint32(12, ch.length, true); end.setUint32(16, lh.length + data.length, true);
    return new Blob([lh, data, ch, end.buffer], {type: 'application/zip'});
  }
  async function saveMp3(blob, name) {
    const d = await dlCapP;
    if (d) {
      try { await d.save({filename: name + '.mp3', data: blob}); return 'mp3'; }
      catch (e) {
        if (!e || (e.code !== 'rejected_extension' && e.code !== 'extension_not_enabled')) throw e;
        await d.save({filename: name + '.zip', data: zipOne(name + '.mp3', new Uint8Array(await blob.arrayBuffer()))}); return 'zip';
      }
    }
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = name + '.mp3'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000); return 'mp3';
  }
  const fileSafe = s => s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24).replace(/^[_.]+|[_.]+$/g, '');
  dlBtn.addEventListener('click', async () => {
    if (!ready || dlBusy) return;
    if (silent()) { toast('악기를 하나 이상 켜 주세요'); return; }
    
    dlBusy = true; dlBtn.classList.add('wait'); dlBtn.setAttribute('aria-busy', 'true');
    try {
      const lp = loadLame();
      let r = await request(); while (r.key !== keyNow()) r = await request();
      if (!r.audio || !r.audio[0].length || (r.notes && !r.notes.length)) { toast('내보낼 소리가 없어요'); return; }
      const lame = await lp;
      await new Promise(res => setTimeout(res, 30));                          // 도는 표시가 먼저 보이게
      const how = await saveMp3(encodeMp3(lame, r.audio), '말하는오케스트라_' + (fileSafe(textNow()) || '소리'));
      toast(how === 'zip' ? 'MP3를 zip에 담아 저장했어요' : 'MP3로 저장했어요');
    } catch (e) {
      toast(e && e.code === 'declined' ? '저장을 취소했어요' : e && e.code === 'rate_limited' ? '잠시 뒤 다시 눌러 주세요' : 'MP3로 저장하지 못했어요');
    } finally { dlBusy = false; dlBtn.classList.remove('wait'); dlBtn.removeAttribute('aria-busy'); }
  });

  // ======================= 입력 =======================
  function sizeUp() { const n = [...input.value].length; $('count').textContent = n + '/' + MAXLEN; $('count').classList.toggle('full', n >= MAXLEN); input.style.height = '52px'; input.style.height = Math.min(104, Math.max(52, input.scrollHeight)) + 'px'; }
  let deb; input.addEventListener('input', () => { sizeUp(); if (playing || preparing) stop(); clearTimeout(deb); deb = setTimeout(() => { if (ready && !silent()) request().catch(() => {}); }, 350); });
  $('form').addEventListener('submit', e => { e.preventDefault(); if (playing || preparing) stop(); else play(); });
  const ro = new ResizeObserver(() => { sizeUp(); resize(); if (!playing) draw(0); if (hall) { Stage3D.resize(); placeNames(); if (!playing) Stage3D.frame(0, false); } }); ro.observe(stage); ro.observe($('hall'));
  const recolor = () => { colors(); if (!playing) draw(0); };
  new MutationObserver(recolor).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']}); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolor);
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { if (!playing) draw(0); });      // 처음 쓰는 글자의 글꼴이 늦게 오면 다시 그린다
  if (document.fonts) document.fonts.ready.then(() => { placeNames(); if (!playing) draw(0); });
  showMute(); sizeUp(); loadAll();
}
