// 말하는 오케스트라 엔진: 글자 → 표준 발음 → 억양·길이 → 음절 소리 프레임 → 14개 악기 총보 → 소리
// 앞부분(발음·억양·음절 DB)은 말하는 피아노와 같고, '관현악 편성'부터가 오케스트라 전용이다.
const ORCH = (() => {
  const KLO = 33, KHI = 124, NK = KHI - KLO + 1, NB = 23;       // 음절 DB의 주파수 눈금: A1~E9(10.5kHz) 반음, 소음은 4반음씩 23대역
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const KF = Array.from({length: NK}, (_, k) => hz(KLO + k));
  const OPT = {
    rate: 1.7,        // 말 속도 (말하는 피아노와 같음)
    f0db: 170,        // 목소리 높이(Hz)
    prosody: 'model', // model: 문장 낭독에서 배운 말투, ktobi: 규칙
    tempo: 1.2,       // 자연 낭독보다 조금 천천히
    flux: 1,          // 변하는 소리를 지키는 정도 (0 = 고르게 압축)
    minV: 7,          // 아주 짧은 모음을 알아듣게 늘여 주는 정도(10ms)
    legato: 3,      // 앞 음절의 음을 이어 맡으려는 정도 (0 = 음절마다 새로)
    lilt: 1.1, dyn: 0.8, stop: 0.4,   // 억양 폭, 음절 세기 차이, 문장 사이 쉼(초)
    range: 10, wordGap: 0, apLen: 1.15, ipLen: 1.7, larUp: 1.2, lateral: true, medial: true,
    pre: 2,           // 고음 강조 dB/옥타브 (500Hz 위)
    beta: 0.5,        // 분해 기준 (0 = 비율 오차, 1 = 절대 오차)
    it1: 30, it2: 12, // 분해 반복 횟수
    pluck: 0.03,      // 모음이 터지는 순간 하프·피아노가 맡는 몫
    rehearse: 8, fix: 0.7,   // 리허설 횟수와 한 번에 고치는 정도
    div: 1,           // 악기마다 동시에 내는 음 수 배율
    noise: 1.2,         // 숨소리·활 소리 세기
    mute: []
  };

  // ---------------- 한글 분해
  const CHO = ['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h'];
  const JUNG = ['a','e','ya','ye','eo','e','yeo','ye','o','wa','we','we','yo','u','weo','we','wi','yu','eu','ui','i'];
  const JONG = ['','g','kk','gs','n','nj','nh','d','l','lg','lm','lb','ls','lt','lp','lh','m','b','bs','s','ss','ng','j','ch','k','t','p','h'];
  const SPLIT = {gs:['g','s'],nj:['n','j'],nh:['n',''],lg:['l','g'],lm:['l','m'],lb:['l','b'],ls:['l','s'],lt:['l','t'],lp:['l','p'],lh:['l',''],bs:['b','s']};
  const NEUT = {g:'K',kk:'K',gs:'K',lg:'K',k:'K', n:'N',nj:'N',nh:'N', d:'T',s:'T',ss:'T',j:'T',ch:'T',t:'T',h:'T',
                l:'L',ls:'L',lt:'L',lh:'L',lb:'L', lm:'M',m:'M', b:'P',bs:'P',lp:'P',p:'P', ng:'NG'};
  const TENSE = {g:'kk',d:'tt',b:'pp',s:'ss',j:'jj'};
  const ASP = {g:'k',d:'t',b:'p',j:'ch'};
  const LATIN = {a:'a',b:'b',c:'k',d:'d',e:'e',f:'p',g:'g',h:'h',i:'i',j:'j',k:'k',l:'r',m:'m',n:'n',o:'o',p:'p',
                 q:'k',r:'r',s:'s',t:'t',u:'eo',v:'b',w:'w',x:'k',y:'i',z:'j'};

  function vowelSeq(j) {
    const map = {ya:['y','a'],ye:['y','e'],yeo:['y','eo'],yo:['y','o'],yu:['y','u'],wa:['w','a'],we:['w','e'],
                 weo:['w','eo'],wi:['w','i'],ui:['eu','i']};
    return map[j] || [j];
  }

  // 텍스트 → [{p, ci, w, ph, q}]  (p 음소, ci 글자 위치, w 단어 번호, ph 구 번호)
  // 영문자·숫자는 한글 읽기로 (DB 모드)
  const SPELL = {a:'에이',b:'비',c:'씨',d:'디',e:'이',f:'에프',g:'지',h:'에이치',i:'아이',j:'제이',k:'케이',l:'엘',m:'엠',
                 n:'엔',o:'오',p:'피',q:'큐',r:'알',s:'에스',t:'티',u:'유',v:'브이',w:'더블유',x:'엑스',y:'와이',z:'지',
                 0:'영',1:'일',2:'이',3:'삼',4:'사',5:'오',6:'육',7:'칠',8:'팔',9:'구'};
  // 텍스트 → 음절 단위 + 표준 발음 규칙 적용 결과
  function syllableUnits(text, spell) {
    const units = [];
    const chars = [...text];
    const addSyl = (c, ci) => { const k = c - 0xAC00;
      units.push({t:'syl', ci, ch:String.fromCharCode(c), cho:CHO[Math.floor(k/588)], ji:Math.floor((k%588)/28), jung:JUNG[Math.floor((k%588)/28)], jong:JONG[k%28]}); };
    // 1) 음절/문자 → 단위
    chars.forEach((ch, ci) => {
      const c = ch.codePointAt(0);
      if (c >= 0xAC00 && c <= 0xD7A3) {
        addSyl(c, ci);
      } else if (spell && SPELL[ch.toLowerCase()] !== undefined) {
        for (const h of SPELL[ch.toLowerCase()]) addSyl(h.codePointAt(0), ci);
      } else if (/[a-zA-Z]/.test(ch)) {
        units.push({t:'lat', ci, p:LATIN[ch.toLowerCase()]});
      } else if (/[.!?,~…;:]/.test(ch)) {
        units.push({t:'punct', ci, q: ch === '?', ch});
      } else if (ch === '\n' || ch === '\r') {
        // 줄바꿈은 마침표처럼 끊어 읽기 (이미 문장부호로 끝났으면 그대로)
        let k = units.length - 1; while (k >= 0 && units[k].t === 'space') k--;
        if (k >= 0 && units[k].t !== 'punct') units.push({t:'punct', ci, q: false, ch: '.'});
        else units.push({t:'space', ci});
      } else if (/\s/.test(ch)) {
        units.push({t:'space', ci});
      }
    });
    // 2) 표준 발음법 (조항 번호는 국립국어원 「표준 발음법」)
    const isSyl = v => v && v.t === 'syl';
    const STOPS = ['K', 'T', 'P'];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.t !== 'syl') continue;
      if (!u.jong) { u.coda = ''; continue; }
      const n1 = units[i + 1];
      const nx = isSyl(n1) ? n1 : null;                                          // 같은 낱말의 다음 음절
      const nxw = !nx && n1 && n1.t === 'space' && isSyl(units[i + 2]) ? units[i + 2] : null;  // 띄어쓰기 너머 다음 낱말
      const J = u.jong, sp = SPLIT[J];
      if (nx) {
        if (nx.cho === '' && J !== 'ng') {
          // 13·14항 연음: 받침이 다음 음절 첫소리로. 겹받침은 뒤엣것만(ㅅ은 된소리: 값이→갑씨)
          let mv;
          if (sp) { const [a, b] = sp; if (b === '') { u.coda = ''; mv = a; } else { u.coda = NEUT[a]; mv = b === 's' ? 'ss' : b; } }
          else { u.coda = ''; mv = J === 'h' ? '' : J; }                           // 12항 4: ㅎ 탈락 (좋아→조아)
          if (mv === 'l') mv = 'r';                                               // 모음 사이 ㄹ은 탄설음 (말이→마리)
          if (nx.ji === 20) { if (mv === 'd') mv = 'j'; else if (mv === 't') mv = 'ch'; }   // 17항 구개음화 (같이→가치, 굳이→구지)
          nx.cho = mv; continue;
        }
        if (nx.cho === 'h') {                                                     // 12항 격음화: 받침 + ㅎ
          if (sp && ASP[sp[1]]) { u.coda = NEUT[sp[0]]; nx.cho = ASP[sp[1]]; continue; }   // 밝히다→발키다, 앉히다→안치다
          if (J === 'j' || J === 'ch') { u.coda = ''; nx.cho = 'ch'; continue; }  // 꽂히다→꼬치다
          const c0 = NEUT[J];
          if (STOPS.includes(c0)) {
            u.coda = ''; nx.cho = {K:'k', T:'t', P:'p'}[c0];
            if (c0 === 'T' && nx.ji === 20) nx.cho = 'ch';                        // 17항: 닫히다→다치다
            continue;
          }
        }
        if (['h', 'nh', 'lh'].includes(J)) {                                       // 12항: ㅎ 받침 + 자음
          if (ASP[nx.cho]) { nx.cho = ASP[nx.cho]; u.coda = J === 'h' ? '' : NEUT[J]; continue; }   // 놓고→노코, 많다→만타
          if (nx.cho === 's') { nx.cho = 'ss'; u.coda = J === 'h' ? '' : NEUT[J]; continue; }       // 닿소→다쏘
        }
        let c = NEUT[J];
        if (J === 'lb' && u.cho === 'b' && u.ji === 0) c = 'P';                  // 10항 다만: 밟다→밥따
        // 11항 다만: 용언 어간 ㄺ + ㄱ → ㄹ (맑게→말께, 읽고→일꼬). 명사(닭·흙·칡·삵)는 제외 (흙과→흑꽈, 닭고기→닥꼬기)
        if (J === 'lg' && nx.cho === 'g' && !'닭흙칡삵'.includes(u.ch)) { u.coda = 'L'; nx.cho = 'kk'; continue; }
        if (nx.cho === 'r' && ['K', 'T', 'P', 'M', 'NG'].includes(c)) nx.cho = 'n';      // 19항 ㄹ의 비음화 (담력→담녁, 막론→망논)
        if (['n', 'm'].includes(nx.cho) && STOPS.includes(c)) c = {K:'NG', T:'N', P:'M'}[c];   // 18항 비음화 (국물→궁물)
        else if (STOPS.includes(c) && TENSE[nx.cho]) nx.cho = TENSE[nx.cho];      // 23항 경음화 (학교→학꾜)
        else if (['nj', 'lm', 'lb', 'lt'].includes(J) && ['g', 'd', 's', 'j'].includes(nx.cho)) nx.cho = TENSE[nx.cho];  // 24·25항: 앉다→안따, 넓다→널따
        if (c === 'N' && nx.cho === 'r') c = 'L';                                   // 20항 유음화 (신라→실라)
        if (c === 'L' && nx.cho === 'n') nx.cho = 'r';                              //            (칼날→칼랄)
        if (c === 'L' && nx.cho === 'r') nx.cho = 'l';                              // ㄹㄹ은 설측음 [l]
        u.coda = c; continue;
      }
      let c = NEUT[J];
      if (nxw) {                                                                   // 띄어 쓴 낱말 사이 (이어 말할 때)
        if (nxw.cho === '' && [0, 4, 8, 13, 16].includes(nxw.ji) && J !== 'ng' && J !== 'h') {
          nxw.cho = {K:'g', T:'d', P:'b', N:'n', M:'m', L:'r'}[c]; u.coda = ''; nxw.linked = true; continue;   // 15항: 옷 안→오 단
        }
        if (nxw.cho === 'h' && STOPS.includes(c)) { nxw.cho = {K:'k', T:'t', P:'p'}[c]; u.coda = ''; nxw.linked = true; continue; }  // 12항 붙임: 못 해→모 태
        if (nxw.cho === 'r' && ['K', 'T', 'P', 'M', 'NG'].includes(c)) nxw.cho = 'n';
        if (['n', 'm'].includes(nxw.cho) && STOPS.includes(c)) { c = {K:'NG', T:'N', P:'M'}[c]; nxw.linked = true; }  // 18항 붙임: 밥 먹어→밤 머거
      }
      u.coda = c;
    }
    // 5항 모음: 자음 + ㅢ → [ㅣ] (희망→히망, 무늬→무니), 져·쪄·쳐 → [저·쩌·처]
    for (const u of units) {
      if (u.t !== 'syl') continue;
      if (u.ji === 19 && u.cho !== '') { u.ji = 20; u.jung = JUNG[20]; }
      if (u.ji === 6 && ['j', 'jj', 'ch'].includes(u.cho)) { u.ji = 4; u.jung = JUNG[4]; }
    }
    return units;
  }

  // ======================= 억양(서울말 K-ToBI) + 음절 길이 리듬 =======================
  // 강세구(AP) = 어절(한 음절 어절은 다음 어절과 묶음): 기본 가락 T H … L Ha
  //   T = 강세구 첫소리가 거센소리·된소리·ㅅ·ㅎ이면 높게(H), 아니면 낮게(L)
  // 억양구(IP) = 문장부호까지: 마지막 음절에 경계 성조 (평서 L%, 물음 H%, 쉼표 이어짐 H%)
  const LARYNGEAL = new Set(['k', 't', 'p', 'ch', 'kk', 'tt', 'pp', 'jj', 'ss', 's', 'h']);
  const FORTIS = new Set(['k', 't', 'p', 'ch', 'kk', 'tt', 'pp', 'jj']);
  function prosodyPlan(units) {
    const words = [], ipEnd = {}; let cur = null, ip = 0;
    for (const u of units) {
      if (u.t === 'syl' || u.t === 'lat') { if (!cur) { cur = {sy: [], ip}; words.push(cur); } cur.sy.push(u); }
      else if (u.t === 'space') cur = null;
      else if (u.t === 'punct') { if (words.length && words[words.length - 1].ip === ip) { ipEnd[ip] = u.ch; ip++; } cur = null; }
    }
    const aps = [];
    for (const w of words) {
      const prev = aps[aps.length - 1];
      if (prev && prev.merge && prev.ip === w.ip) { prev.sy.push(...w.sy); prev.merge = false; continue; }
      aps.push({sy: [...w.sy], ip: w.ip, merge: w.sy.length === 1});
    }
    const plan = new Map(), kOf = {}, R = OPT.range;
    aps.forEach((ap, a) => {
      const k = kOf[ap.ip] = (kOf[ap.ip] ?? -1) + 1;                      // 억양구 안에서 몇 번째 강세구인지
      const n = ap.sy.length, lastAP = a === aps.length - 1 || aps[a + 1].ip !== ap.ip;
      const r = R * Math.pow(0.85, k), b = -0.7 * k - 0.5 * ap.ip;         // 뒤로 갈수록 낮고 좁게 (하강·내리막)
      const T = LARYNGEAL.has(ap.sy[0].cho) ? 0.9 * r : 0;
      const tg = n === 1 ? [T || 0.8 * r] : n === 2 ? [T, 0.9 * r] : n === 3 ? [T, 0.55 * r, 0.9 * r]
        : [T, r, ...Array.from({length: n - 4}, (_, j) => r + (0.15 * r - r) * (j + 1) / (n - 3)), 0.15 * r, 0.9 * r];
      ap.sy.forEach((u, j) => {
        let v0 = b + tg[j], v1 = v0, bt = null;
        const ipFinal = lastAP && j === n - 1;
        if (ipFinal) {
          bt = ipEnd[ap.ip] || '.';
          if (bt === '?') { v0 = b + 0.1 * r; v1 = b + r + 3; }                // 물음: 크게 올림
          else if (bt === ',') { v0 = b + 0.2 * r; v1 = b + 0.9 * r; }         // 이어짐: 조금 올림
          else if (bt === '!') { v0 = b + r; v1 = b - 2; }                      // 느낌: 높은 데서 떨어뜨림
          else { v0 = b + 0.2 * r; v1 = b - 2.5; }                              // 평서: 내림
        }
        plan.set(u, {apInit: j === 0, apFinal: j === n - 1, ipFinal, bt, v0, v1, lar: LARYNGEAL.has(u.cho)});
      });
    });
    return plan;
  }
  // 음절 길이(ms, 말 속도 1배): 첫소리 + 모음 + 받침
  function sylDur(u, info, next) {
    const c = u.cho, init = info && info.apInit && !u.linked;
    const ON = {'':0, n:50, m:50, r: init ? 45 : 25, l:60, g: init ? 70 : 45, d: init ? 70 : 45, b: init ? 70 : 45, j: init ? 85 : 60,
                kk:100, tt:100, pp:100, jj:105, k:105, t:105, p:105, ch:115, s:95, ss:115, h: init ? 65 : 35};
    const ji = u.ji;
    let vo = 105 * ([13, 18, 20].includes(ji) ? 0.88 : [0, 1, 4, 5, 8].includes(ji) ? 1.05 : 1)   // ㅜㅡㅣ 짧게, ㅏㅐㅓㅔㅗ 길게
             + ([2, 3, 6, 7, 9, 10, 11, 12, 14, 15, 16, 17, 19].includes(ji) ? 25 : 0);           // 이중모음
    if (FORTIS.has(c) || c === 's' || c === 'ss') vo *= 0.9;                                       // 거센·된소리 뒤 모음 짧게
    const nf = next && FORTIS.has(next.cho);
    if (!u.coda && nf) vo *= 0.88;                                                                 // 거센·된소리 앞 모음 짧게
    let co = !u.coda ? 0 : ['N', 'M', 'NG'].includes(u.coda) ? 55 : u.coda === 'L' ? 50 : 50 * (nf ? 0.7 : 1);
    if (info && info.ipFinal) { const f = OPT.ipLen * (info.bt === '?' ? 1.12 : 1); vo *= f; co *= f; }   // 문장 끝 늘임
    else if (info && info.apFinal) { vo *= OPT.apLen; co *= OPT.apLen; }                          // 강세구 끝 늘임
    return {on: ON[c] ?? 50, vo, co};
  }
  // 음높이 조절점 → 프레임별 반음값 (선형 보간)
  function f0Points(spans) {             // spans: [{s, e, info}] 프레임 단위
    const pts = [];
    for (const {s, e, info} of spans) {
      if (!info) continue;
      const len = e - s;
      if (info.ipFinal) { pts.push([s + 0.2 * len, info.v0], [e, info.v1]); continue; }
      if (info.lar) pts.push([s + 0.12 * len, info.v0 + OPT.larUp]);          // 거센·된소리·ㅅ·ㅎ 뒤 순간적으로 높음
      pts.push([s + 0.5 * len, info.v0]);
    }
    return pts;
  }
  function interpPts(pts, i) {
    if (!pts.length) return 0;
    if (i <= pts[0][0]) return pts[0][1];
    for (let k = 1; k < pts.length; k++) if (i <= pts[k][0]) { const [a, va] = pts[k - 1], [b, vb] = pts[k]; return va + (vb - va) * (i - a) / Math.max(1e-6, b - a); }
    return pts[pts.length - 1][1];
  }

  // 표준 발음 결과를 한글로 (확인용): 같이 → 가치
  function pronounce(text) {
    const CODA_J = {'':0, K:1, N:4, T:7, L:8, M:16, P:17, NG:21};
    return syllableUnits(text, false).map(u => u.t === 'syl'
      ? String.fromCharCode(0xAC00 + (CHO.indexOf(u.cho === 'l' ? 'r' : u.cho) * 21 + u.ji) * 28 + CODA_J[u.coda || ''])
      : u.t === 'space' ? ' ' : u.t === 'punct' ? u.ch : '').join('');
  }

  // ======================= 말투 모델 =======================
  // 같은 목소리가 1,300문장을 통째로 읽은 것을 음절마다 정렬해 배운 작은 순환 신경망(양방향 GRU 2층, 48칸).
  // 음절마다 첫소리·모음 길이, 음높이 3점, 세기, 뒤따르는 쉼을 낸다. (tools/prosody/)
  let NET = null;
  function setProsody(j) {
    NET = {};
    for (const k in j) {
      const bin = typeof atob === 'function' ? atob(j[k].d) : Buffer.from(j[k].d, 'base64').toString('latin1'), a = new Float32Array(bin.length / 2);
      for (let i = 0; i < a.length; i++) { let v = bin.charCodeAt(2 * i) | bin.charCodeAt(2 * i + 1) << 8; if (v > 32767) v -= 65536; a[i] = v * j[k].s; }
      NET[k] = a;
    }
  }
  function affine(W, b, x) {
    const n = b.length, m = x.length, y = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = b[i]; for (let j = 0; j < m; j++) s += W[i * m + j] * x[j]; y[i] = s; }
    return y;
  }
  function gru(X, l, back) {
    const sf = `_l${l}${back ? '_reverse' : ''}`, Wi = NET['g.weight_ih' + sf], bi = NET['g.bias_ih' + sf], Wh = NET['g.weight_hh' + sf], bh = NET['g.bias_hh' + sf];
    const H = bi.length / 3, out = new Array(X.length), sg = v => 1 / (1 + Math.exp(-v)); let h = new Float32Array(H);
    for (let q = 0; q < X.length; q++) {
      const t = back ? X.length - 1 - q : q, a = affine(Wi, bi, X[t]), b = affine(Wh, bh, h), nh = new Float32Array(H);
      for (let i = 0; i < H; i++) { const r = sg(a[i] + b[i]), z = sg(a[H + i] + b[H + i]), n = Math.tanh(a[2 * H + i] + r * b[2 * H + i]); nh[i] = (1 - z) * n + z * h[i]; }
      out[t] = h = nh;
    }
    return out;
  }
  // 한 문장의 음절들 → 말투. R: [{u, w, ph}], ends: {ph: 문장부호}
  function predictProsody(R, ends) {
    const n = R.length, COD = ['', 'K', 'N', 'T', 'L', 'M', 'P', 'NG'], PU = '.?!,', last = Math.max(...R.map(r => r.ph)), first = R[0].ph;
    let X = R.map((r, i) => {
      const x = new Float32Array(72), one = (a, k) => { x[a + k] = 1; }, wi = R.findIndex(q => q.w === r.w), wl = R.filter(q => q.w === r.w).length;
      const ws = [...new Set(R.filter(q => q.ph === r.ph).map(q => q.w))], k = ws.indexOf(r.w), pu = PU.indexOf(ends[r.ph] || '.');
      one(0, r.u.cho === 'l' ? 19 : CHO.indexOf(r.u.cho)); one(20, r.u.ji); one(41, COD.indexOf(r.u.coda || ''));
      one(49, Math.min(i - wi, 3)); one(53, Math.min(wl - 1 - i + wi, 3)); one(57, Math.min(k, 3)); one(61, Math.min(ws.length - 1 - k, 3)); one(65, pu < 0 ? 0 : pu);
      x[69] = +(r.ph === first); x[70] = +(r.ph === last); x[71] = Math.min(wl, 8) / 8;
      return affine(NET['i.weight'], NET['i.bias'], x).map(Math.tanh);
    });
    for (const l of [0, 1]) { const f = gru(X, l, false), b = gru(X, l, true); X = f.map((v, i) => { const o = new Float32Array(v.length * 2); o.set(v); o.set(b[i], v.length); return o; }); }
    return X.map(x => { const y = affine(NET['o.weight'], NET['o.bias'], x);
      return {on: Math.exp(y[0]) - 1, vo: Math.exp(y[1]), f: [y[2] * 4, y[3] * 4, y[4] * 4], lev: y[5] * 6, brk: y[6] > 0 ? Math.max(4, Math.exp(y[7]) - 1) : 0}; });
  }
  // 음절열에 말투를 붙이고, 자연스러운 자리에만 쉼을 넣는다
  function applyProsody(sy) {
    const out = []; let cur = [], ends = {};
    const flush = () => { if (cur.length) predictProsody(cur, ends).forEach((p, i) => { cur[i].pm = p; }); cur = []; ends = {}; };
    for (const o of sy) { if (o.t === 'syl') cur.push(o); else if (o.end) { ends[o.ph] = o.pc; if (o.pc !== ',') flush(); } }
    flush();
    sy.forEach((o, i) => {
      if (o.t === 'pause' && o.end) { const p = out[out.length - 1]; if (o.pc === ',' && p && p.pm) o.fr = Math.max(8, p.pm.brk) * OPT.tempo; else o.fr = OPT.stop * 100 * OPT.tempo; }
      out.push(o); const nx = sy[i + 1];
      if (o.t === 'syl' && nx && nx.t === 'syl' && nx.w !== o.w && o.pm.brk && !nx.u.linked) out.push({t: 'pause', fr: o.pm.brk * OPT.tempo, ci: o.ci, w: o.w, ph: o.ph});
    });
    return out;
  }

  // ======================= 음절 DB (KPD3) =======================
  // 0~3359: (첫소리 20 × 중성 21 × 받침소리 8), 3360~: 낱말 안 첫소리(19 × 21)
  let DBK = null;
  const CODA_IDX = {'': 0, K: 1, N: 2, T: 3, L: 4, M: 5, P: 6, NG: 7}, MED = 3360;
  function loadDB(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== 'KPD3') throw new Error('bad db');
    const nk = dv.getUint16(4, true), nb = dv.getUint16(6, true), vmin = dv.getFloat32(8, true), n = dv.getUint16(12, true);
    const lut = new Float64Array(256); for (let i = 1; i < 256; i++) lut[i] = Math.pow(10, (vmin + i / 2) / 10);
    const off = new Uint32Array(n), len = new Uint16Array(n);
    for (let i = 0; i < n; i++) { off[i] = dv.getUint32(16 + i * 6, true); len[i] = dv.getUint16(20 + i * 6, true); }
    DBK = {nk, nb, fw: nk + nb, u8, data: 16 + n * 6, off, len, lut};
  }
  function dbFrames(id) {          // 음절/반음절 → [{P,N}] (선형 파워)
    const {u8, data, off, len, lut, nk, nb, fw} = DBK, out = [];
    for (let f = 0; f < len[id]; f++) {
      const b = data + off[id] + f * fw;
      const P = new Float64Array(nk), N = new Float64Array(nb);
      for (let k = 0; k < nk; k++) P[k] = lut[u8[b + k]];
      for (let k = 0; k < nb; k++) N[k] = lut[u8[b + nk + k]];
      out.push({P, N});
    }
    return out;
  }
  // 텍스트 → 발음 음절열 (+ 쉼)
  function toSyllables(text) {
    const units = syllableUnits(text, true), out = [], plan = prosodyPlan(units);
    let word = 0, phrase = 0, last = false;
    const kt = OPT.prosody !== 'none';
    for (const u of units) {
      if (u.t === 'syl') {
        // 받침 ㄹ 뒤 ㄹ은 설측음 [l] 음절(20번째 첫소리)을, 그 밖의 ㄹ은 탄설음 [ɾ] 음절을 쓴다
        let cho = u.cho;
        const lat = cho === 'l' && OPT.lateral && true;
        const ci = lat ? 19 : CHO.indexOf(cho === 'l' ? 'r' : cho), co = CODA_IDX[u.coda || ''];
        out.push({t:'syl', id: (ci * 21 + u.ji) * 8 + co, coda: co > 0, ci: u.ci, w: word, ph: phrase, u, info: plan.get(u)});
        last = true;
      } else if (u.t === 'space' && last) {
        const gap = kt ? OPT.wordGap : 0.05;                         // 이어 말하기: 낱말 사이에 쉼 없음
        if (gap > 0) out.push({t:'pause', dur:gap, ci:u.ci, w:word, ph:phrase});
        word++; last = kt;
      }
      else if (u.t === 'punct') { out.push({t:'pause', dur: kt && u.ch === ',' ? 0.2 : 0.32, ci:u.ci, w:word, ph:phrase, end:true, q:u.q, pc:u.ch}); word++; phrase++; last = false; }
    }
    for (let i = 0; i < out.length; i++) if (out[i].t === 'syl') { const n = out[i + 1]; out[i].next = n && n.t === 'syl' ? n.u : null; }
    const qOf = {}; out.forEach(o => { if (o.end) qOf[o.ph] = o.q; }); out.forEach(o => { o.q = !!qOf[o.ph]; });
    return NET && OPT.prosody === 'model' ? applyProsody(out) : out;
  }
  // 음절 프레임을 목표 길이로: 변화가 큰 구간(자음·전이)은 보존하고 안정 구간(모음 가운데)을 늘이거나 줄인다
  const BW = KF.map(f => f * 0.0595), BN = Array.from({length: NB}, (_, b) => KF[b * 4 + 2] * 0.238);
  const fE = f => { let e = 0; for (let k = 0; k < NK; k++) e += f.P[k] * BW[k]; for (let b = 0; b < NB; b++) e += f.N[b] * BN[b]; return e; };
  // 시간축 늘이기/줄이기 (이웃 프레임 보간)
  function resample(p, n) {
    if (!p.length || n <= 0) return [];
    if (p.length === n) return p.slice();
    const out = [];
    for (let j = 0; j < n; j++) {
      const pos = Math.max(0, Math.min(p.length - 1, (j + 0.5) * p.length / n - 0.5)), a = Math.floor(pos), b = Math.min(p.length - 1, a + 1), w = pos - a;
      const A = p[a], B = p[b];
      out.push(w < 1e-3 ? A : {P: A.P.map((v, k) => v * (1 - w) + B.P[k] * w), N: A.N.map((v, k) => v * (1 - w) + B.N[k] * w)});
    }
    return out;
  }
  // 소리가 변하는 곳(이중모음의 움직임, 자음과 이어지는 곳, 받침)은 원래 빠르기를 지키고, 가만히 있는 곳을 줄이거나 늘인다
  function resampleFlux(p, n) {
    const m = p.length; if (m < 6 || m === n || !OPT.flux) return resample(p, n);
    const L = p.map(f => { const o = []; let mx = 1e-30; for (let b = 0; b < NB; b++) { let e = f.N[b] * BN[b]; for (let k = b * 4; k < b * 4 + 4; k++) e += f.P[k] * BW[k]; o.push(e); mx = Math.max(mx, e); } return o.map(v => Math.max(-30, 10 * Math.log10(v / mx + 1e-9))); });
    let w = L.map((_, i) => { const a = L[Math.max(0, i - 1)], b = L[Math.min(m - 1, i + 1)]; let s = 0; for (let k = 0; k < NB; k++) s += Math.abs(a[k] - b[k]); return s; });
    w = w.map((v, i) => (w[Math.max(0, i - 1)] + 2 * v + w[Math.min(m - 1, i + 1)]) / 4); const mean = w.reduce((a, b) => a + b, 0) / m || 1;
    w = w.map(v => Math.pow(0.15 + v / mean, OPT.flux));
    const dur = c => n < m ? w.map(v => Math.min(1, c * v)) : w.map(v => 1 + c / v), sum = a => a.reduce((x, y) => x + y, 0);
    let lo = 0, hi = 1e4; for (let q = 0; q < 50; q++) { const c = (lo + hi) / 2; if (sum(dur(c)) < n) lo = c; else hi = c; }
    const D = dur(hi), cum = [0]; for (const v of D) cum.push(cum[cum.length - 1] + v);
    const out = []; let i = 0;
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5) * cum[m] / n; while (i < m - 1 && cum[i + 1] < t) i++;
      const pos = Math.max(0, Math.min(m - 1, i + (t - cum[i]) / Math.max(1e-6, D[i]) - 0.5)), a = Math.floor(pos), b = Math.min(m - 1, a + 1), u = pos - a, A = p[a], B = p[b];
      out.push({P: A.P.map((v, k) => v * (1 - u) + B.P[k] * u), N: A.N.map((v, k) => v * (1 - u) + B.N[k] * u)});
    }
    return out;
  }
  // 음절을 첫소리(모음 핵 앞)·모음 핵(최대 -12dB 이내)·끝(받침·감쇠)으로 나눠 각각 목표 길이(프레임)로.
  // 자음 부분은 녹음 길이의 0.6~1.6배 안에서만 바꿔 자음 소리가 일그러지지 않게 한다
  function warp3(fr, on, vo, co, a0) {
    if (fr.length < 3) return resample(fr, Math.max(1, Math.round(on + vo + co)));
    const en = fr.map(fE); let pk = 0; for (const v of en) pk = Math.max(pk, v);
    let a = en.findIndex(v => v > pk * 0.063), b = en.length - 1; while (b > a && en[b] <= pk * 0.063) b--;
    if (a < 0) { a = 0; b = fr.length - 1; }
    if (a0 && a0 < b) a = a0;
    const P0 = fr.slice(0, a), P1 = fr.slice(a, b + 1), P2 = fr.slice(b + 1);
    const cl = (n0, n1) => n0 === 0 ? 0 : Math.max(Math.round(n0 * (OPT.prosody === 'model' ? 0.45 : 0.6)), Math.min(Math.round(n0 * 1.6), Math.round(n1)));
    const tag = (fs, z) => fs.map(f => ({P: f.P, N: f.N, z}));       // z: 0 첫소리, 1 모음, 2 받침
    return tag(resample(P0, cl(P0.length, on)), 0).concat(tag((OPT.prosody === 'model' ? resampleFlux : resample)(P1, Math.max(3, Math.round(vo))), 1), tag(resample(P2, cl(P2.length, co)), 2));
  }
  // 첫소리 종류: 파열·파찰음은 막힘(무음) 구간이 신호, 공명음(ㄴㄹㅁㅇ, 설측 ㄹ)은 앞 소리와 이어진다
  const STOP_ON = new Set([0, 1, 3, 4, 7, 8, 12, 13, 14, 15, 16, 17]);
  const SON_ON = new Set([2, 5, 6, 11, 19]);
  // 따로 읽힌 음절의 앞뒤 약한 구간(시작 전 무음, 끝 페이드)을 잘라 음절 사이 틈을 없앤다
  function trimSyl(fr, onset) {
    let en = fr.map(fE), pk = 0, pi = 0;
    en.forEach((v, i) => { if (v > pk) { pk = v; pi = i; } });
    // TTS 낭독 잡티 정리 (DB 3,360개 중 101개가 해당)
    // ① 가장 큰 소리 뒤에서 끊겼다가(-30dB) 다시 나는 소리 = 터뜨린 받침(걷→거드) 등 → 끊긴 곳에서 자름 (한국어 받침은 터뜨리지 않음)
    let cut = fr.length;
    for (let i = pi + 1; i < fr.length; i++) if (en[i] < pk * 0.001) { if (en.slice(i).some(v => v > pk * 0.01)) cut = i; break; }
    // ② 모음·공명음으로 시작하는 음절에서 본 소리 앞에 끊겨 있는 조각은 버림 (이 → 이|에 로 들리던 원인)
    let start = 0;
    if (onset === 11 || SON_ON.has(onset)) for (let i = pi - 1; i >= 0; i--) if (en[i] < pk * 0.001) { start = i + 1; break; }
    if (start || cut < fr.length) { fr = fr.slice(start, cut); en = en.slice(start, cut); }
    const lead = onset === 5 ? 0.03 : 0.001;                                   // 탄설음은 -15dB, 그 밖은 -30dB 미만 앞부분
    let a = 0; while (a < fr.length - 2 && en[a] < pk * lead) a++;
    if (STOP_ON.has(onset)) a = Math.max(0, a - 2);                            // 파열음은 막힘 20ms 남김
    let b = fr.length - 1; while (b > a + 2 && en[b] < pk * 0.03) b--;         // -15dB 미만 끝 페이드
    const out = fr.slice(a, b + 1);
    // ③ 가장 큰 소리에서 갑자기 끝나면 마지막 3프레임을 줄여 자연스럽게 닫음
    if (out.length > 4 && en[b] > pk * 0.25) {
      [0.12, 0.3, 0.55].forEach((g, k) => { const i = out.length - 1 - k, f = out[i];
        out[i] = Object.assign({}, f, {P: f.P.map(v => v * g), N: f.N.map(v => v * g)}); });
    }
    return out;
  }
  // 두 소리를 모음에서 이어 붙이기: 이음 지점의 음색 차이를 양쪽에 절반씩 나눠 6프레임에 걸쳐 없앤다
  function joinVowel(cv, vc) {
    if (!cv.length || !vc.length) return cv.concat(vc);
    const a = cv[cv.length - 1], b = vc[0], L = 6;
    const lr = (x, y) => (x > 0 && y > 0) ? Math.max(-1.5, Math.min(1.5, Math.log10(x / y))) : 0;
    const gP = a.P.map((v, k) => lr(v, b.P[k])), gN = a.N.map((v, k) => lr(v, b.N[k]));
    const fix = (f, w) => ({P: f.P.map((v, k) => v * Math.pow(10, gP[k] * w)), N: f.N.map((v, k) => v * Math.pow(10, gN[k] * w))});
    return cv.map((f, i) => { const d = cv.length - 1 - i; return d < 3 ? fix(f, -0.5 * (1 - d / 3)) : f; }).concat(vc.map((f, i) => i < L ? fix(f, 0.5 * (1 - i / L)) : f));
  }
  const voStart = (fr, [s, e]) => { for (let i = Math.max(0, s); i < e; i++) if (fr[i] && fr[i].z === 1) return i; return s; };
  function assembleDB(sy) {
    const frames = [];
    const onsetOf = o => Math.floor(Math.floor(o.id / 8) / 21);
    // 이음 길이: 설측 ㄹ은 길게(끊김 없이), 탄설 ㄹ은 짧게(20ms '톡'이 번지지 않게), 그 밖의 공명음 40ms, 장애음 20ms
    const xfOf = (o, prevVoiced) => !prevVoiced ? 0 : onsetOf(o) === 19 ? 5 : onsetOf(o) === 5 ? 2 : SON_ON.has(onsetOf(o)) ? 4 : 2;
    sy.forEach((o, i) => {
      if (o.t === 'pause') {
        const n = Math.round(o.fr || o.dur * OPT.rate / 0.01);
        for (let k = 0; k < n; k++) frames.push({P:null, ci:o.ci, w:o.w, ph:o.ph, q:o.q});
        return;
      }
      const prev = frames.length ? frames[frames.length - 1] : null;
      const c = onsetOf(o), XF = xfOf(o, !!(prev && prev.P));
      let raw = trimSyl(dbFrames(o.id), c), a0 = 0;
      // 낱말 안(앞소리와 이어짐)의 첫소리는 "아+음절"에서 딴 소리로: 아다의 ㄷ은 단독 '다'의 ㄷ과 다르다(울림소리·짧은 막힘)
      if (OPT.medial && prev && prev.P && c !== 11 && c !== 19 && !(o.info && o.info.apInit && !o.u.linked)) {
        const cv = dbFrames(MED + c * 21 + Math.floor(o.id / 8) % 21), en = cv.map(fE), pk = Math.max(...en), be = raw.map(fE), bpk = Math.max(...be);
        const pi = en.indexOf(pk); let mn = 0; for (let i = 0; i < pi; i++) if (en[i] <= en[mn]) mn = i;       // 자음의 가장 약한 순간
        let r = mn; while (r < pi && en[r] < pk * 0.25) r++;                                                       // 모음이 -6dB까지 올라온 곳
        const q = Math.max(0, be.findIndex(v => v > bpk * 0.25));
        if (r > 0) { raw = joinVowel(cv.slice(0, r + 1), raw.slice(q + 1)); a0 = r; }
      }
      // 첫소리·모음 핵·받침을 따로 늘이고 줄여 길이 모델에 맞춘다
      const pm = o.pm, D = pm ? {on: pm.on, vo: Math.hypot(pm.vo, OPT.minV), co: 0} : sylDur(o.u, o.info, o.next), k = pm ? OPT.tempo : OPT.rate / 10;
      let src = warp3(raw, D.on * k, D.vo * k + XF, D.co * k, a0);
      if (pm) {      // 세기: 모음의 가장 큰 순간을 모델이 정한 크기로
        let pk = 1e-30; for (const f of src) if (f.z === 1) pk = Math.max(pk, fE(f));
        const g = Math.pow(10, pm.lev * OPT.dyn / 10) / pk; src = src.map(f => ({P: f.P.map(v => v * g), N: f.N.map(v => v * g), z: f.z}));
      }
      src = src.map(f => Object.assign({ci:o.ci, w:o.w, ph:o.ph, q:o.q, info:o.info, si:i}, f));
      o.f0span = [frames.length - (XF && src.length > XF ? XF : 0), 0];
      if (XF && src.length > XF) {      // 앞 음절 끝과 교차
        for (let k = 0; k < XF; k++) {
          const a = frames[frames.length - XF + k], b = src[k], w = (k + 1) / (XF + 1);
          frames[frames.length - XF + k] = {P: a.P.map((v, j) => v * (1 - w) + b.P[j] * w), N: a.N.map((v, j) => v * (1 - w) + b.N[j] * w), ci: w < 0.5 ? a.ci : b.ci, w: b.w, ph: b.ph, q: b.q, si: w < 0.5 ? a.si : b.si, z: w < 0.5 ? a.z : b.z};
        }
        src.splice(0, XF);
        // 탄설음 ㄹ[ɾ]: 혀끝이 잇몸을 '톡' 치는 순간의 짧은 소리 약화(약 20ms, -9dB)
        if (onsetOf(o) === 5) {
          const j = frames.length - 1, g = [0.22, 0.5];
          [j, j + 1].forEach((q, n) => { const f = q <= j ? frames[q] : src[0]; if (!f) return;
            const nf = Object.assign({}, f, {P: f.P.map(v => v * g[n]), N: f.N.map(v => v * g[n])});
            if (q <= j) frames[q] = nf; else src[0] = nf; });
        }
      }
      frames.push(...src);
      o.f0span[1] = frames.length;
    });
    if (OPT.prosody !== 'none') {
      // K-ToBI 음높이: 음절 조절점 → 프레임 보간 → 반음 양자화 (쉼에서 끊김)
      const segsI = []; let curSeg = [];
      sy.forEach(o => { if (o.t === 'pause') { if (curSeg.length) segsI.push(curSeg); curSeg = []; } else curSeg.push({s: o.f0span[0], e: o.f0span[1], info: o.info, pm: o.pm, vs: o.pm ? voStart(frames, o.f0span) : 0}); });
      if (curSeg.length) segsI.push(curSeg);
      for (const sg of segsI) {
        const pts = sg[0].pm ? sg.flatMap(q => q.pm.f.map((v, k) => [q.vs + (q.e - q.vs) * (k + 0.5) / 3, v * OPT.lilt])) : f0Points(sg); let cur = null;
        for (let i = sg[0].s; i < sg[sg.length - 1].e; i++) {
          const x = frames[i]; if (!x || !x.P) { cur = null; continue; }
          const f0 = OPT.f0db * Math.pow(2, interpPts(pts, i) / 12), m = 69 + 12 * Math.log2(f0 / 440);
          if (cur === null || Math.abs(m - cur) > 0.85) cur = Math.round(m);
          x.f0 = f0; x.f0q = hz(cur);
        }
      }
    }
    return frames;
  }
  // ======================= 관현악 편성 =======================
  // 말소리의 유성음은 기본음 f0와 그 정수배(배음)의 합이다. 악기마다 q번째 배음 자리의 음(q·f0)을 맡아 연주하면
  // 그 악기 소리의 배음(q·2, q·3 …)도 모두 말소리의 배음 자리에 떨어져 한 목소리로 녹아든다.
  // lo~hi: 맡을 수 있는 음(MIDI), max: 동시에 낼 수 있는 음 수(자리 나눔)
  const INST = [
    {id:'flute',    ko:'플루트',       fam:'wood',   lo:60, hi:96, max:4},
    {id:'oboe',     ko:'오보에',       fam:'wood',   lo:58, hi:91, max:3},
    {id:'clarinet', ko:'클라리넷',     fam:'wood',   lo:50, hi:91, max:4},
    {id:'bassoon',  ko:'바순',         fam:'wood',   lo:34, hi:76, max:3},
    {id:'horn',     ko:'호른',         fam:'brass',  lo:34, hi:77, max:3},
    {id:'trumpet',  ko:'트럼펫',       fam:'brass',  lo:53, hi:86, max:3},
    {id:'trombone', ko:'트롬본',       fam:'brass',  lo:34, hi:70, max:2},
    {id:'tuba',     ko:'튜바',         fam:'brass',  lo:28, hi:64, max:1},
    {id:'harp',     ko:'하프',         fam:'pluck',  lo:36, hi:101, max:6, decay:true},
    {id:'piano',    ko:'피아노',       fam:'pluck',  lo:33, hi:108, max:8, decay:true},
    {id:'violin',   ko:'바이올린',     fam:'string', lo:55, hi:100, max:8},
    {id:'viola',    ko:'비올라',       fam:'string', lo:48, hi:86, max:4},
    {id:'cello',    ko:'첼로',         fam:'string', lo:36, hi:76, max:4},
    {id:'bass',     ko:'콘트라베이스', fam:'string', lo:28, hi:64, max:2}
  ];
  const HMAX = 56, FTOP = 9500;
  let META = null, PCM = null;                         // 악기별 {gain, notes:[{m,f,t,d,dec,h}]} / 소리(Float32Array, 44.1kHz)
  function setInstruments(meta, pcm) {
    META = meta; PCM = pcm; NOISE = null;
    for (const k in meta) for (const n of meta[k].notes) n.m2 = 69 + 12 * Math.log2(n.f / 440);
    // 브라우저마다 mp3 앞 여백이 조금씩 달라서, 뜯고 치는 악기는 소리가 시작되는 곳을 직접 찾는다
    for (const I of INST) if (I.decay) for (const n of meta[I.id].notes) { const x = pcm[I.id], a = Math.max(0, Math.round((n.t - 0.03) * SR)), b = Math.min(x.length, a + 5300); let pk = 0; for (let i = a; i < b; i++) pk = Math.max(pk, Math.abs(x[i])); let i = a; while (i < b && Math.abs(x[i]) < pk * 0.04) i++; n.t = Math.max(0, i - 30) / SR; }
  }
  const pickSample = (id, midi) => { let b = 0, bd = 1e9; META[id].notes.forEach((n, k) => { const d = Math.abs(n.m2 - midi); if (d < bd) { bd = d; b = k; } }); return b; };
  // 음 하나의 배음 파워(합 1): 가까운 녹음 두 개 사이를 보간
  function template(id, midi) {
    const N = META[id].notes; let a = 0; while (a < N.length - 1 && N[a + 1].m2 <= midi) a++;
    const b = Math.min(N.length - 1, a + 1), w = b === a ? 0 : Math.max(0, Math.min(1, (midi - N[a].m2) / (N[b].m2 - N[a].m2)));
    return N[a].h.map((v, k) => v * (1 - w) + N[b].h[k] * w);
  }
  // f0에서 쓸 수 있는 (악기, 배음 번호) 모음과 각각의 배음 분포 — 반음의 1/4 단위로 저장
  const atomCache = new Map();
  function atomsAt(f0, kind) {
    const key = kind + Math.round(48 * Math.log2(f0 / 55)); if (atomCache.has(key)) return atomCache.get(key);
    const f = 55 * Math.pow(2, Math.round(48 * Math.log2(f0 / 55)) / 48), at = [], H = Math.min(HMAX, Math.floor(FTOP / f));
    INST.forEach((I, i) => {
      if (OPT.mute.includes(I.id) || (kind === 'pluck') !== !!I.decay) return;
      for (let q = 1; q <= H; q++) {
        const m = 69 + 12 * Math.log2(q * f / 440); if (m < I.lo || m > I.hi) continue;
        const h = template(I.id, m), w = new Float64Array(H); let s = 0;
        for (let n = 1; n * q <= H && n <= h.length; n++) { const v = h[n - 1]; w[n * q - 1] = v; s += v; }
        if (s > 0) at.push({i, q, m, w, s});
      }
    });
    const r = {H, at}; atomCache.set(key, r); return r;
  }
  // 고음 강조(진폭): 사람 귀에 또렷하게 들리는 1~4kHz 포먼트를 살린다
  const boost = f => Math.pow(10, Math.max(0, Math.min(3.2, Math.log2(f / 500))) * OPT.pre / 20);

  // 비음수 분해(곱셈 갱신, β-발산): 목표 파워 T ≈ Σ g·w
  function solve(at, T, H, g, iters) {
    const n = at.length, beta = OPT.beta, V = new Float64Array(H), A = new Float64Array(H), B = new Float64Array(H);
    let tm = 0; for (let h = 0; h < H; h++) tm = Math.max(tm, T[h]);
    const eps = tm * 1e-4 + 1e-30, ex = beta < 1 ? 1 / (2 - beta) : 1;
    for (let it = 0; it < iters; it++) {
      V.fill(eps); for (let k = 0; k < n; k++) if (g[k] > 0) { const w = at[k].w, q = at[k].q; for (let h = q - 1; h < H; h += q) V[h] += g[k] * w[h]; }
      for (let h = 0; h < H; h++) { B[h] = Math.pow(V[h], beta - 1); A[h] = B[h] / V[h] * (T[h] + eps); }
      for (let k = 0; k < n; k++) {
        if (!(g[k] > 0)) continue;
        const w = at[k].w, q = at[k].q; let a = 0, b = 0; for (let h = q - 1; h < H; h += q) { a += w[h] * A[h]; b += w[h] * B[h]; }
        const r = a / (b + 1e-30); g[k] *= ex === 1 ? r : Math.pow(r, ex);
        if (g[k] < tm * 1e-6) g[k] = 0;
      }
    }
    return g;
  }

  // 10ms 프레임 → 유성음 배음 목표 T[h] + 무성음 대역 목표 Z[b]
  const B2 = Array.from({length: NB}, (_, b) => Math.pow(boost(KF[b * 4 + 2]), 2));
  function targets(frames) {
    return frames.map(x => {
      if (!x.P) return null;
      const f0 = x.f0, H = Math.min(HMAX, Math.floor(FTOP / f0)), T = new Float64Array(H), Z = new Float64Array(NB); let e = 0, ne = 0;
      for (let h = 1; h <= H; h++) {
        const f = h * f0, pos = Math.max(0, Math.min(NK - 1.001, 69 + 12 * Math.log2(f / 440) - KLO)), a = Math.floor(pos), w = pos - a;
        const p = Math.pow(Math.max(x.P[a], 1e-30), 1 - w) * Math.pow(Math.max(x.P[a + 1], 1e-30), w);
        T[h - 1] = p * f0 * Math.pow(boost(f), 2); e += T[h - 1];
      }
      for (let b = 0; b < NB; b++) { Z[b] = x.N[b] * B2[b]; ne += Z[b] * BN[b]; }
      return {f0, H, T, Z, e, ne, ci: x.ci};
    });
  }

  // 말소리 → 총보: 음표 {i 악기, q 배음, s 시작 프레임, g[] 프레임별 세기, m 음높이}
  function orchestrate(frames, sy) {
    const X = targets(frames), nf = X.length, notes = [];
    X.forEach(x => { if (x) x.T0 = Float64Array.from(x.T); });
    let emax = 1e-30; X.forEach(x => { if (x) emax = Math.max(emax, x.e); });
    const syl = sy.filter(o => o.t === 'syl').map(o => o.f0span);
    // ① 하프·피아노: 음절마다 모음이 터지는 순간을 한 번 치고 울림으로 받친다
    for (const [a, b] of syl) {
      let pk = 0; for (let t = a; t < b; t++) if (X[t]) pk = Math.max(pk, X[t].e);
      if (pk < emax * 1e-3) continue;
      let on = a; while (on < b && !(X[on] && X[on].e > pk * 0.12)) on++;
      if (on >= b) continue;
      const x = X[on], T = new Float64Array(x.H); let c = 0;
      for (let t = on; t < Math.min(b, on + 6); t++) if (X[t] && X[t].e > 0) { for (let h = 0; h < Math.min(x.H, X[t].H); h++) T[h] += X[t].T[h]; c++; }
      for (let h = 0; h < x.H; h++) T[h] *= OPT.pluck / Math.max(1, c);
      const {at, H} = atomsAt(x.f0, 'pluck'); let g = new Float64Array(at.length).fill(T.reduce((p, v) => p + v, 0) / at.length);
      const HH = Math.min(H, x.H); g = solve(at, T, HH, g, 25); cap(at, g); g = solve(at, T, HH, g, 15);
      const gm = Math.max(...g);
      at.forEach((A, k) => {
        if (g[k] < gm * 0.004) return;
        const sm = META[INST[A.i].id].notes[pickSample(INST[A.i].id, A.m)], G = [];
        for (let t = on; t < b; t++) {
          const d = Math.pow(10, -sm.dec * (t - on) * 0.01 / 10); G.push(g[k]);
          if (X[t]) for (let h = A.q - 1; h < Math.min(HH, X[t].H); h += A.q) X[t].T[h] = Math.max(X[t].T[h] * 0.15, X[t].T[h] - g[k] * d * A.w[h]);
        }
        notes.push({i: A.i, q: A.q, s: on, g: G, m: A.m, w: A.w, pluck: true});
      });
    }
    // ② 현·목관·금관: 음절마다 맡을 음을 정하고(자리 수 제한), 10ms마다 세기를 다시 맞춘다
    let bounds = syl.map(s => s[0]); bounds = bounds.concat([nf]); let held = new Set();
    for (let u = 0; u < bounds.length - 1; u++) {
      const a = bounds[u], b = bounds[u + 1]; let ref = -1, re = 0;
      for (let t = a; t < b; t++) if (X[t] && X[t].e > re) { re = X[t].e; ref = t; }
      if (ref < 0 || re < emax * 1e-5) continue;
      const base = atomsAt(X[ref].f0, 'sus'), key = base.at.map(A => A.i * 100 + A.q);
      // 음절 전체를 대표하는 조각들(세기 가중)로 맡을 음 고르기
      const tot = new Float64Array(key.length), step = Math.max(1, Math.floor((b - a) / 8));
      for (let t = a; t < b; t += step) {
        const x = X[t]; if (!x || x.e < re * 1e-3) continue;
        const H = Math.min(x.H, base.H), g = solve(base.at, x.T, H, new Float64Array(key.length).fill(x.e / key.length), OPT.it1);
        const n = Math.pow(x.e / re, 0.3) / (x.e || 1); for (let k = 0; k < g.length; k++) tot[k] += g[k] * n;
      }
      // 앞 음절에서 내던 음은 되도록 이어서 맡는다 (레가토)
      if (OPT.legato && a > 0 && X[a - 1]) base.at.forEach((A, k) => { if (held.has(key[k])) tot[k] *= OPT.legato; });
      cap(base.at, tot); held = new Set(key.filter((_, k) => tot[k] > 0));
      const G = key.map(() => new Float64Array(b - a)); let prev = null;
      for (let t = a; t < b; t++) {
        const x = X[t]; if (!x || x.e < emax * 1e-5) { prev = null; continue; }
        const A = atomsAt(x.f0, 'sus'), H = Math.min(x.H, A.H, base.H), sel = [], ks = [];
        A.at.forEach(o => { const k = key.indexOf(o.i * 100 + o.q); if (k >= 0 && tot[k] > 0) { sel.push(o); ks.push(k); } });
        if (!sel.length) continue;
        const g = new Float64Array(sel.length); let ts = 0; for (const k of ks) ts += tot[k];
        for (let j = 0; j < sel.length; j++) g[j] = Math.max(x.e * 1e-5, prev ? 0.7 * prev[ks[j]] + 0.3 * x.e * tot[ks[j]] / ts : x.e * tot[ks[j]] / ts);
        solve(sel, x.T, H, g, prev ? OPT.it2 : OPT.it2 * 2);
        prev = new Float64Array(key.length); for (let j = 0; j < sel.length; j++) { prev[ks[j]] = g[j]; G[ks[j]][t - a] = g[j]; }
      }
      base.at.forEach((A, k) => {
        const g = G[k]; let mx = 0; for (const v of g) mx = Math.max(mx, v); if (mx < emax * 1e-6) return;
        // 이어진 구간마다 음표 하나 (30ms 미만 토막은 버림)
        let s = -1; for (let t = 0; t <= g.length; t++) { const on = t < g.length && g[t] > emax * 1e-7;
          if (on && s < 0) s = t; if (!on && s >= 0) { if (t - s >= 3) notes.push({i: A.i, q: A.q, s: a + s, g: Array.from(g.subarray(s, t)), m: A.m, w: A.w}); s = -1; } }
      });
    }
    notes.sort((p, q) => p.s - q.s);
    if (!OPT.legato) return {notes, X, emax};
    // 같은 악기가 같은 배음을 이어 내면 한 음으로 잇는다: 음절 경계마다 소리가 비지 않게
    const open = new Map(), out = [];
    for (const n of notes) {
      const k = n.i * 100 + n.q, o = n.pluck ? null : open.get(k);
      if (o && o.s + o.g.length === n.s) { o.cuts.push(o.g.length); o.g = o.g.concat(n.g); continue; }
      n.cuts = [0]; out.push(n); if (!n.pluck) open.set(k, n);
    }
    return {notes: out, X, emax};
  }
  // 악기마다 동시에 낼 수 있는 음 수까지만 남긴다
  function cap(at, g) {
    INST.forEach((I, i) => { const ks = []; at.forEach((A, k) => { if (A.i === i && g[k] > 0) ks.push(k); });
      ks.sort((p, q) => g[q] * at[q].s - g[p] * at[p].s); ks.slice(Math.max(1, Math.round(I.max * OPT.div))).forEach(k => { g[k] = 0; }); });
  }

  // ======================= 소리 만들기 =======================
  const SR = 44100, HOP = 441;
  let NOISE = null;
  function fft(re, im, inv) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let L = 2; L <= n; L <<= 1) {
      const a = (inv ? 2 : -2) * Math.PI / L, h = L >> 1;
      for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k);
        for (let i = k; i < n; i += L) { const x = re[i + h] * c - im[i + h] * s, y = re[i + h] * s + im[i + h] * c; re[i + h] = re[i] - x; im[i + h] = im[i] - y; re[i] += x; im[i] += y; } }
    }
    if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
  // 숨소리·활 소리: 실제 플루트·바이올린 녹음에서 음높이가 있는 성분(배음)을 걷어 낸 나머지를, 대역마다 고르게 편 것
  function breath() {
    if (NOISE) return NOISE;
    const n = 2048, hop = 512, win = Float64Array.from({length: n}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    const mk = (id, from) => {
      const N = META[id].notes.slice(from, from + 4), y = new Float32Array(Math.round(N.reduce((p, o) => p + o.d, 0) * SR)); let w0 = 0;
      for (const o of N) {
        const s = Math.round(o.t * SR), L = Math.round(o.d * SR) - n;
        for (let p = 0; p + hop <= L; p += hop) {
          const re = new Float64Array(n), im = new Float64Array(n); for (let i = 0; i < n; i++) re[i] = (PCM[id][s + p + i] || 0) * win[i];
          fft(re, im); const mag = new Float64Array(n / 2 + 1); for (let k = 0; k <= n / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
          for (let k = 1; k < n / 2; k++) {                       // 둘레 중앙값보다 튀는 봉우리(배음)를 눌러 고르게 편다
            const r = Math.max(6, k >> 3), a = Math.max(1, k - r), b = Math.min(n / 2, k + r); let mn = 0, c = 0;
            for (let j = a; j <= b; j += 2) { mn += Math.log(mag[j] + 1e-9); c++; } mn = Math.exp(mn / c);
            const g = Math.min(mag[k], 1.6 * mn) / (mag[k] + 1e-12) / mn; re[k] *= g; im[k] *= g; re[n - k] = re[k]; im[n - k] = -im[k];
          }
          re[0] = im[0] = re[n / 2] = im[n / 2] = 0; fft(re, im, true);
          for (let i = 0; i < n && w0 + p + i < y.length; i++) y[w0 + p + i] += re[i] * win[i];
        }
        w0 += Math.max(0, L - n);
      }
      const z = y.slice(n, Math.max(n + SR, w0)); let e = 0; for (const v of z) e += v * v; e = Math.sqrt(e / z.length); for (let i = 0; i < z.length; i++) z[i] /= e; return z;
    };
    NOISE = [mk('flute', 0), mk('violin', 6)];
    return NOISE;
  }
  // 음높이가 있는 소리: 모든 악기 음표를 더한다
  function renderNotes(score) {
    const {notes, X} = score, nf = X.length, out = new Float32Array((nf + 45) * HOP);
    const f0 = new Float64Array(nf + 2); let last = OPT.f0db;       // 음높이는 말의 억양을 그대로 미끄러지듯 따라간다
    for (let t = 0; t < nf; t++) { if (X[t]) last = X[t].f0; f0[t] = last; } f0[nf] = f0[nf + 1] = last;
    const fs = f0.map((v, t) => { let s = 0, c = 0; for (let d = -2; d <= 2; d++) { const x = X[Math.max(0, Math.min(nf - 1, t + d))]; if (x) { s += x.f0; c++; } } return c ? s / c : v; });
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const n of notes) {
      const id = INST[n.i].id, M = META[id], sm = M.notes[pickSample(id, n.m)], pcm = PCM[id], L = n.g.length;
      const p0 = Math.round(sm.t * SR), p1 = p0 + Math.floor(sm.d * SR) - 2;
      let pos = n.pluck ? p0 : p0 + rnd() * 0.35 * SR; const rel = n.pluck ? 5 : 1;
      const amp = t => t < 0 || t >= L ? 0 : Math.sqrt(n.g[t]) * M.gain;
      let a0 = n.pluck ? amp(0) : 0;
      for (let t = n.pluck || !OPT.legato || !n.s ? 0 : -1;      // 앞 음이 사라지는 10ms 동안 겹쳐서 들어온다
         t < L + rel; t++) {
        const T = Math.min(nf - 1, n.s + t), a1 = n.pluck ? (t < L - 1 ? amp(0) : amp(0) * Math.max(0, 1 - (t - L + 2) / rel)) : amp(t + 1 < L ? t + 1 : L);
        // 뜯고 치는 악기는 음을 미끄러뜨릴 수 없으니 친 순간의 높이 그대로
        const r0 = n.q * (n.pluck ? fs[n.s] : fs[T]) / sm.f, r1 = n.q * (n.pluck ? fs[n.s] : fs[Math.min(nf - 1, T + 1)]) / sm.f, o = (n.s + t) * HOP;
        for (let i = 0; i < HOP; i++) {
          const u = i / HOP; if (pos >= p1) { if (n.pluck) break; pos = p0 + 0.2 * SR; }
          const k = pos | 0, f = pos - k; if (o + i < out.length) out[o + i] += (pcm[k] * (1 - f) + pcm[k + 1] * f) * (a0 + (a1 - a0) * u);
          pos += r0 + (r1 - r0) * u;
        }
        a0 = a1;
      }
    }
    return out;
  }
  // 리허설: 연주한 소리의 배음 세기를 재서 목표와 다른 만큼 음표 세기를 고친다 (같은 배음을 내는 악기끼리 상쇄되는 것 보정)
  function rehearse(score) {
    const {notes, X} = score, nf = X.length, y = renderNotes(score), L = 441, win = Float64Array.from({length: 2 * L}, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i / L)), R = new Array(nf).fill(null);
    for (let t = 0; t < nf; t++) {
      const x = X[t]; if (!x || x.e < score.emax * 1e-4) continue;
      const seg = new Float64Array(2 * L), o = t * HOP + (HOP >> 1) - 2 * L; for (let i = 0; i < 2 * L; i++) seg[i] = (y[o + 2 * i] || 0) * win[i];      // 40ms 창, 22kHz
      let tm = 0; for (const v of x.T0) tm = Math.max(tm, v);
      R[t] = new Float64Array(x.H);
      for (let h = 0; h < x.H; h++) {
        const c = 2 * Math.cos(2 * Math.PI * (h + 1) * x.f0 * 2 / SR); let a = 0, b = 0; for (let i = 0; i < 2 * L; i++) { const s = seg[i] + c * a - b; b = a; a = s; }
        const M = 2 * (a * a + b * b - c * a * b) / (L * L), fl = tm * 1e-4; R[t][h] = Math.max(0.2, Math.min(5, (x.T0[h] + fl) / (M + fl)));
      }
    }
    for (const n of notes) {
      if (n.pluck) continue; let ws = 0; for (const v of n.w) ws += v;
      const r = n.g.map((_, t) => { const q = R[n.s + t]; if (!q) return 1; let s = 0; for (let h = n.q - 1; h < Math.min(q.length, n.w.length); h += n.q) s += n.w[h] * Math.log(q[h]); return Math.exp(OPT.fix * s / ws); });
      n.g = n.g.map((v, t) => v * (0.25 * (r[t - 1] ?? r[t]) + 0.5 * r[t] + 0.25 * (r[t + 1] ?? r[t])));
    }
  }
  function render(score) {
    const {X} = score, nf = X.length;
    const reh = nf > 2000 ? Math.min(5, OPT.rehearse) : OPT.rehearse;      // 20초가 넘으면 기다리는 시간을 줄인다
    for (let k = 0; k < reh; k++) rehearse(score);
    const out = renderNotes(score);
    // 무성음(ㅅ·ㅊ·ㅎ·거센소리·된소리)은 숨소리와 활 소리로
    if (OPT.noise > 0) {
      const N = breath(), n = 1024, win = Float64Array.from({length: n}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)), scale = 2 * HOP / n / Math.sqrt(1.5) * 1.22;
      const bi = Float64Array.from({length: n / 2 + 1}, (_, k) => { const f = k * SR / n; return f > 10500 ? -1 : Math.max(0, Math.min(NB - 1.001, (12 * Math.log2(Math.max(f, 1) / 440) + 69 - KLO - 1.5) / 4)); });
      for (let t = 0; t < nf; t++) {
        const x = X[t]; if (!x || x.ne < score.emax * 1e-6) continue;
        const re = new Float64Array(n), im = new Float64Array(n), A = N[0], B = N[1], pa = (t * HOP) % (A.length - n), pb = (t * HOP + 9000) % (B.length - n);
        for (let i = 0; i < n; i++) re[i] = (A[pa + i] * 0.75 + B[pb + i] * 0.66) * win[i];
        fft(re, im);
        for (let k = 0; k <= n / 2; k++) {
          const b = bi[k]; let g = 0; if (b >= 0) { const c = Math.floor(b), w = b - c; g = x.Z[c] * (1 - w) + x.Z[c + 1] * w; }
          g = Math.sqrt(g * SR / 2) * OPT.noise; re[k] *= g; im[k] *= g; if (k && k < n / 2) { re[n - k] = re[k]; im[n - k] = -im[k]; }
        }
        fft(re, im, true); const o = t * HOP - n / 2 + (HOP >> 1);
        for (let i = 0; i < n; i++) if (o + i >= 0) out[o + i] += re[i] * scale;
      }
    }
    let pk = 1e-9; for (const v of out) pk = Math.max(pk, Math.abs(v));
    const k = Math.tanh(1.5); for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] / pk * 1.5) / k * 0.9;
    return out;
  }

  function perform(text) {
    const sy = toSyllables(text);
    if (!sy.some(o => o.t === 'syl')) return {notes: [], dur: 0, ci: [], render: () => new Float32Array(1)};
    const frames = assembleDB(sy), score = orchestrate(frames, sy);
    return {notes: score.notes, dur: frames.length * 0.01, ci: score.X.map(x => x ? x.ci : -1), frames, score, render: () => render(score)};
  }
  let muteKey = '';
  function run(text, mute) {
    OPT.mute = mute || []; const k = OPT.mute.join(); if (k !== muteKey) { atomCache.clear(); muteKey = k; }
    const p = perform(text); return {notes: p.score ? forView(p) : [], ci: p.ci, dur: p.dur, audio: p.render()};
  }
  // 화면용: 악기별 음표 + 무성음(숨·활) 구간
  function forView(p) {
    const {emax, X} = p.score, db = v => Math.max(0, Math.min(1, 1 + Math.log10(v / emax + 1e-9) / 4));
    const notes = p.notes.flatMap(n => (n.cuts || [0]).map((c, k, a) => Object.assign({}, n, {s: n.s + c, g: n.g.slice(c, a[k + 1])}))).map(n => { let m = 0; for (const v of n.g) m = Math.max(m, v); return {i: n.i, m: Math.round(n.m), t: n.s * 0.01, d: n.g.length * 0.01, v: +db(m).toFixed(3), pl: !!n.pluck}; }).filter(n => n.v > 0.12);
    let s = -1; for (let t = 0; t <= X.length; t++) { const on = t < X.length && X[t] && X[t].ne > Math.max(emax * 2e-4, X[t].e * 0.6);
      if (on && s < 0) s = t; if (!on && s >= 0) { if (t - s >= 2) for (const i of [0, 10]) if (!OPT.mute.includes(INST[i].id)) notes.push({i, m: i ? 88 : 84, t: s * 0.01, d: (t - s) * 0.01, v: 0.6, air: true}); s = -1; } }
    return notes.sort((a, b) => a.t - b.t);
  }
  return {INST, OPT, SR, toSyllables, assembleDB, run, loadDB, setInstruments, perform, forView, pronounce, clear: () => atomCache.clear(), hasDB: () => !!DBK, setProsody};
})();
if (typeof module !== 'undefined') module.exports = ORCH;
// 웹 워커로 불러오면 메시지로 일한다: 화면이 멈추지 않게
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = e => {
    const d = e.data;
    if (d.type === 'db') return ORCH.loadDB(d.buf);
    if (d.type === 'prosody') return ORCH.setProsody(d.net);
    if (d.type === 'inst') return ORCH.setInstruments(d.meta, d.pcm);
    try { const r = ORCH.run(d.text, d.mute); self.postMessage({id: d.id, r}, [r.audio.buffer]); }
    catch (err) { self.postMessage({id: d.id, err: String(err && err.message || err)}); }
  };
}
