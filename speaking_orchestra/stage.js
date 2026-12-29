// 3D 무대: 목각 병정 인형들이 지휘자를 반원으로 둘러싸고, 악보(perf.notes)의 음마다 실제로 긋고 불고 친다.
// 좌표: 지휘자가 원점, 관객(카메라)은 +z 쪽. 연주자 한 명의 좌표는 앞(지휘자 쪽)이 +z, 왼손 쪽이 +x.
const Stage3D = (() => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = x => x * x * (3 - 2 * x);
  const FAMCOL = {wood: '#35b7a4', brass: '#4f86f0', perc: '#b07be6', string: '#ff7657'};
  const WOOD = '#8a3411', DARK = '#1b1715', COPPER = '#d9743a', GOLD = '#ffc53a', SILVER = '#dfe6ee', IVORY = '#fff8ea';
  let R, scene, cam, matte, shiny, sun, hemi, hall, wall, paint, floorMat, wallMat, players = [], conductor, canvas, W = 1, H = 1, wide = null, muted = new Set(), tl = {}, words = [], calm = false;

  // ---------------- 도형: 부품을 색과 함께 하나로 합쳐 그리는 횟수를 줄인다
  const m4 = (p, q, s) => new THREE.Matrix4().compose(p || V(0, 0, 0), q || new THREE.Quaternion(), s || V(1, 1, 1));
  const part = (geo, color, mat, metal) => ({geo, color, mat: mat || m4(), metal});
  const along = (a, b) => m4(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()));
  const rod = (a, b, r1, r2, color, metal, seg) => part(new THREE.CylinderGeometry(r2, r1, a.distanceTo(b), seg || 12), color, along(a, b), metal);
  const ball = (p, r, color, metal, s) => part(new THREE.SphereGeometry(r, r > 0.1 ? 16 : 10, r > 0.1 ? 11 : 7), color, m4(p, null, s), metal);
  const box = (p, x, y, z, color, metal, q) => part(new THREE.BoxGeometry(x, y, z), color, m4(p, q), metal);
  const pipe = (pts, r, color, metal, closed) => part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, !!closed), pts.length * 6, r, 8, !!closed), color, null, metal);
  const bell = (p, dir, len, r0, r1, color) => { const pr = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pr.push(new THREE.Vector2(r0 + (r1 - r0) * Math.pow(t, 3.2), t * len)); } for (let i = 11; i >= 4; i--) { const t = i / 12; pr.push(new THREE.Vector2((r0 + (r1 - r0) * Math.pow(t, 3.2)) * 0.9, t * len)); } return part(new THREE.LatheGeometry(pr, 22), color, m4(p, new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize())), true); };
  function bake(parts) {
    const G = new THREE.Group();
    for (const metal of [false, true, 'paint']) {
      const L = parts.filter(p => (p.metal || false) === metal); if (!L.length) continue; const P = [], N = [], C = [], c = new THREE.Color();
      for (const p of L) { const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone()).applyMatrix4(p.mat); c.set(p.color); P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) C.push(c.r, c.g, c.b); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      const m = new THREE.Mesh(g, metal === 'paint' ? paint : metal ? shiny : matte); m.castShadow = m.receiveShadow = true; G.add(m);
    } return G;
  }

  // ---------------- 악기 (각자의 기준점에서 만들고, 쥐는 자리와 움직임을 함께 돌려준다)
  function fiddleShape(s) { // 허리가 잘록한 울림통
    const h = new THREE.Shape(); h.moveTo(0, 0);
    h.bezierCurveTo(0.2 * s, -0.01 * s, 0.25 * s, 0.14 * s, 0.2 * s, 0.23 * s); h.bezierCurveTo(0.13 * s, 0.28 * s, 0.13 * s, 0.33 * s, 0.17 * s, 0.38 * s); h.bezierCurveTo(0.21 * s, 0.5 * s, 0.12 * s, 0.57 * s, 0, 0.57 * s);
    h.bezierCurveTo(-0.12 * s, 0.57 * s, -0.21 * s, 0.5 * s, -0.17 * s, 0.38 * s); h.bezierCurveTo(-0.13 * s, 0.33 * s, -0.13 * s, 0.28 * s, -0.2 * s, 0.23 * s); h.bezierCurveTo(-0.25 * s, 0.14 * s, -0.2 * s, -0.01 * s, 0, 0); return h;
  }
  function fiddle(s, color, pin) {
    const d = 0.1 * s, g = new THREE.ExtrudeGeometry(fiddleShape(s), {depth: d, bevelEnabled: true, bevelSize: 0.018 * s, bevelThickness: 0.02 * s, bevelSegments: 2, curveSegments: 12}), z = d + 0.02 * s, L = [part(g, color)];
    L.push(rod(V(0, 0.36 * s, z + 0.03 * s), V(0, 1.02 * s, z + 0.02 * s), 0.028 * s, 0.022 * s, DARK), ball(V(0, 1.06 * s, z), 0.045 * s, color), box(V(0, 0.98 * s, z), 0.15 * s, 0.018 * s, 0.018 * s, DARK));
    L.push(box(V(0, 0.24 * s, z + 0.03 * s), 0.1 * s, 0.014 * s, 0.06 * s, '#f0cf96'), box(V(0, 0.09 * s, z + 0.02 * s), 0.05 * s, 0.16 * s, 0.015 * s, DARK), box(V(0, 0.55 * s, z + 0.055 * s), 0.035 * s, 0.86 * s, 0.004 * s, IVORY));
    for (const k of [-1, 1]) L.push(box(V(0.085 * s * k, 0.25 * s, z + 0.002), 0.014 * s, 0.12 * s, 0.006, DARK, false, new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), 0.18 * k)));
    if (pin) L.push(rod(V(0, -pin, d / 2), V(0, 0, d / 2), 0.012, 0.018, SILVER, true)); return bake(L);
  }
  const bowOf = len => bake([rod(V(0, 0, 0.03), V(len, 0, 0.03), 0.014, 0.01, '#7a3412'), box(V(len / 2, 0, 0), len * 0.94, 0.012, 0.006, IVORY), box(V(0.05, 0, 0.015), 0.08, 0.03, 0.04, DARK)]);
  const basis = (y, z) => { y = y.clone().normalize(); const x = y.clone().cross(z).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y))); };
  const keysOn = (a, b, n, r, col) => Array.from({length: n}, (_, i) => ball(a.clone().lerp(b, (i + 1) / (n + 1)).add(V(0, r * 0.5, r * 0.9)), r * 0.62, col, true));

  // kind: bow(긋기) wind(불기) slide(트롬본) pluck(하프) keys(피아노). hands: 악기 좌표에서 [왼손, 오른손]
  const BUILD = {
    violin1: () => bowed(1.0, WOOD, 0), violin2: () => bowed(1.0, '#9a4318', 0), viola: () => bowed(1.16, '#6b260c', 0),
    cello: () => bigBowed(1.42, '#83320f', 0.3, 0.3), bass: () => bigBowed(1.9, '#5a220a', 0.3, 0.62),
    flute: () => pipeOf(1, SILVER), piccolo: () => pipeOf(0.6, '#4a4f58'),
    oboe: () => reed(0.8, 0.03, 0.05, 0.085, DARK, GOLD), clarinet: () => reed(0.86, 0.042, 0.05, 0.12, '#2b2523', '#ffffff'),
    ehorn: () => reed(0.92, 0.034, 0.052, 0.07, '#3a1d12', GOLD, 0.095),
    bassclarinet: () => ({kind: 'wind', lift: 0.09, at: V(0, -0.13, 0.62), g: bake([pipe([V(0, 0, 0), V(0, 0.03, 0.14), V(0, -0.03, 0.26), V(0, -0.16, 0.28)], 0.022, SILVER, true), rod(V(0, -0.14, 0.28), V(0, -0.84, 0.2), 0.052, 0.058, '#2b2523'), pipe([V(0, -0.82, 0.2), V(0, -0.93, 0.22), V(0, -0.94, 0.34), V(0, -0.86, 0.42)], 0.055, SILVER, true), bell(V(0, -0.88, 0.4), V(0, 0.75, 0.6), 0.26, 0.055, 0.16, SILVER), ...keysOn(V(0, -0.16, 0.31), V(0, -0.82, 0.24), 8, 0.036, SILVER)]), hands: [V(0.07, -0.3, 0.33), V(-0.07, -0.56, 0.31)]}),
    contrabassoon: () => { const c = '#5b170e'; return {kind: 'wind', at: V(0, -0.13, 0.64), g: bake([pipe([V(0, 0, 0), V(-0.05, 0.06, 0.12), V(-0.16, 0.12, 0.16), V(-0.2, 0, 0.14)], 0.016, SILVER, true), rod(V(-0.2, 0.05, 0.14), V(-0.24, -0.78, 0.2), 0.06, 0.07, c), rod(V(-0.36, -0.78, 0.16), V(-0.32, 0.72, 0.1), 0.085, 0.07, c), pipe([V(-0.24, -0.76, 0.2), V(-0.27, -0.9, 0.2), V(-0.36, -0.88, 0.17), V(-0.36, -0.76, 0.16)], 0.07, SILVER, true), pipe([V(-0.32, 0.7, 0.1), V(-0.32, 0.92, 0.1), V(-0.46, 0.94, 0.11), V(-0.5, 0.74, 0.12)], 0.062, SILVER, true), bell(V(-0.5, 0.78, 0.12), V(-0.05, -1, 0.05), 0.5, 0.06, 0.13, c), ...keysOn(V(-0.2, 0, 0.17), V(-0.24, -0.76, 0.24), 8, 0.036, SILVER)]), hands: [V(-0.14, -0.14, 0.24), V(-0.3, -0.46, 0.28)]}; },
    bassoon: () => { const a = V(-0.42, -0.72, 0.1), b = V(0.4, 0.86, 0.06), m = a.clone().lerp(b, 0.5); return {kind: 'wind', at: V(0, -0.13, 0.64), g: bake([rod(a, b, 0.075, 0.05, '#7b2415'), rod(a.clone().add(V(0.1, 0.02, 0)), m.clone().add(V(0.1, 0.05, 0)), 0.055, 0.05, '#7b2415'), ball(a.clone().add(V(0.04, 0, 0)), 0.09, SILVER, true), rod(b.clone().lerp(a, 0.03), b, 0.06, 0.06, IVORY), pipe([V(0, 0, 0), V(0.05, 0.1, 0.1), V(0.13, 0.1, 0.12), V(0.12, 0.2, 0.08)], 0.014, SILVER, true), ...keysOn(a, b, 9, 0.034, SILVER)]), hands: [V(0.13, 0.2, 0.15), V(-0.16, -0.3, 0.18)]}; },
    horn: () => { const c = V(-0.3, -0.24, 0.1), ring = (r, dz) => pipe(Array.from({length: 10}, (_, i) => V(c.x + r * Math.cos(i * 0.6283), c.y + r * Math.sin(i * 0.6283), c.z + dz)), 0.03, GOLD, true, true); return {kind: 'wind', at: V(0, -0.13, 0.64), g: bake([ring(0.25, 0), ring(0.17, 0.05), pipe([V(0, 0, 0), V(-0.08, 0, 0.1), V(-0.2, 0, 0.1)], 0.016, GOLD, true), bell(V(-0.38, -0.42, 0.08), V(-0.75, -0.25, 0.25), 0.42, 0.04, 0.29, GOLD), ...[0, 1, 2].map(k => rod(V(-0.36 + k * 0.07, -0.2, 0.08), V(-0.36 + k * 0.07, -0.2, 0.2), 0.025, 0.025, SILVER, true))]), hands: [V(-0.24, -0.16, 0.22), V(-0.5, -0.42, 0.24)]}; },
    trumpet: () => { const g = bake([pipe([V(0, 0, 0), V(0, 0, 0.5), V(0, 0, 0.62), V(0, -0.1, 0.66), V(0, -0.15, 0.56), V(0, -0.15, 0.24), V(0, -0.1, 0.16), V(0, -0.02, 0.24)], 0.02, GOLD, true), rod(V(0.05, 0, 0.12), V(0.05, 0, 0.62), 0.022, 0.024, GOLD, true), bell(V(0.05, 0, 0.6), V(0, 0, 1), 0.36, 0.024, 0.18, GOLD), ...[0, 1, 2].map(k => rod(V(0.025, -0.17, 0.3 + k * 0.075), V(0.025, 0.09, 0.3 + k * 0.075), 0.03, 0.03, k % 2 ? SILVER : GOLD, true)), ball(V(0, 0, 0.01), 0.035, SILVER, true)]); return {kind: 'wind', at: V(0, -0.13, 0.62), rot: [0.1, -0.5, 0], g, hands: [V(0.08, -0.1, 0.36), V(-0.05, 0.06, 0.37)]}; },
    trombone: () => slideHorn(0.25, 1, GOLD), basstrombone: () => slideHorn(0.33, 1.5, '#e8a63a'),
    tuba: () => ({kind: 'wind', lift: 0.15, at: V(0, -0.13, 0.62), g: bake([pipe([V(-0.28, -0.72, 0.2), V(-0.32, -0.3, 0.2), V(-0.24, 0.02, 0.24), V(-0.02, -0.02, 0.28), V(0.02, -0.5, 0.26), V(0.1, -0.78, 0.2), V(-0.1, -0.9, 0.18)], 0.085, GOLD, true, true), rod(V(0.26, -0.82, 0.16), V(0.3, 0.15, 0.1), 0.12, 0.1, GOLD, true), pipe([V(-0.1, -0.9, 0.18), V(0.12, -0.98, 0.17), V(0.26, -0.82, 0.16)], 0.11, GOLD, true), bell(V(0.3, 0.1, 0.1), V(0.08, 1, 0.12), 0.85, 0.1, 0.46, GOLD), pipe([V(0, 0, 0), V(-0.04, 0, 0.14), V(-0.2, 0, 0.22)], 0.022, SILVER, true), ...[0, 1, 2].map(k => rod(V(-0.12 + k * 0.09, -0.36, 0.36), V(-0.12 + k * 0.09, -0.18, 0.4), 0.034, 0.034, SILVER, true))]), hands: [V(0.3, -0.45, 0.32), V(-0.06, -0.14, 0.44)]}),
    timpani: () => { const D = [[0.98, 0.62, 0.4], [0.36, 1.12, 0.36], [-0.36, 1.12, 0.33], [-0.98, 0.62, 0.3]], y = -0.42, L = []; for (const [x, z, r] of D) { const pr = Array.from({length: 9}, (_, i) => new THREE.Vector2(r * Math.sin(i / 8 * Math.PI / 2) * 0.98 + 0.001, -r * 1.05 * Math.cos(i / 8 * Math.PI / 2))); L.push(part(new THREE.LatheGeometry(pr, 24), COPPER, m4(V(x, y, z)), true), rod(V(x, y, z), V(x, y + 0.035, z), r, r, IVORY, false, 24), part(new THREE.TorusGeometry(r, 0.025, 6, 28).rotateX(Math.PI / 2), SILVER, m4(V(x, y + 0.02, z)), true), rod(V(x, -1.06, z), V(x, y - r, z), 0.16, 0.05, DARK)); } return {kind: 'mallet', at: V(0, 0, 0), g: bake(L), drums: D.map(d => V(d[0], y + 0.06, d[1])), stick: ['#ffffff', 0.065], hands: [V(0.3, -0.2, 0.62), V(-0.3, -0.2, 0.62)], wide: 1.3}; },
    marimba: () => ({kind: 'mallet', at: V(0, 0, 0), g: bars(2.5, 21, -0.36, '#a3451c', '#8a3411', true), span: 1.1, sy: -0.3, stick: ['#e2452f', 0.065], hands: [V(0.3, -0.2, 0.62), V(-0.3, -0.2, 0.62)], wide: 1.45}),
    glockenspiel: () => ({kind: 'mallet', at: V(0, 0, 0), g: bars(1.35, 15, -0.36, '#eef3f8', '#cfd8e2', false), span: 0.58, sy: -0.3, stick: ['#17150f', 0.045], hands: [V(0.3, -0.2, 0.62), V(-0.3, -0.2, 0.62)], wide: 0.95}),
    celesta: () => ({kind: 'keys', kw: 0.72, at: V(0, 0, 0), g: bake([box(V(0, -0.58, 1.16), 1.42, 0.92, 0.42, '#8a4a22'), box(V(0, -0.1, 1.16), 1.52, 0.06, 0.52, '#6d3517'), box(V(0, -0.58, 1.375), 1.16, 0.66, 0.02, '#c98a3a'), box(V(0, -0.28, 0.86), 1.42, 0.09, 0.3, '#6d3517'), box(V(0, -0.215, 0.84), 1.22, 0.04, 0.22, '#ffffff'), ...Array.from({length: 18}, (_, i) => i % 7 === 2 || i % 7 === 6 ? null : box(V(-0.56 + i * 0.066, -0.185, 0.89), 0.034, 0.03, 0.12, DARK)).filter(Boolean), ...[-1, 1].map(x => rod(V(x * 0.64, -1.06, 0.8), V(x * 0.64, -0.3, 0.8), 0.04, 0.05, '#6d3517'))]), hands: [V(0.3, -0.13, 0.76), V(-0.3, -0.13, 0.76)], wide: 0.9}),
    harp: () => { const L = [pipe([V(0, -0.8, 1.3), V(0, 0, 1.36), V(0, 0.9, 1.32), V(0, 1.12, 1.24)], 0.055, GOLD, true), pipe([V(0, 1.12, 1.24), V(0, 0.95, 1.0), V(0, 0.72, 0.78), V(0, 0.8, 0.55), V(0, 0.7, 0.44)], 0.05, GOLD, true), rod(V(0, -0.78, 1.18), V(0, 0.7, 0.44), 0.16, 0.07, '#c98a3a'), box(V(0, -0.82, 1.2), 0.36, 0.1, 0.46, GOLD, true), ball(V(0, 1.14, 1.27), 0.09, GOLD, true)]; for (let i = 0; i < 15; i++) { const t = (i + 0.7) / 15.5, z = 0.5 + 0.74 * t; L.push(rod(V(0, 0.7 - (z - 0.44) * 2, z), V(0, i < 5 ? 0.76 : 0.74 + Math.max(0, z - 0.8) * 0.85, z), 0.007, 0.007, i % 7 ? IVORY : '#e2452f', false, 5)); } return {kind: 'pluck', at: V(0, 0.02, 0.1), g: bake(L), hands: [V(0.12, 0.2, 0.86), V(-0.12, 0.32, 0.76)], yaw: 0.45}; },
    piano: () => { const s = new THREE.Shape(); s.moveTo(-0.85, 0); s.lineTo(0.85, 0); s.lineTo(0.85, 1.75); s.bezierCurveTo(0.8, 2.1, 0.2, 2.1, 0.1, 1.6); s.bezierCurveTo(0, 1.1, -0.85, 1.2, -0.85, 0.7); s.closePath(); const flat = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2), G = (d, y, q) => ({d, m: m4(V(0, y, 0.95), q || flat)}); const ex = (d, y, col, mat) => part(new THREE.ExtrudeGeometry(s, {depth: d, bevelEnabled: false, curveSegments: 10}), col, mat || G(d, y).m); const lidQ = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -0.62).multiply(flat); const lidP = V(0.85, 0.02, 0.95).add(V(-0.85, 0, 0).applyAxisAngle(V(0, 0, 1), -0.62)); return {kind: 'keys', at: V(0, 0, 0), g: bake([ex(0.26, 0, '#201b19'), ex(0.012, 0.012, '#d79a2b'), ex(0.03, 0, '#2a2422', m4(lidP, lidQ)), box(V(0, -0.2, 0.86), 1.7, 0.08, 0.3, '#201b19'), box(V(0, -0.145, 0.84), 1.5, 0.04, 0.22, '#ffffff'), ...Array.from({length: 21}, (_, i) => i % 7 === 2 || i % 7 === 6 ? null : box(V(-0.68 + i * 0.068, -0.115, 0.89), 0.036, 0.03, 0.12, DARK)).filter(Boolean), box(V(0, 0.16, 1.05), 0.7, 0.3, 0.02, '#201b19'), box(V(0, 0.17, 1.03), 0.5, 0.26, 0.01, '#ffffff'), rod(V(-0.45, 0, 1.75), V(-0.28, 0.72, 1.72), 0.015, 0.015, GOLD, true), ...[[-0.72, 1.1], [0.72, 1.1], [0.55, 2.6]].map(([x, z]) => rod(V(x, -1.07, z), V(x, -0.24, z), 0.05, 0.06, '#201b19'))]), hands: [V(0.3, -0.06, 0.78), V(-0.3, -0.06, 0.78)], side: true, wide: 1.2}; }
  };
  function slideHorn(rb, th, gold) { const slide = bake([rod(V(0, 0, 0.35), V(0, 0, 1.25), 0.016, 0.016, SILVER, true), rod(V(0, -0.15, 0.35), V(0, -0.15, 1.25), 0.016, 0.016, SILVER, true), pipe([V(0, 0, 1.24), V(0, -0.02, 1.31), V(0, -0.13, 1.31), V(0, -0.15, 1.24)], 0.02, GOLD, true), rod(V(0, 0.01, 0.4), V(0, -0.16, 0.4), 0.02, 0.02, GOLD, true)]), g = bake([rod(V(0, 0, 0), V(0, 0, 0.75), 0.02, 0.013, GOLD, true), rod(V(0, -0.15, 0.1), V(0, -0.15, 0.75), 0.013, 0.013, GOLD, true), pipe([V(0, -0.15, 0.12), V(0.05, -0.1, -0.2), V(0.16, 0, -0.3), V(0.24, 0.05, -0.15), V(0.24, 0.05, 0.2)], 0.024 * th, gold, true), bell(V(0.24, 0.05, 0.18), V(0, 0, 1), 0.55, 0.026, rb, gold), rod(V(0, -0.02, 0.14), V(0.24, 0.05, 0.14), 0.014, 0.014, GOLD, true)]); g.add(slide); return {kind: 'slide', at: V(0, -0.13, 0.62), rot: [-0.2, -0.08, 0], g, slide, hands: [V(0.05, -0.08, 0.16), V(0, -0.08, 0.42)]}; }
  function pipeOf(k, col) { const a = V(0.16 * k, 0, 0.05), b = V(-0.98 * k, -0.1 * k, 0.05 + 0.11 * k); return {kind: 'wind', at: V(0, -0.13, 0.62), g: bake([rod(a, b, 0.032, 0.032, col, true), ...keysOn(V(-0.2 * k, -0.03, 0.09), b, k < 1 ? 5 : 8, 0.036, '#ffffff'), box(V(0, 0, 0.055), 0.12, 0.03, 0.07, '#ffffff', true)]), hands: [V(-0.3 * k, -0.08, 0.12), V(k < 1 ? -0.5 : -0.68, -0.12 * k, 0.16)]}; }
  // 음판 악기(마림바·글로켄슈필): 폭 w, 앞뒤 두 줄 음판과 다리
  function bars(w, n, y, col, col2, tube) {
    const L = [box(V(0, y - 0.07, 0.95), w + 0.12, 0.08, 0.1, '#5a2c14'), box(V(0, y - 0.07, 1.42), w * 0.86, 0.08, 0.1, '#5a2c14')];
    for (let i = 0; i < n; i++) { const t = i / (n - 1), x = w * (0.5 - t), len = 0.44 - 0.2 * t; L.push(box(V(x, y, 1.0), w / n * 0.8, 0.045, len, col)); if (i % 7 !== 2 && i % 7 !== 6 && i < n - 1) L.push(box(V(x - w / n / 2, y + 0.05, 1.36), w / n * 0.72, 0.045, len * 0.9, col2)); if (tube) L.push(rod(V(x, y - 0.1, 1.46), V(x, y - 0.24 - 0.5 * (1 - t), 1.46), 0.045, 0.045, GOLD, true, 8)); }
    for (const x of [-1, 1]) L.push(rod(V(x * w * 0.48, -1.05, 1.2), V(x * w * 0.48, y - 0.08, 1.2), 0.045, 0.045, DARK)); return bake(L);
  }
  const malletOf = (col, r) => bake([rod(V(0, 0, -0.1), V(0, 0, 0.5), 0.014, 0.012, '#e9c890'), ball(V(0, 0, 0.52), r, col)]);
  function reed(len, r0, r1, rb, color, key, bulb) { const d = V(0, -0.78, 0.62).normalize(), at = t => d.clone().multiplyScalar(t); return {kind: 'wind', at: V(0, -0.13, 0.6), g: bake([rod(at(0), at(0.1), 0.014, 0.02, '#e8c98d'), rod(at(0.08), at(len), r0, r1, color), rod(at(len), at(len + 0.14), r1, rb, color), ...keysOn(at(0.14), at(len), 7, 0.036, key), rod(at(len + 0.13), at(len + 0.15), rb, rb, key, true), ...(bulb ? [ball(at(len + 0.05), bulb, color)] : [])]), hands: [at(0.32).add(V(0.07, 0, 0.03)), at(0.58).add(V(-0.07, 0, 0.03))]}; }
  function bowed(s, color) { const g = fiddle(s, color, 0), bow = bowOf(0.92); g.add(bow); return {kind: 'bow', at: V(0.1, -0.17, 0.54), q: basis(V(0.78, -0.08, 0.62), V(-0.2, 0.66, 0.72)), g, bow, by: 0.3 * s, bz: 0.21 * s, len: 0.92, dir: 1, hands: [V(0.03, 0.9 * s, 0.05), null], neck: [0.95 * s, 0.62 * s]}; }
  function bigBowed(s, color, pin, up) { const g = fiddle(s, color, pin), bow = bowOf(0.95); g.add(bow); return {kind: 'bow', at: V(0.05, -0.62 - up * 0.55, 0.72), q: basis(V(0.3, 1, -0.16), V(0, 0.16, 1)), g, bow, by: 0.3 * s, bz: 0.2 * s, len: 0.95, dir: -1, hands: [V(0.02, 0.92 * s, 0.2 * s), null], neck: [0.98 * s, 0.6 * s], up}; }

  // ---------------- 연주자: 깎아 만든 목각 인형. 악기군마다 제복 색과 모자가 다르고, 지휘자는 검은 연미복에 실크해트
  const COAT = {string: '#a8341f', wood: '#17695c', brass: '#23449c', perc: '#5f3796', cond: '#1d1a19'}, GILT = '#e0a92f', INK = '#17120f';
  const TONE = ['#f0c893', '#e5b57a', '#d49a5e'], HAIR = ['#3a2115', '#1e1a1e', '#7c3a1a', '#c08a3e'], TOP = {string: 0.82, wood: 0.86, brass: 1.2, perc: 0.95};
  const SHO = [0.38, -0.45, 0.02], NEAR = V(0, 0.03, -0.2), geo = {}, mats = {};      // 어깨 자리, 공 모양 몸보다 얼굴이 뒤에 있는 만큼 악기를 당긴다
  const turnX = a => new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), a), spin = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  function painted(key, w, h, draw) { if (mats[key]) return mats[key]; const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return mats[key] = new THREE.MeshStandardMaterial({map: t, roughness: 0.4, envMapIntensity: 0.8}); }
  const grain = k => painted('grain' + k, 512, 512, (g, w, h) => { g.fillStyle = TONE[k]; g.fillRect(0, 0, w, h); let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 70; i++) { const y = r() * h; g.strokeStyle = `rgba(110,58,20,${0.05 + r() * 0.16})`; g.lineWidth = 1 + r() * 3.5; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + 14 * r(), w * 0.6, y - 14 * r(), w, y); g.stroke(); } });
  const livery = fam => painted('coat' + fam, 1024, 512, (g, w, h) => { // 앞은 한가운데, 등은 양 끝
    const F = w / 2, c = COAT[fam], gold = '#e8b440', line = (col, lw, ...p) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); }, dot = (x, y, r) => { g.fillStyle = gold; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    g.fillStyle = '#f3e6cc'; g.fillRect(0, 0, w, h); g.fillStyle = c; g.fillRect(0, 0, w, 330); g.lineCap = 'round';
    for (const x of [0, w]) { const d = x ? -1 : 1; g.fillStyle = c; g.beginPath(); g.moveTo(x, 300); g.lineTo(x + d * 150, 300); g.lineTo(x + d * 62, 452); g.lineTo(x, 452); g.fill(); line(gold, 6, x + d * 150, 340, x + d * 62, 452, x + d * 8, 452); }      // 연미복 꼬리
    g.fillStyle = INK; g.fillRect(0, 318, w, 40); g.fillStyle = gold; g.fillRect(F - 30, 312, 60, 52); g.fillStyle = INK; g.fillRect(F - 16, 326, 32, 24);
    for (const x of [0, w]) { const d = x ? -1 : 1; line('rgba(0,0,0,.45)', 6, x, 40, x, 316); line('rgba(0,0,0,.45)', 8, x, 360, x, 452); dot(x + d * 40, 338, 13); line(gold, 6, x + d * 96, 40, x + d * 40, 300); }
    g.fillStyle = '#' + new THREE.Color(c).lerp(new THREE.Color('#fff'), 0.12).getHexString(); g.fillRect(F - 105, 40, 210, 272); for (let y = 78; y < 300; y += 48) { line(gold, 11, F - 84, y, F + 84, y); for (const x of [-92, 0, 92]) dot(F + x, y, 13); }
    g.fillStyle = gold; g.fillRect(0, 0, w, 26); for (const x of [F - 128, F + 128]) line(c, 9, x, 360, x, h); line('#8f6a3a', 6, F, 380, F, h); g.fillStyle = INK; g.fillRect(0, h - 58, w, 58);
  });
  function hatOf(fam, col) { // 모자: 현악기 납작모, 목관 베레모와 깃털, 금관 높은 군모, 타악기 술 달린 모자, 지휘자 실크해트
    const M = m4(V(0, 0.43, -0.05), turnX(-0.12)), L = [], add = (g, c, p, s, q, metal) => L.push(part(g, c, M.clone().multiply(m4(p, q, s)), metal === undefined ? 'paint' : metal)), cyl = (a, b, h, seg, ...o) => new THREE.CylinderGeometry(a, b, h, seg || 26, 1, ...o), sph = r => new THREE.SphereGeometry(r, 16, 11);
    if (fam === 'brass') { add(cyl(0.35, 0.31, 0.42), col, V(0, 0.2, 0)); add(cyl(0.36, 0.36, 0.045), GILT, V(0, 0.41, 0), null, null, true); add(cyl(0.325, 0.325, 0.05), GILT, V(0, 0.02, 0), null, null, true); add(cyl(0.3, 0.3, 0.03, 20, false, -1.1, 2.2), INK, V(0, -0.02, 0.12), V(1.1, 1, 1.1)); add(sph(0.07), GILT, V(0, 0.22, 0.32), V(1, 1.2, 0.4), null, true); add(sph(0.085), '#fff6e6', V(0, 0.55, 0.22), V(1, 2, 1), null, false); }
    else if (fam === 'string') { add(cyl(0.3, 0.32, 0.17), col, V(0, 0.1, 0)); add(new THREE.TorusGeometry(0.315, 0.025, 7, 28), GILT, V(0, 0.03, 0), null, turnX(Math.PI / 2), true); add(sph(0.045), GILT, V(0, 0.2, 0), null, null, true); }
    else if (fam === 'wood') { add(new THREE.SphereGeometry(0.36, 24, 14), col, V(0.05, 0.1, 0), V(1.08, 0.4, 1.02), spin(0, 0, -0.16)); add(sph(0.035), GILT, V(0.02, 0.26, 0), null, null, true); add(sph(1), '#f2c14a', V(-0.3, 0.27, 0.05), V(0.045, 0.2, 0.02), spin(0, 0, 0.5), false); }
    else if (fam === 'perc') { add(cyl(0.21, 0.3, 0.32), col, V(0, 0.15, 0)); add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0.32, 0), V(0.16, 0.36, 0.08), V(0.27, 0.27, 0.13), V(0.29, 0.1, 0.15)]), 12, 0.014, 6), GILT, V(0, 0, 0), null, null, true); add(new THREE.ConeGeometry(0.04, 0.13, 10), GILT, V(0.29, 0.05, 0.15), null, null, true); }
    else { add(cyl(0.27, 0.255, 0.48, 32), INK, V(0, 0.24, 0)); add(cyl(0.43, 0.43, 0.035, 36), INK, V(0, 0.01, 0)); add(cyl(0.262, 0.262, 0.07, 32), '#c8281e', V(0, 0.06, 0)); }
    return L;
  }
  function person(fam, n, rise) { // n: 나뭇결·머리색·콧수염을 정한다, rise: 받침 높이
    const root = new THREE.Group(), body = new THREE.Group(), cond = fam === 'cond', col = COAT[fam], tone = n % 3, hair = HAIR[(n * 3 + 1) % 4], L = []; root.add(body);
    const put = (g, m, y) => { const o = new THREE.Mesh(g, m); o.position.y = y; o.castShadow = o.receiveShadow = true; body.add(o); }; put(geo.peg, livery(fam), 0); put(geo.head, grain(tone), 0.1);
    const add = (g, c, p, s, q, metal) => L.push(part(g, c, m4(p, q, s), metal === undefined ? 'paint' : metal)), sph = r => new THREE.SphereGeometry(r, 16, 11);
    for (const s of [-1, 1]) { add(sph(0.13), GILT, V(s * 0.35, -0.4, 0), V(1, 0.42, 1), null, true); add(new THREE.CylinderGeometry(0.115, 0.14, 0.07, 16), GILT, V(s * 0.36, -0.445, 0), null, null, true); // 견장
      add(sph(0.1), hair, V(s * 0.41, 0.06, 0.06), V(0.5, 1.3, 1.1)); add(new THREE.TorusGeometry(0.055, 0.011, 6, 12, Math.PI * 0.8), hair, V(s * 0.15, 0.2, 0.428), null, spin(-0.2, s * 0.34, 0.3)); add(new THREE.CircleGeometry(0.078, 20), '#e2452f', V(s * 0.255, -0.015, 0.368), null, spin(0.28, s * 0.6, 0));
      if (cond || n % 4 === 2) add(sph(1), cond ? '#f4efe4' : hair, V(s * 0.085, -0.045, 0.43), V(0.1, 0.036, 0.04), spin(0, 0, -s * 0.28)); }
    add(new THREE.SphereGeometry(0.462, 28, 14, 0, 7, 0, 1.62), hair, V(0, 0.1, 0), null, turnX(-0.62)); add(new THREE.ConeGeometry(0.04, 0.1, 12), TONE[tone], V(0, 0.045, 0.47), null, turnX(Math.PI / 2)); L.push(...hatOf(fam, col)); const trim = bake(L); trim.children.forEach(o => { if (o.material !== paint) o.castShadow = false; }); body.add(trim);
    const eyes = [-1, 1].map(s => { const e = new THREE.Mesh(geo.eye, geo.black); e.position.set(s * 0.15, 0.12, 0.425); e.rotation.y = s * 0.34; body.add(e); return e; }), mouth = new THREE.Mesh(geo.mouth, geo.lip); mouth.position.set(0, -0.09, 0.412); body.add(mouth);
    // 받침: 둥근 나무판. 높이 앉는 사람은 줄무늬 원통을 그 아래에 받친다
    const cyl = (a, b, y0, y1, c) => part(new THREE.CylinderGeometry(a, b, y1 - y0, 30), c, m4(V(0, (y0 + y1) / 2, 0)), 'paint'), legs = bake([cyl(0.44, 0.46, -1.06 - rise, -1 - rise, '#a8672f')].concat(rise > 0.05 ? [cyl(0.36, 0.38, -1 - rise, -1.02, '#f3e6cc'), cyl(0.385, 0.39, -1 - rise * 0.62, -1 - rise * 0.38, col), cyl(0.43, 0.43, -1.04, -1, '#a8672f')] : [])); root.add(legs);
    const hands = [1, -1].map(s => { const h = new THREE.Mesh(geo.hand, mats['hand' + tone] || (mats['hand' + tone] = new THREE.MeshStandardMaterial({color: TONE[tone], roughness: 0.42, envMapIntensity: 0.8}))), a = new THREE.Mesh(geo.arm, mats['arm' + fam] || (mats['arm' + fam] = new THREE.MeshStandardMaterial({color: col, roughness: 0.45}))), c = new THREE.Mesh(geo.cuff, geo.gilt); h.castShadow = true; body.add(h, a, c); return {h, a, c, s, p: V(s * 0.5, -0.3, 0.5)}; });
    return {root, body, eyes, mouth, legs, hands, seed: Math.random() * 6.28, blink: 1 + Math.random() * 4};
  }
  const tA = V(0, 0, 0), tB = V(0, 0, 0);
  function arm(o, target, k) { // 손을 목표로 옮기고, 어깨에서 손까지 소매를 잇는다
    o.p.lerp(target, k); o.h.position.copy(o.p); tA.set(o.s * SHO[0], SHO[1], SHO[2]); tB.copy(o.p).sub(tA); const l = tB.length(); tB.divideScalar(l);
    o.a.position.copy(tA).addScaledVector(tB, l * 0.45); o.a.scale.set(1, l * 0.9, 1); o.a.quaternion.setFromUnitVectors(UP, tB); o.c.position.copy(tA).addScaledVector(tB, l * 0.88); o.c.quaternion.copy(o.a.quaternion);
  }

  // ---------------- 자리 배치: [악기, 몇째 줄, 각도(왼쪽 -, 오른쪽 +), 앞뒤로 옮김]. 모두 지휘자를 중심으로 한 반원 위에 앉는다
  // ROW: 줄마다 앉는 반지름, TIER: 단이 바뀌는 반지름, STEP: 단 높이
  const ROW = [3.5, 5.6, 7.7, 9.8, 12.3], TIER = [4.4, 6.5, 8.6, 10.7, 14.4], STEP = [0, 0.5, 1.05, 1.65, 2.3];
  const SEATS = {
    wide: [['violin1', 0, -84], ['violin1', 0, -55], ['violin1', 0, -26], ['violin2', 1, -82.5, 0.1], ['violin2', 1, -62.5], ['violin2', 1, -43],
      ['cello', 0, 74], ['cello', 0, 36], ['viola', 1, 43.5], ['viola', 1, 62.5], ['bass', 1, 84],
      ['piccolo', 1, -24], ['flute', 1, -8, -0.1], ['oboe', 1, 8], ['ehorn', 1, 24], ['clarinet', 2, -21], ['bassclarinet', 2, -7], ['bassoon', 2, 7], ['contrabassoon', 2, 21, 0.1],
      ['horn', 3, -24], ['trumpet', 3, -12], ['trombone', 3, 0, 0.45], ['basstrombone', 3, 13, 0.3], ['tuba', 3, 26],
      ['timpani', 3, 47, 0.3], ['marimba', 2, 72, 0.4], ['glockenspiel', 2, 42, 0.25], ['celesta', 2, -45, 0.2], ['harp', 2, -70], ['piano', 3, -44, 1.9]],
    tall: [['violin1', 0, -84], ['violin1', 0, -55], ['violin1', 0, -26], ['violin2', 1, -67], ['violin2', 1, -48], ['violin2', 1, -29],
      ['cello', 0, 74], ['cello', 0, 36], ['viola', 1, 28], ['viola', 1, 47], ['bass', 1, 68],
      ['oboe', 1, -9.5], ['flute', 1, 9.5], ['piccolo', 2, -42], ['clarinet', 2, -28], ['bassclarinet', 2, -14], ['bassoon', 2, 0], ['contrabassoon', 2, 14], ['ehorn', 2, 28], ['glockenspiel', 2, 42.5, 0.25],
      ['celesta', 3, -31, 0.2], ['horn', 3, -18.5], ['trumpet', 3, -7], ['trombone', 3, 6.6, 0.38], ['basstrombone', 3, 19, 0.3], ['tuba', 3, 31],
      ['harp', 4, -26], ['piano', 4, -14], ['timpani', 4, 8, 0.4], ['marimba', 4, 21.5, 0.2]]
  };
  function seat() {
    for (const p of players) scene.remove(p.root); players = []; 
    SEATS[wide ? 'wide' : 'tall'].forEach(([id, row, deg, dr], n) => {
      const I = ORCH.INST.find(i => i.id === id), r = ROW[row] + (dr || 0), a = deg * Math.PI / 180, B = BUILD[id](), up = B.up || (B.kind === 'mallet' ? 0.001 : 0), rise = up * 0.55 + (B.lift || 0), p = person(I.fam, n, rise); if (B.kind === 'wind' || B.kind === 'slide' || B.kind === 'bow' && !B.up) B.at = B.at.clone().add(NEAR);
      p.root.position.set(Math.sin(a) * r, STEP[row] + 1.08 + rise, -Math.cos(a) * r); p.root.rotation.y = B.side ? 1.5 : Math.atan2(-p.root.position.x, -p.root.position.z) * 0.8 + (B.yaw || 0);
      p.inst = new THREE.Group(); p.inst.add(B.g); p.inst.position.copy(B.at); if (B.q) p.inst.quaternion.copy(B.q); if (B.rot) p.inst.rotation.set(...B.rot); p.q0 = p.inst.quaternion.clone(); (B.kind === 'keys' || B.kind === 'pluck' || up !== 0 ? p.root : p.body).add(p.inst); if (B.stick) p.sticks = [0, 1].map(() => { const g = malletOf(...B.stick); p.body.add(g); return g; });
      p.B = B; p.id = id; const nth = players.filter(o => o.id === id).length; p.line = I.fam === 'string' ? id + nth : id; p.nth = nth; p.top = TOP[I.fam]; p.act = 0; p.ready = 0; p.flip = n % 2 ? 0.02 : 0; scene.add(p.root); players.push(p);
    });
  }

  // ---------------- 무대
  function build() {
    matte = new THREE.MeshStandardMaterial({vertexColors: true, roughness: 0.82, envMapIntensity: 0.35}); shiny = new THREE.MeshStandardMaterial({vertexColors: true, roughness: 0.22, metalness: 0.72, envMapIntensity: 1.5});
    paint = new THREE.MeshStandardMaterial({vertexColors: true, roughness: 0.4, envMapIntensity: 0.8});
    geo.peg = new THREE.LatheGeometry(new THREE.CatmullRomCurve3([[0.4, -1.02], [0.405, -0.9], [0.35, -0.72], [0.36, -0.52], [0.33, -0.38], [0.17, -0.29], [0.13, -0.24]].map(([x, y]) => V(x, y, 0))).getPoints(24).map(v => new THREE.Vector2(v.x, v.y)), 32, -Math.PI, Math.PI * 2); geo.head = new THREE.SphereGeometry(0.45, 32, 22);
    geo.eye = new THREE.SphereGeometry(1, 14, 10).scale(0.042, 0.062, 0.02); geo.mouth = new THREE.SphereGeometry(1, 14, 10).scale(0.05, 0.034, 0.03); geo.hand = new THREE.SphereGeometry(0.098, 18, 14); geo.arm = new THREE.CylinderGeometry(0.062, 0.075, 1, 12); geo.cuff = new THREE.CylinderGeometry(0.082, 0.082, 0.055, 14);
    geo.black = new THREE.MeshStandardMaterial({color: '#1a1210', roughness: 0.25}); geo.lip = new THREE.MeshStandardMaterial({color: '#a52a1c', roughness: 0.4}); geo.gilt = new THREE.MeshStandardMaterial({color: GILT, roughness: 0.25, metalness: 0.6, envMapIntensity: 1.3});
    // 반짝임에 비칠 조명 상자
    const es = new THREE.Scene(); es.background = new THREE.Color('#6b5a45'); for (const [x, y, z, s, c] of [[0, 6, 2, 5, 9], [-6, 3, 3, 3, 5], [6, 3, 3, 3, 5], [0, 1, 7, 4, 1.5]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.4, s), new THREE.MeshBasicMaterial({color: new THREE.Color(c, c * 0.95, c * 0.85)})); m.position.set(x, y, z); es.add(m); }
    const pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(es, 0.03).texture; pm.dispose();
    hall = new THREE.Group(); scene.add(hall); floorMat = new THREE.MeshStandardMaterial({roughness: 0.62, envMapIntensity: 0.4}); const riserMat = floorMat.clone(); hall.userData.riser = riserMat; wallMat = [0, 1].map(() => new THREE.MeshStandardMaterial({roughness: 0.8, envMapIntensity: 0.3}));
    const add = (g, m, y) => { const o = new THREE.Mesh(g, m); o.position.y = y || 0; o.receiveShadow = true; hall.add(o); return o; };
    add(new THREE.CylinderGeometry(TIER[0], TIER[0], 0.3, 96), floorMat, -0.15); add(new THREE.PlaneGeometry(90, 70).rotateX(-Math.PI / 2), riserMat, -0.3);
    const ring = (a, b, h, mat) => { const s = new THREE.Shape(), e = 0.18; s.absarc(0, 0, b, -e, Math.PI + e, false); s.absarc(0, 0, a, Math.PI + e, -e, true); return add(new THREE.ExtrudeGeometry(s, {depth: h + 0.3, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 64}).rotateX(-Math.PI / 2), mat, -0.33); };
    const rings = TIER.slice(1).map((b, k) => ring(TIER[k], b, STEP[k + 1], k % 2 ? floorMat : riserMat)); hall.userData.top = rings.slice(2); hall.userData.back = ring(TIER[2], TIER[4], STEP[3], riserMat);      // 넓은 화면은 네 단, 세로 화면은 다섯 단
    // 벽은 안쪽 면만 그려서, 시점을 옆으로 돌려도 무대를 가리지 않는다
    wall = new THREE.Group(); hall.add(wall); for (let i = 0; i <= 28; i++) { const a = -1.72 + 3.44 * i / 28, h = 12 + (i % 2 ? 0.35 : 0), m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, h), wallMat[i % 2]); m.position.set(Math.sin(a) * 14.2, h / 2 + 0.9, -Math.cos(a) * 14.2); m.rotation.y = -a; m.receiveShadow = true; wall.add(m); }
    // 지휘대, 보면대, 지휘자(뒷모습)
    const pod = bake([box(V(0, 0.16, 0.05), 1.9, 0.32, 1.7, '#8f1c16'), box(V(0, 0.31, 0.05), 1.98, 0.06, 1.78, '#d79a2b'), box(V(0, 0.335, 0.05), 1.84, 0.03, 1.64, '#c22a20'), rod(V(0, 0.3, -1.05), V(0, 1.02, -1.05), 0.03, 0.03, DARK), box(V(0, 1.08, -1.05), 0.86, 0.03, 0.5, DARK, false, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.5)), box(V(0, 1.11, -1.04), 0.74, 0.02, 0.42, '#ffffff', false, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.5))]); scene.add(pod);
    conductor = person('cond', 1, 0); conductor.root.position.set(0, 1.42, 0.1); conductor.root.rotation.y = Math.PI; conductor.root.scale.setScalar(1.06); conductor.baton = bake([rod(V(0, 0, 0), V(0, 0.62, 0), 0.016, 0.008, '#ffffff'), ball(V(0, -0.02, 0), 0.04, '#c98a3a')]); conductor.body.add(conductor.baton); scene.add(conductor.root);
    hemi = new THREE.HemisphereLight('#fff6df', '#a86a2c', 1.1); scene.add(hemi); sun = new THREE.DirectionalLight('#fff3d8', 2.3); sun.position.set(-5, 13, 8); sun.target.position.set(0, 0, -4); sun.castShadow = true; Object.assign(sun.shadow.camera, {left: -14, right: 14, top: 14, bottom: -12, near: 1, far: 40}); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4; scene.add(sun, sun.target);
    const nk = c => bake([ball(V(0, 0, 0), 0.12, c, false, V(1.25, 0.9, 0.7)), rod(V(0.13, 0.02, 0), V(0.13, 0.46, 0), 0.02, 0.02, c), box(V(0.2, 0.4, 0), 0.16, 0.07, 0.03, c)]);
    for (const f in FAMCOL) puffs[f] = Array.from({length: 9}, () => { const m = nk(f === 'string' ? '#e2351b' : f === 'wood' ? '#0f8f7e' : f === 'brass' ? '#2c60d6' : '#8c49d1'); m.children.forEach(o => { o.castShadow = o.receiveShadow = false; }); m.visible = false; m.age = 9; scene.add(m); return m; });
  }
  const puffs = {};

  // ---------------- 화면 맞춤: 모든 연주자와 지휘자가 들어오는 가장 가까운 거리
  const tmp = V(0, 0, 0);
  function fit() {
    const pts = []; for (const p of players) { const {x, y, z} = p.root.position, w = p.B.wide || 0.8; for (const s of [-w, w]) pts.push([x + s, y + Math.max(1.12, p.top + 0.2), z], [x + s, y - 1, z + 0.4]); if (p.id === 'tuba' || p.id === 'harp' || p.id === 'bass') pts.push([x, y + 1.25, z]); } pts.push([0, 0.1, 1.2]);
    const el = view.el, az = view.az, cz = wide ? -4 : -5, box = d => { let l = 9, r = -9, b = 9, t = -9; cam.position.set(Math.sin(az) * Math.cos(el) * d, 0.8 + Math.sin(el) * d, cz + Math.cos(az) * Math.cos(el) * d); cam.lookAt(0, 0.8, cz); cam.updateMatrixWorld(); for (const q of pts) { tmp.set(...q).project(cam); l = Math.min(l, tmp.x); r = Math.max(r, tmp.x); b = Math.min(b, tmp.y); t = Math.max(t, tmp.y); } return [l, r, b, t]; };
    cam.aspect = W / H; cam.clearViewOffset(); cam.updateProjectionMatrix(); let a = 6, b = 90; for (let k = 0; k < 18; k++) { const d = (a + b) / 2, e = box(d); if (Math.max(e[1] - e[0], (e[3] - e[2]) * 1.02) > 1.94) a = d; else b = d; }
    const e = box(b), cx = (e[0] + e[1]) / 2, cy = (e[2] + e[3]) / 2; cam.setViewOffset(W, H, cx * W / 2, -cy * H / 2, W, H); cam.updateMatrixWorld();
  }
  // 시점: az 좌우, el 위아래(라디안). 끌면 돌아가고, 어느 쪽에서 봐도 모두가 화면에 들어온다
  const view = {az: 0, el: 0.6};
  function turn(dx, dy) { if (!R) return; view.az = clamp(view.az - dx / W * 2.2, -1, 1); view.el = clamp(view.el + dy / H * 1.5, 0.14, 1.15); fit(); }
  // 촬영용 시점: {pos, at, fov}로 카메라를 아무 데나 놓는다. null이면 보통 화면으로 돌아간다
  let shot = null, resting = null;
  function look(s) { shot = s; if (!R) return; if (!s) { cam.fov = 26; fit(); return; } cam.aspect = W / H; cam.fov = s.fov; cam.clearViewOffset(); cam.position.set(...s.pos); cam.lookAt(...s.at); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }
  // 아직 들어오지 않은 연주자: 악기를 내린 채 흑백으로 기다리다가, 차례가 되면 색이 돌아온다. L: 쉬는 사람들의 p.line 모음
  function rest(L, slow) { resting = L; for (const p of players) { if (!p.gray) { p.gray = {value: 0}; const M = new Map(); p.root.traverse(o => { if (!o.isMesh) return; if (!M.has(o.material)) M.set(o.material, drained(o.material, p.gray)); o.material = M.get(o.material); }); } if (!slow) p.gray.value = L && L.has(p.line) ? 1 : 0; } }
  function drained(m, u) { const c = m.clone(); c.onBeforeCompile = s => { s.uniforms.uGray = u; s.fragmentShader = 'uniform float uGray;\n' + s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.55, 0.15)) * 0.8), uGray);'); }; c.customProgramCacheKey = () => 'gray'; return c; }
  let ratio = 1;
  function resize() {
    if (!R) return; W = Math.max(1, canvas.parentElement.clientWidth); H = Math.max(1, canvas.parentElement.clientHeight); const w = W / H > 1.4; if (w !== wide) { wide = w; seat(); hall.userData.back.visible = w; hall.userData.top.forEach(o => { o.visible = !w; }); }
    R.setPixelRatio(ratio); R.setSize(W, H, false); shot ? look(shot) : fit();
  }
  function theme(dark) {
    if (!R) return; scene.background = new THREE.Color(dark ? '#1a1305' : '#ffd21f'); floorMat.color.set(dark ? '#8a5122' : '#e2b077'); hall.userData.riser.color.set(dark ? '#74411a' : '#cf9355'); wallMat[0].color.set(dark ? '#4a2d10' : '#ffcb2e'); wallMat[1].color.set(dark ? '#5a3815' : '#ffd95e');
    hemi.intensity = dark ? 0.5 : 0.8; sun.intensity = dark ? 1.9 : 1.75; scene.fog = null;
  }

  // ---------------- 악보 → 움직임
  function setPerf(perf) {
    tl = {}; words = perf ? perf.words : []; if (!perf) return; const by = {};
    for (const n of perf.notes) { const I = ORCH.INST[n.i], id = I.fam === 'string' ? I.id + (n.p || 0) : I.id, L = by[id] || (by[id] = new Map()), k = Math.round(n.t * 100), e = L.get(k); if (!e) L.set(k, {t: n.t, d: n.d, v: n.v, m: n.m}); else { e.d = Math.max(e.d, n.d); if (n.v > e.v) { e.v = n.v; e.m = n.m; } } }
    for (const id in by) { const I = ORCH.INST.find(i => id === i.id || i.fam === 'string' && id.slice(0, -1) === i.id); tl[id] = [...by[id].values()].sort((a, b) => a.t - b.t); tl[id].forEach((e, k) => { e.k = k; e.x = (e.m - I.lo) / (I.hi - I.lo); }); }
  }
  const find = (L, t) => { let a = 0, b = L.length; while (a < b) { const m = (a + b) >> 1; L[m].t <= t ? a = m + 1 : b = m; } return a - 1; };
  let last = 0, lastPuff = {};
  function frame(now, playing) { // now: 연주 시각(초)
    if (!R) return; const T = performance.now() / 1000, dt = clamp(T - last, 0.001, 0.1); last = T; const k = 1 - Math.exp(-dt * 26), slow = 1 - Math.exp(-dt * 7), amp = calm ? 0.35 : 1;
    const wi = playing ? find(words, now) : -1, wd = wi >= 0 ? words[wi] : null, wp = wd ? clamp((now - wd.t) / Math.max(0.08, wd.e - wd.t), 0, 1) : 0, wdir = wi % 2 ? 1 : -1, sweep = wd ? wdir * (ease(wp) * 2 - 1) : 0;
    for (const p of players) {
      const off = muted.has(p.id), wait = !!resting && resting.has(p.line), L = !off && !wait && playing ? tl[p.line] : null, i = L ? find(L, now - p.flip) : -1, e = i >= 0 ? L[i] : null, age = e ? now - p.flip - e.t : 9, on = !!e && age < e.d + 0.06, hit = e ? e.v * Math.exp(-age * 14) : 0, ph = e ? clamp(age / Math.max(0.04, e.d), 0, 1) : 0, par = e && e.k % 2 ? 1 : -1;
      p.act += ((on ? 0.35 + 0.65 * e.v : 0) - p.act) * (on ? k : slow); if (p.gray) p.gray.value += ((wait ? 1 : 0) - p.gray.value) * (1 - Math.exp(-dt * 4)); p.ready += ((playing && !off && !wait ? 1 : 0) - p.ready) * slow; const B = p.B, a = p.act * amp, idle = calm ? 0 : Math.sin(T * 1.7 + p.seed);
      p.body.position.y = idle * 0.012 + a * 0.05 * Math.abs(Math.sin(now * 7 + p.seed)); p.body.rotation.z = a * 0.11 * Math.sin(now * 3.1 + p.seed) + (off ? 0.16 : 0); p.body.rotation.x = off ? 0.2 : a * 0.05 * Math.sin(now * 4.3 + p.seed);
      const sq = B.kind === 'wind' || B.kind === 'slide' ? hit * 0.09 * amp : hit * 0.035 * amp; p.body.scale.set(1 + sq, 1 - sq * 0.7, 1 + sq);
      // 눈: 쉬는 악기는 잠들고, 나머지는 가끔 깜빡인다
      p.blink -= dt; if (p.blink < -0.12) p.blink = 1.5 + Math.random() * 4; const lid = off ? 0.1 : p.blink < 0 && !calm ? 0.1 : 1; for (const o of p.eyes) o.scale.y = lid;
      p.mouth.scale.set(B.kind === 'wind' || B.kind === 'slide' ? 0.7 : 1 + a * 0.3, B.kind === 'wind' || B.kind === 'slide' ? 1 : 0.6 + a * 1.5, 1);
      const low = 1 - p.ready, big = B.kind === 'keys' || B.kind === 'pluck' || B.kind === 'mallet' || !!B.neck && B.up > 0; if (!big) { p.inst.position.set(B.at.x, B.at.y - low * 0.16, B.at.z + low * 0.03); p.inst.quaternion.copy(p.q0); p.inst.rotateX(low * (B.kind === 'bow' ? 0.12 : 0.22) - a * 0.05 * Math.sin(now * 5 + p.seed)); }
      const hl = tA2.copy(B.hands[0]), hr = tB2; if (B.hands[1]) hr.copy(B.hands[1]);
      if (B.kind === 'bow') { // 음절마다 활을 바꾸고, 연타는 잘게 떨어 긋는다
        const s = clamp(sweep * 0.72 * amp + (on ? par * (ph * 2 - 1) * 0.16 * amp : 0), -1, 1) * p.ready, mid = B.len * 0.5, lift = on ? 0 : 0.05 + low * 0.1; B.pos = (B.pos || 0) + (s - (B.pos || 0)) * k;
        const frog = B.dir * (mid + B.pos * B.len * 0.36); B.bow.position.set(frog, B.by, B.bz + lift); B.bow.rotation.set(0, 0, low * 0.35 * -B.dir); if (B.dir < 0) B.bow.scale.x = 1; else B.bow.scale.x = -1; hr.set(frog, B.by - 0.03, B.bz + lift + 0.04);
        const t = e ? clamp(e.x, 0, 1) : 0.2; hl.y = B.neck[0] + (B.neck[1] - B.neck[0]) * t; hl.x += on ? 0.012 * Math.sin(now * 38) * amp : 0;
      } else if (B.kind === 'slide') { const t = e ? 0.5 - 0.5 * Math.cos(e.m * 1.7) : 0; B.sp = (B.sp || 0) + (t * 0.36 * p.ready - (B.sp || 0)) * k; B.slide.position.z = B.sp; hr.z += B.sp; }
      else if (B.kind === 'wind') { const f = on ? 0.035 * amp : 0; hl.y += f * Math.sin(now * 31 + 1); hr.y += f * Math.sin(now * 27); }
      else if (B.kind === 'pluck') { const t = e ? e.x : 0.5, z = 1.12 - 0.5 * t, c = hit * 0.3 * amp; const h = par > 0 ? hl : hr; hl.z = z + 0.05; hr.z = z - 0.1; h.x += (h === hl ? 1 : -1) * c; h.z -= c * 0.6; hl.y += 0.12 * Math.sin(now * 5) * a; hr.y += 0.12 * Math.cos(now * 4.3) * a; if (low > 0.01) { hl.lerp(REST[0], low); hr.lerp(REST[1], low); } }
      else if (B.kind === 'mallet') { // 두 채를 번갈아 친다: 칠 음판(북) 위로 가서 내려친다
        const t = e ? clamp(e.x, 0, 1) : 0.5, mine = par > 0 ? 0 : 1, up = Math.max(0, 1 - hit * 1.8);
        [hl, hr].forEach((h, s) => { const near = s === mine && e, d = near && B.drums ? B.drums[Math.min(3, Math.floor(t * 4))] : null, tx = near ? (d ? d.x : B.span * (1 - 2 * t)) : h.x, tz = d ? d.z : 1.05; if (near) { h.x = clamp(tx, -0.95, 0.95) * 0.8; h.z = tz - 0.42; } h.y = -0.17 + (near ? up * 0.13 : 0.14) * p.ready * amp; });
      }
      else if (B.kind === 'keys') { const t = e ? e.x : 0.5, up = Math.max(0, 1 - hit * 1.6) * 0.16 * (on ? 1 : 0.3) * p.ready, kw = B.kw || 1; hl.x = (0.62 - 0.45 * t + 0.05 * par * a) * kw; hr.x = (0.1 - 0.72 * t - 0.05 * par * a) * kw; hl.y += par > 0 ? up * 0.25 : up; hr.y += par > 0 ? up : up * 0.25; if (low > 0.01) { hl.lerp(REST[0], low); hr.lerp(REST[1], low); } }
      p.inst.updateMatrix(); for (const h of [hl, hr]) { h.applyMatrix4(p.inst.matrix); if (p.inst.parent === p.root) { p.body.updateMatrix(); h.applyMatrix4(tM.copy(p.body.matrix).invert()); } } arm(p.hands[0], hl, k); arm(p.hands[1], hr, k); if (p.sticks) p.sticks.forEach((g, s) => { g.position.copy(p.hands[s].p); g.rotation.set(0.24 - (p.hands[s].p.y + 0.17) * 1.6, 0, 0); });
      // 센 음에서는 음표가 떠오른다
      if (on && !calm && e.v > 0.35 && age < 0.05 && T - (lastPuff[p.id] || 0) > 0.42 + 0.25 * Math.sin(p.seed)) { const f = ORCH.INST.find(I => I.id === p.id).fam, m = (puffs[f] || puffs.perc).find(o => o.age > 1.2); if (m) { lastPuff[p.id] = T; m.age = 0; m.visible = true; m.home = p.root.position.clone().add(V((Math.random() - 0.5) * 0.7, 0.75, 0.1)); m.sw = Math.random() * 6; } }
    }
    for (const f in puffs) for (const m of puffs[f]) if (m.visible) { m.age += dt; const t = m.age / 1.2; if (t >= 1) { m.visible = false; continue; } m.position.set(m.home.x + 0.18 * Math.sin(m.sw + t * 5), m.home.y + 1.15 * t, m.home.z); m.rotation.z = 0.25 * Math.sin(m.sw + t * 6); m.scale.setScalar(Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.08)) * 1.15 * (shot && shot.puff || 1) + 0.001); }
    // 지휘자: 음절이 시작될 때 지휘봉이 바닥을 찍고 튀어 오른다
    const c = conductor, bt = wd ? now - wd.t : 9, dip = Math.exp(-bt * 9), side = [0, -0.34, 0.3, 0][(wi + 4) % 4], act = playing ? 1 : 0; c.ready = (c.ready || 0) + (act - (c.ready || 0)) * slow; const r = c.ready, I = calm ? 0 : Math.sin(T * 1.5);
    c.body.position.y = 0.01 * I - 0.045 * dip * r * amp; c.body.rotation.z = r * amp * 0.09 * Math.sin(now * 2.3); c.body.rotation.y = r * amp * 0.24 * Math.sin(now * 1.15);
    tA2.set(0.5 + 0.34 * r, -0.36 + r * (0.52 + 0.24 * Math.sin(now * 2.6) * amp - 0.12 * dip), 0.36 + 0.12 * r); arm(c.hands[0], tA2, k * 0.6);
    tB2.set(-0.52 - r * (0.34 + side * amp), -0.36 + r * (0.86 - 0.62 * dip * amp), 0.38 + 0.12 * r); arm(c.hands[1], tB2, k); c.baton.position.copy(c.hands[1].p); c.baton.rotation.set(0.5 - 0.5 * dip * r, 0, 0.35 + r * (0.35 + 0.75 * dip * amp));
    c.blink -= dt; R.render(scene, cam); if (playing && !shot) pace(dt);
  }
  const tA2 = V(0, 0, 0), tB2 = V(0, 0, 0), tM = new THREE.Matrix4(), REST = [V(0.3, -0.38, 0.52), V(-0.3, -0.38, 0.52)];
  // 느린 기기에서는 해상도부터 낮춘다
  let acc = 0, cnt = 0; function pace(dt) { acc += dt; if (++cnt < 45) return; const ms = acc / cnt * 1000; acc = cnt = 0; if (ms > 30 && ratio > 1) { ratio = Math.max(1, ratio * 0.72); R.setPixelRatio(ratio); R.setSize(W, H, false); } else if (ms > 40 && sun.castShadow) sun.castShadow = false; }

  return {
    init(cv) {
      try { canvas = cv; R = new THREE.WebGLRenderer({canvas: cv, antialias: true, powerPreference: 'high-performance'}); } catch (e) { R = null; return false; }
      ratio = Math.min(2, devicePixelRatio || 1); R.outputColorSpace = THREE.SRGBColorSpace; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(26, 1, 0.5, 120); build(); sun.shadow.mapSize.setScalar(innerWidth < 700 ? 1024 : 2048);
      const q = matchMedia('(prefers-reduced-motion: reduce)'); calm = q.matches; q.addEventListener('change', () => { calm = q.matches; }); return true;
    },
    resize, theme, turn, look, rest, set: () => ({scene, cam, R, hall, wall, sun, hemi, conductor, players}), setPerf, frame, setMuted: s => { muted = s; }, get calm() { return calm; },
    // 이름표 자리: 연주자마다 머리 바로 위 (화면 픽셀)
    spots() { return players.map(p => { tmp.copy(p.root.position); tmp.y += p.top; tmp.project(cam); return {id: p.id, n: p.nth, x: (tmp.x + 1) * W / 2, y: (1 - tmp.y) * H / 2}; }); },
    // 얼굴 자리: 이름표가 얼굴을 가리지 않게
    faces() { return players.map(p => { tmp.copy(p.root.position); tmp.y += 0.1; tmp.project(cam); const x = (tmp.x + 1) * W / 2, y = (1 - tmp.y) * H / 2; tmp.copy(p.root.position); tmp.y += 0.72; tmp.project(cam); return {x, y, r: Math.abs(y - (1 - tmp.y) * H / 2)}; }); },
    // 몸이 겹친 자리에서는 앞에 보이는 연주자를 고른다
    pick(x, y) { let best = null, bd = 1; for (const p of players) { tmp.copy(p.root.position).project(cam); const px = (tmp.x + 1) * W / 2, py = (1 - tmp.y) * H / 2; tmp.copy(p.root.position); tmp.y += 0.85; tmp.project(cam); const r = Math.max(22, Math.abs(py - (1 - tmp.y) * H / 2)), q = Math.hypot(x - px, y - py) / r, d = q < 0.85 ? p.root.position.distanceTo(cam.position) - 1000 : q; if (d < bd) { bd = d; best = p.id; } } return best; },
    debug: () => ({calls: R.info.render.calls, tris: R.info.render.triangles, ratio})
  };
})();
