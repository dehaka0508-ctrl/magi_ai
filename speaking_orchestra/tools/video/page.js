// 촬영장: 실제 무대(stage.js)를 정해진 시각으로 돌리고, 그 위에 자막을 얹어 한 장씩 내보낸다
window.Shoot = (() => {
  const FPS = 30; let S, P, X, out, g, clock = 0, seed = 1, T = 0, f = 0; const V = (x, y, z) => new THREE.Vector3(x, y, z);
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const real = performance.now.bind(performance); performance.now = () => clock * 1000;
  const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }, lerp = (a, b, t) => a + (b - a) * t;
  const lineOf = ([id, v]) => ORCH.INST.find(I => I.id === id).fam === 'string' ? id + v : id;
  // ---- 공연장: R석 장면에서만 보이는 무대 앞턱, 객석과 관객, 옆벽, 발코니 난간
  function buildHall() {
    const G = new THREE.Group(), M = (c, r, o) => new THREE.MeshStandardMaterial({color: c, roughness: r === undefined ? 0.8 : r, envMapIntensity: 0.25, ...o}), add = (geo, m, x, y, z, ry, rx) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx || 0, ry || 0, 0); o.receiveShadow = true; G.add(o); return o; };
    const lip = new THREE.Shape(); lip.moveTo(-16, 15); lip.lineTo(-16, -2); lip.quadraticCurveTo(0, -7.4, 16, -2); lip.lineTo(16, 15); add(new THREE.ExtrudeGeometry(lip, {depth: 1.35, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 48}).rotateX(-Math.PI / 2), M('#a8652f', 0.45), 0, -1.7, 0);
    add(new THREE.PlaneGeometry(80, 60).rotateX(-Math.PI / 2), M('#3a1d12'), 0, -1.75, 26);
    // 객석: 무대를 향해 휘어진 줄, 뒤로 갈수록 조금씩 높다
    const seat = new THREE.InstancedMesh(new THREE.BoxGeometry(0.98, 1.15, 0.2), M('#8d2219', 0.9), 900), head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4, 18, 14), M('#ffffff', 0.7), 900), torso = new THREE.InstancedMesh(new THREE.SphereGeometry(0.46, 14, 10), M('#ffffff', 0.8), 900), m = new THREE.Matrix4(), q = new THREE.Quaternion(), HAIR = ['#3a2115', '#1e1a1e', '#7c3a1a', '#c08a3e', '#9a8f80'], CLOTH = ['#2b3350', '#3c2a2a', '#24403a', '#4a3350', '#5b4a33']; let n = 0, k = 0, r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647;
    for (let row = 0; row < 14; row++) { const R = 26 - row * 0 + row * 1.55, z0 = -18.6, cnt = Math.floor(19 + row * 0.8), y = -1.2 + row * 0.22; for (let i = -cnt; i <= cnt; i++) { const a = i * 1.1 / R, x = Math.sin(a) * R, z = z0 + Math.cos(a) * R; if (Math.abs(x) > 14.6 || Math.abs(Math.abs(a) - 0.2) < 0.022) continue; q.setFromAxisAngle(V(0, 1, 0), a); m.compose(V(x, y, z), q, V(1, 1, 1)); if (n >= 900) break; seat.setMatrixAt(n++, m);
      if (rnd() < 0.93) { const t = rnd() * 0.06; m.compose(V(x * 0.985, y + 0.98 + t, z - 0.42), q, V(1, 1.02, 1)); head.setMatrixAt(k, m); head.setColorAt(k, new THREE.Color(HAIR[Math.floor(rnd() * 5)])); m.compose(V(x * 0.985, y + 0.38, z - 0.42), q, V(1, 1, 0.7)); torso.setMatrixAt(k, m); torso.setColorAt(k++, new THREE.Color(CLOTH[Math.floor(rnd() * 5)])); } } }
    seat.count = n; head.count = torso.count = k; for (const o of [seat, head, torso]) { o.frustumCulled = false; o.receiveShadow = true; G.add(o); }
    // 옆벽: 나무 널과 벽등, 양쪽 발코니
    const w1 = M('#6b3a1a', 0.6), w2 = M('#7d4722', 0.6), lamp = new THREE.MeshBasicMaterial({color: '#ffd89a'}), rail = M('#8a5227', 0.5), gold = M('#d9a441', 0.35, {metalness: 0.5, envMapIntensity: 1});
    for (const s of [-1, 1]) for (let i = 0; i < 16; i++) { const z = -6 + i * 2.2; add(new THREE.BoxGeometry(i % 2 ? 0.5 : 0.3, 18, 2.16), i % 2 ? w1 : w2, s * 16.2, 6.5, z); if (i % 3 === 1) add(new THREE.BoxGeometry(0.16, 0.9, 0.3), lamp, s * 15.8, 5, z); }
    for (const s of [-1, 1]) { add(new THREE.BoxGeometry(2.4, 0.9, 30), rail, s * 15, 7.4, 11); add(new THREE.BoxGeometry(0.12, 0.1, 30), gold, s * 13.8, 7.9, 11); }
    // 뒷벽 파이프오르간: 가운데와 양 끝이 높은 다섯 무리
    const pipe = M('#d8b06a', 0.3, {metalness: 0.65, envMapIntensity: 1.1}), wood = M('#4a2411', 0.6); for (let i = -22; i <= 22; i++) { const a = i * 0.031, u = Math.abs(((i + 22) % 9) - 4) / 4, tall = 2.6 + 1.7 * (1 - u) * (Math.abs(i) < 5 ? 1.25 : 1) + Math.abs(i) * 0.03, R = 13.7; add(new THREE.CylinderGeometry(0.17, 0.17, tall, 14), pipe, Math.sin(a) * R, 4.75 + tall / 2, -Math.cos(a) * R); add(new THREE.ConeGeometry(0.17, 0.5, 14), pipe, Math.sin(a) * R, 4.5, -Math.cos(a) * R, 0, Math.PI); }
    for (let i = -8; i <= 8; i++) { const a = i * 0.088; add(new THREE.BoxGeometry(1.26, 0.8, 0.7), wood, Math.sin(a) * 13.7, 4.05, -Math.cos(a) * 13.7, -a); }
    G.visible = false; X.scene.add(G); return G;
  }
  let hallSet, spot; const tall = () => out.height > out.width;
  function init(w, h) {
    document.body.innerHTML = '<canvas id="c"></canvas>'; out = document.createElement('canvas'); out.width = w; out.height = h; g = out.getContext('2d'); const c = document.getElementById('c'), box = document.body; Object.defineProperty(box, 'clientWidth', {value: w}); Object.defineProperty(box, 'clientHeight', {value: h});
    Stage3D.init(c); Stage3D.resize(); Stage3D.theme(true); X = Stage3D.set(); X.sun.shadow.mapSize.setScalar(4096); hallSet = buildHall();
    spot = new THREE.SpotLight('#ffe2b0', 0, 60, 0.5, 0.8, 0); X.scene.add(spot, spot.target);
  }
  // 장면을 연다. perf: {notes, words}, dur: 길이
  function open(i, perf, dur) {
    seed = 1000 + i; clock = 100; T = 0; f = 0; S = SCENES[i]; P = {...perf, dur}; X = Stage3D.set(); const lines = X.players.map(p => p.line), on = new Set(S.cast ? S.cast.map(lineOf) : lines), before = new Set(i && SCENES[i - 1].cast ? SCENES[i - 1].cast.map(lineOf) : []);
    const missing = [...on].filter(l => !lines.includes(l)); if (missing.length) throw new Error('없는 연주자 ' + missing); P.off = new Set(lines.filter(l => !on.has(l))); P.before = new Set(lines.filter(l => !before.has(l))); P.join = lines.filter(l => on.has(l) && !before.has(l)); S.enter = 0.45 + P.join.length * 0.09;
    Stage3D.rest(P.before); Stage3D.setPerf(perf); for (const o of X.conductor.body.children) o.visible = !S.eyes || o === X.conductor.baton || X.conductor.hands.some(h => o === h.h || o === h.a || o === h.c); X.conductor.legs.visible = !S.eyes; if (S.eyes) { X.conductor.root.position.y -= tall() ? 0 : 0.42; X.conductor.root.position.z += tall() ? 1.75 : 0; } X.hall.children[1].visible = !S.hall; hallSet.visible = !!S.hall; X.scene.background = new THREE.Color(S.hall ? '#120a05' : '#1a1005');
    const act = X.players.filter(p => on.has(p.line)), c = act.reduce((a, p) => a.add(p.root.position), V(0, 0, 0)).divideScalar(act.length); spot.target.position.copy(c); spot.position.set(c.x - 2, 16, c.z + 9); spot.angle = [0.34, 0.42, 0.5, 0.6, 0.62][i]; spot.penumbra = 0.9;
    const L = [{spot: 1.7, sun: 0.95, hemi: 0.42}, {spot: 1.6, sun: 1.15, hemi: 0.45}, {spot: 1.4, sun: 1.35, hemi: 0.5}, {spot: 1.2, sun: 1.5, hemi: 0.5}, {spot: 1.8, sun: 1.3, hemi: 0.32}][i]; spot.intensity = L.spot; X.sun.intensity = L.sun; X.hemi.intensity = L.hemi;
  }
  // 한 장 앞으로. draw가 거짓이면 그림은 건너뛰고 움직임만 진행한다
  function step(draw) {
    const t = f / FPS, now = t - S.lead, u = ease(t / P.dur) * 0.35 + (t / P.dur) * 0.65, [a, b] = S[tall() ? 'tall' : 'cam']; clock += 1 / FPS;
    const n = Math.floor((now + S.enter) / 0.09), L = new Set(P.off); P.join.forEach((l, k) => { if (k > n) L.add(l); }); Stage3D.rest(L, true);      // 새 악기가 하나씩 색을 띠며 들어온다
    Stage3D.look({pos: a.pos.map((v, k) => lerp(v, b.pos[k], u)), at: a.at.map((v, k) => lerp(v, b.at[k], u)), fov: lerp(a.fov, b.fov, u), puff: S.puff});
    const rr = X.R.render; if (!draw) X.R.render = () => {}; Stage3D.frame(now, now > -0.6 && now < P.end + 0.5); X.R.render = rr; f++; if (draw) paint(t, now); return f;
  }
  // 자막: 소리 나는 글자까지 밝아진다. 세로 영상은 릴스 단추와 설명에 가리지 않게 위아래를 비운다
  const WIDE = {k: h => h / 1080, dark: [0.68, 1], top: 0.16, line: [160, 66], one: 100, sub: 70, label: [64, 100, 50], title: [150, 530, 58, 640], end: [[140, 510, '말하는 오케스트라'], [58, 620, '문장을 적으면, 악기 소리가 모여 말이 됩니다']], src: ['시 윤동주 「서시」   음원 VSCO 2 CE · Sonatina (CC Sampling+) · 피아노 tonejs-instruments (CC BY 3.0)'], srcAt: [30, 1010]};
  const TALL = {k: (h, w) => w / 1080, dark: [0.6, 0.86], top: 0.22, line: [560, 462], one: 500, sub: 66, label: [72, 300, 58], title: [190, 860, 70, 1000], end: [[124, 830, '말하는 오케스트라'], [58, 960, '문장을 적으면,'], [58, 1040, '악기 소리가 모여 말이 됩니다']], src: ['시 윤동주 「서시」', '음원 VSCO 2 CE · Sonatina (CC Sampling+)', '피아노 tonejs-instruments (CC BY 3.0)'], srcAt: [32, 1330]};
  function paint(t, now) {
    const w = out.width, h = out.height, Z = tall() ? TALL : WIDE, k = Z.k(h, w), lines = tall() && S.tallLines || S.lines, font = s => { g.font = `400 ${s * k}px Gowun`; }; g.globalAlpha = 1; g.shadowBlur = 0; g.drawImage(X.R.domElement, 0, 0, w, h);
    const [d0, d1] = Z.dark, gr = g.createLinearGradient(0, h * d0, 0, h * d1); gr.addColorStop(0, 'rgba(14,7,2,0)'); gr.addColorStop(0.55, 'rgba(14,7,2,.7)'); gr.addColorStop(1, 'rgba(14,7,2,.92)'); g.fillStyle = gr; g.fillRect(0, h * d0, w, h * (1 - d0));
    const g2 = g.createLinearGradient(0, 0, 0, h * Z.top); g2.addColorStop(0, 'rgba(14,7,2,.6)'); g2.addColorStop(1, 'rgba(14,7,2,0)'); g.fillStyle = g2; g.fillRect(0, 0, w, h * Z.top);
    g.textBaseline = 'alphabetic'; g.shadowColor = 'rgba(10,4,0,.75)'; g.shadowBlur = 14 * k; const inn = ease((t - (S.title ? S.lead - 0.9 : 0.1)) / 0.5), end = S.hall ? 1 - ease((now - P.end - 0.9) / 0.7) : 1; let at = 0;
    lines.forEach((ln, i) => { const y = h - (lines.length === 2 ? Z.line[i] : Z.one) * k; font(Z.sub); let x = (w - g.measureText(ln).width) / 2; for (const ch of ln) { const o = P.chars[at++], lit = o === null ? 0 : ease((now - o + 0.04) / 0.12); g.globalAlpha = inn * end * (0.55 + 0.45 * lit); g.fillStyle = lit > 0 ? '#fff3d6' : '#e8d5b4'; g.fillText(ch, x, y); x += g.measureText(ch).width; } at++; });
    g.globalAlpha = inn * end; font(Z.label[2]); g.fillStyle = '#ffdf9a'; g.fillText(S.label, Z.label[0] * k, Z.label[1] * k); g.shadowBlur = 0;
    const mid = (s, size, y, col, a) => { g.globalAlpha = a; font(size); g.fillStyle = col; g.fillText(s, (w - g.measureText(s).width) / 2, y * k); }, veil = a => { g.globalAlpha = a; g.fillStyle = '#120903'; g.fillRect(0, 0, w, h); };
    if (S.title) { const o = ease(t / 0.8), c = 1 - ease((t - 1.9) / 0.6), T = Z.title; veil(1 - o * (0.42 + 0.58 * (1 - c))); mid('서시', T[0], T[1], '#fff3d6', ease((t - 0.3) / 0.6) * c); mid('윤동주', T[2], T[3], '#ffdf9a', ease((t - 0.6) / 0.6) * c); }
    if (S.hall) { const e = now - P.end - 1.1; veil(0.66 * ease(e)); Z.end.forEach(([size, y, s], i) => mid(s, size, y, i ? '#ffdf9a' : '#fff3d6', ease((e - (i ? 0.9 : 0.4)) / 0.7))); Z.src.forEach((s, i) => mid(s, Z.srcAt[0], Z.srcAt[1] + i * 48, '#d9c4a0', ease((e - 1.2) / 0.7))); veil(ease((t - P.dur + 0.7) / 0.6)); }
  }
  return {init, open, step, setRest: s => Stage3D.rest(s), jpg: q => out.toDataURL('image/jpeg', q || 0.95), get out() { return out; }, get f() { return f; }, get S() { return S; }, get P() { return P; }, get X() { return X; }, ease, real};
})();
