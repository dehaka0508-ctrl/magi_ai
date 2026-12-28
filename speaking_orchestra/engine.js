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
    lilt: 1.1, dyn: 0.8, stop: 0.4,   // 억양 폭, 음절 세기 차이, 문장 사이 쉼(초)
    range: 10, wordGap: 0, apLen: 1.15, ipLen: 1.7, larUp: 1.2, lateral: true, medial: true,
    pre: 2,           // 고음 강조 dB/옥타브 (500Hz 위)
    // ---- 연주 방식: 목소리를 흉내 내어 미끄러지지 않고, 음 하나하나를 긋고 불고 친다
    stroke: 4,        // 긴 모음을 다시 긋고 치는 간격 (10ms)
    passes: 4,        // 모두가 음을 다시 고르는 횟수
    eager: 0.01,      // 현악기가 쉬기보다 켜기를 좋아하는 정도 (관현악의 바탕이라 너무 비지 않게)
    quiet: 0.3,       // 여린 곳을 얼마나 덜 중하게 볼지 (0 = 똑같이)
    gamma: 1.8, soft: 0.001,        // 음을 고를 때 작은 배음을 얼마나 중하게 볼지
    leap: 0.01,       // 앞 음에서 멀리 뛰기를 꺼리는 정도
    min: {all: 0.005, violin1: 0.015, violin2: 0.015, viola: 0.015},      // 악기마다 지키는 최소 몫
    temper: 0,        // 으뜸음은 늘 반음 계단. 그 위 화음은 0 = 합주처럼 울림을 맞춰 조율, 1 = 피아노식 평균율
    attack: 0.025,    // 음의 첫소리를 살리는 길이(초)
    ring: 0.03, human: 0.004, hall: 0.14,      // 음 끝 울림(초), 연주자 사이 시간 차(초), 공연장 울림
    rehearse: 6, fix: 0.7,   // 리허설 횟수와 한 번에 고치는 정도
    tongue: 3, tlen: 4, tvol: 1,   // 무성음마다 짧게 끊어 부는 관악기 수, 그 음의 길이(10ms), 세기
    hbands: 5, hrot: 5,        // 숨소리를 나누는 넓은 음역 수, 글자마다 맡는 사람을 바꾸는 걸음
    airpan: 0.4,      // 숨소리의 좌우 벌어짐
    noise: 1.8, airhall: 0,         // 숨소리 세기, 숨소리에 거는 울림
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
  // lo~hi: 낼 수 있는 음(MIDI). nps: 한 사람이 1초에 낼 수 있는 음 수 (혀·활·채를 음마다 새로 쓰는 빠르기).
  // voices: 연주자 수 (하프와 피아노는 두 손). 연주자 한 명은 한 번에 한 음만 낸다. src: 음원 이름이 id와 다를 때
  const INST = [
    {id:'piccolo', ko:'피콜로', fam:'wood', lo:79, hi:108, pan:-0.22, nps:11},
    {id:'flute', ko:'플루트', fam:'wood', lo:60, hi:96, pan:-0.15, nps:11},
    {id:'oboe', ko:'오보에', fam:'wood', lo:58, hi:91, pan:0.1, nps:8},
    {id:'ehorn', ko:'잉글리시호른', fam:'wood', lo:52, hi:81, pan:0.2, nps:7},
    {id:'clarinet', ko:'클라리넷', fam:'wood', lo:50, hi:91, pan:-0.25, nps:9},
    {id:'bassclarinet', ko:'베이스클라리넷', fam:'wood', lo:38, hi:76, pan:-0.32, nps:7},
    {id:'bassoon', ko:'바순', fam:'wood', lo:34, hi:76, pan:0.25, nps:9},
    {id:'contrabassoon', ko:'콘트라바순', fam:'wood', lo:22, hi:58, pan:0.34, nps:5.5},
    {id:'horn', ko:'호른', fam:'brass', lo:34, hi:77, pan:-0.45, nps:7},
    {id:'trumpet', ko:'트럼펫', fam:'brass', lo:53, hi:86, pan:0.3, nps:10},
    {id:'trombone', ko:'트롬본', fam:'brass', lo:34, hi:70, pan:0.45, nps:7},
    {id:'basstrombone', ko:'베이스트롬본', fam:'brass', lo:28, hi:67, pan:0.55, nps:5.5},
    {id:'tuba', ko:'튜바', fam:'brass', lo:28, hi:64, pan:0.65, nps:6},
    {id:'timpani', ko:'팀파니', fam:'perc', lo:41, hi:57, pan:0.02, nps:10, drums:5, decay:true},
    {id:'glockenspiel', ko:'글로켄슈필', fam:'perc', lo:79, hi:108, pan:-0.55, nps:9, decay:true},
    {id:'marimba', ko:'마림바', fam:'perc', lo:41, hi:96, pan:-0.4, nps:11, decay:true},
    {id:'celesta', ko:'첼레스타', fam:'perc', lo:60, hi:104, pan:-0.7, nps:8, decay:true},
    {id:'harp', ko:'하프', fam:'perc', lo:36, hi:101, pan:-0.8, nps:7, decay:true, voices:2},
    {id:'piano', ko:'피아노', fam:'perc', lo:33, hi:108, pan:-0.6, nps:8, decay:true, voices:2},
    {id:'violin1', ko:'제1바이올린', fam:'string', lo:55, hi:100, pan:-0.65, nps:11, voices:3, src:'violin'},
    {id:'violin2', ko:'제2바이올린', fam:'string', lo:55, hi:96, pan:-0.38, nps:11, voices:3, src:'violin'},
    {id:'viola', ko:'비올라', fam:'string', lo:48, hi:86, pan:0.3, nps:10, voices:2},
    {id:'cello', ko:'첼로', fam:'string', lo:36, hi:76, pan:0.55, nps:9, voices:2},
    {id:'bass', ko:'콘트라베이스', fam:'string', lo:28, hi:64, pan:0.78, nps:7}
  ];
  const HMAX = 56, FTOP = 9500;
  let META = null, PCM = null;                         // 악기별 {gain, notes:[{m,f,t,d,dec,h}]} / 소리(Float32Array, 44.1kHz)
  function setInstruments(meta, pcm) {
    META = meta; PCM = pcm; NOISE = null;
    atomCache.clear();
    // 브라우저마다 mp3 앞 여백이 조금씩 달라서, 소리가 시작되는 곳을 직접 찾는다
    for (const id in meta) for (const n of meta[id].notes) { const x = pcm[id], a = Math.max(0, Math.round((n.t - 0.03) * SR)), b = Math.min(x.length, a + 5300); let pk = 0; for (let i = a; i < b; i++) pk = Math.max(pk, Math.abs(x[i])); let i = a; while (i < b && Math.abs(x[i]) < pk * 0.04) i++; n.t = Math.max(0, i - 30) / SR; }
  }
  // 가장 가까운 녹음 (같은 음의 녹음이 둘이면 번갈아 쓴다)
  const srcOf = I => I.src || I.id;
  function pickSample(id, m, alt) {
    let bd = 1e9; for (const n of META[id].notes) bd = Math.min(bd, Math.abs(n.m - m));
    const c = META[id].notes.filter(n => Math.abs(n.m - m) <= bd); return c[(alt || 0) % c.length];
  }
  // 음높이(반음)마다: 악기들이 칠 수 있는 음과 그 음이 만드는 배음. 음은 모두 평균율 반음에 맞춘다
  const atomCache = new Map();
  function atomsAt(mq) {
    if (atomCache.has(mq)) return atomCache.get(mq);
    const f = hz(mq), H = Math.min(HMAX, Math.floor(FTOP / f)), at = [];
    INST.forEach((I, i) => {
      const seen = new Set();
      for (let q = 1; q <= 26; q++) {
        const m = Math.round(mq + 12 * Math.log2(q)); if (m < I.lo || m > I.hi || seen.has(m)) continue; seen.add(m);
        const sm = pickSample(srcOf(I), m), h = sm.h, w = new Float64Array(H); let s = 0;
        for (let n = 1; n * q <= H && n <= h.length; n++) { w[n * q - 1] = h[n - 1]; s += h[n - 1]; }
        if (s > 0.02) at.push({i, q, m, w, s, e: sm.e});
      }
    });
    const r = {H, by: INST.map((I, i) => at.filter(o => o.i === i))}; atomCache.set(mq, r); return r;
  }
  // 고음 강조(진폭): 사람 귀에 또렷하게 들리는 1~4kHz 포먼트를 살린다
  const boost = f => Math.pow(10, Math.max(0, Math.min(3.2, Math.log2(f / 500))) * OPT.pre / 20);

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
  // 말소리를 '타(打)' 단위로 자른다: 음절이 시작될 때마다, 긴 모음은 OPT.stroke마다 모든 악기가 다시 긋고 불고 친다.
  // 한 타 안에서는 음높이도 세기도 악기가 내는 그대로 두고, 목소리를 따라 미끄러지지 않는다.
  // 연주자 한 명은 한 번에 한 음만, 사람이 낼 수 있는 빠르기로만 낸다. 누구도 혼자서는 목소리가 되지 않고, 서른 명이 엇갈려 겹쳐야 배음이 다 채워진다.
  // 무성음 구간: {s, e, n 몇 번째 글자}
  function puffs(X, emax) {
    const turns = hissTurns(X), out = []; let s = -1;
    for (let t = 0; t <= X.length; t++) {
      const on = t < X.length && X[t] && X[t].ne > Math.max(emax * 2e-4, X[t].e * 0.6); if (on && s < 0) s = t;
      if (s >= 0 && (!on || turns[t] !== turns[s])) { if (t - s >= 2) out.push({s, e: t, n: turns[s]}); s = on ? t : -1; }
    }
    return out;
  }
  // 무성음 자리에서 관악기 몇 명이 높은 음을 하나씩 짧게 끊어 분다. 서로 다른 음을 골라, 합치면 그 자음의 높낮이 분포에 가까워지게
  function tongues(X, emax) {
    const D = 14, f0 = 700, fd = f => f < f0 ? -1 : Math.min(D - 1, Math.floor(D * Math.log2(f / f0) / Math.log2(11000 / f0))), out = []; let last = {};
    puffs(X, emax).forEach((P, k) => {
      const T = new Float64Array(D); let pk = 0; for (let t = P.s; t < P.e; t++) { pk = Math.max(pk, X[t].ne); for (let b = 0; b < NB; b++) { const d = fd(KF[b * 4 + 2]); if (d >= 0) T[d] += X[t].Z[b] * BN[b]; } }
      let c = 0; for (const v of T) c += v; if (!c) return; for (let d = 0; d < D; d++) T[d] *= pk / c * OPT.tvol;
      const tm = Math.max(...T), W = T.map(v => Math.pow(v + tm * 0.03, -1.2)), V = new Float64Array(D), team = [];
      for (let j = 0; j < HISSERS.length && team.length < OPT.tongue; j++) { const i = HISSERS[(j + k * OPT.hrot) % HISSERS.length]; if (last[i] === undefined || P.s - last[i] >= Math.ceil(100 / INST[i].nps)) team.push({i, n: null}); }
      for (let pass = 0; pass < 3; pass++) for (const x of team) {
        const I = INST[x.i]; if (x.n) for (let d = 0; d < D; d++) V[d] -= x.n.g * x.n.a[d]; let bv = -1, bn = null;
        for (let m = I.hi - 19; m <= I.hi; m++) {
          if (team.some(y => y !== x && y.n && y.n.m === m)) continue; const h = pickSample(srcOf(I), m).h, a = new Float64Array(D); h.forEach((v, n) => { const d = fd(hz(m) * (n + 1)); if (d >= 0 && hz(m) * (n + 1) < 11000) a[d] += v; });
          let A = 0, B = 1e-30; for (let d = 0; d < D; d++) { A += W[d] * a[d] * (T[d] - V[d]); B += W[d] * a[d] * a[d]; } const g = Math.max(tm * 0.02, A / B), v = 2 * g * A - g * g * B; if (v > bv || !bn) { bv = v; bn = {m, g, a}; }
        }
        x.n = bn; for (let d = 0; d < D; d++) V[d] += bn.g * bn.a[d];
      }
      for (const x of team) { last[x.i] = P.s; out.push({i: x.i, v: 0, q: 1, m: x.n.m, w: [], b: x.n.m, s: P.s, L: Math.min(P.e - P.s, OPT.tlen), g: x.n.g, p: 0, si: 0, se: -1, last: false, tongue: true}); }
    });
    return out;
  }
  function orchestrate(frames, sy) {
    const X = targets(frames), nf = X.length, notes = [], strokes = []; let emax = 1e-30; X.forEach(x => { if (x) emax = Math.max(emax, x.e); });
    let key = null;
    for (const o of sy) {
      if (o.t !== 'syl') { key = null; continue; }
      const [a, b] = o.f0span; let pk = 0; for (let t = a; t < b; t++) if (X[t]) pk = Math.max(pk, X[t].e);
      if (pk < emax * 1e-4) continue;
      const ok = t => X[t] && X[t].e > pk * 0.02; let v = a; while (v < b && !(ok(v) && X[v].e > pk * 0.15)) v++; let c = b; while (c > v && !ok(c - 1)) c--;
      const seg = []; let s0 = v; while (s0 > a && ok(s0 - 1)) s0--;
      if (v - s0 >= 4) seg.push([s0, v]); else s0 = v;                                        // ㄴ·ㅁ·ㄹ 같은 울림 첫소리는 따로 한 타
      const n = Math.max(1, Math.round((c - v) / OPT.stroke)); for (let k = 0; k < n; k++) seg.push([Math.round(v + (c - v) * k / n), Math.round(v + (c - v) * (k + 1) / n)]);
      let cnt = 0; seg.forEach(([s, e], k) => {
        if (e <= s) return; let lf = 0, w = 0; for (let t = s; t < e; t++) if (X[t]) { lf += X[t].e * Math.log2(X[t].f0 / 440); w += X[t].e; } if (!w) return;
        const m = 69 + 12 * lf / w; if (key === null || Math.abs(m - key) > 0.6) key = Math.round(m);
        const A = atomsAt(key), T = new Float64Array(A.H); let c = 0, p = 0; for (let t = s; t < e; t++) if (X[t]) { for (let h = 0; h < Math.min(A.H, X[t].H); h++) T[h] += X[t].T[h]; c++; }
        for (let h = 0; h < A.H; h++) { T[h] /= c; p += T[h]; }
        strokes.push({s, e, m: key, T, p, k: v === s ? 0 : s < v ? -1 : ++cnt, first: k === 0 || s === v, last: k === seg.length - 1});
      });
    }
    // 음절이 겹치는 곳에서도 한 악기가 두 음을 내지 않게, 앞 타는 다음 타가 시작되면 끝낸다
    for (let k = 1; k < strokes.length; k++) {
      const a = strokes[k - 1], b = strokes[k]; if (a.e <= b.s) continue;
      if (b.s - a.s >= 2) a.e = b.s; else if (b.e > a.e) b.s = a.e; else { a.last = b.last; strokes.splice(k--, 1); }
    }
    const seats = INST.flatMap((I, i) => Array.from({length: I.voices || 1}, (_, v) => ({i, v, n: I.voices || 1, gap: Math.ceil(100 / I.nps), notes: []}))), tg = OPT.tongue ? tongues(X, emax) : [];
    for (const x of seats) { const b = tg.filter(n => n.i === x.i).map(n => n.s); x.shut = b.length ? strokes.map(S => b.some(f => Math.abs(S.s - f) < x.gap)) : null; }        // 자음에서 끊어 부는 앞뒤로는 새 음을 못 낸다
    // 팀파니는 다섯 대뿐: 이 글에서 가장 오래 나오는 다섯 음으로 맞춰 둔다
    const drumT = {}; for (const S of strokes) for (const m of [S.m, S.m - 12]) { const I = INST.find(I => I.drums); if (m >= I.lo && m <= I.hi) drumT[m] = (drumT[m] || 0) + S.e - S.s; }
    const drums = new Set(Object.keys(drumT).sort((a, b) => drumT[b] - drumT[a]).slice(0, 5).map(Number));
    // 언제 어떤 음으로 들어올지를 글 전체에서 정한다. 한 사람씩 돌아가며, 나머지 사람들의 소리를 뺀 빈자리를 가장 잘 메우는
    // 음의 줄을 처음부터 끝까지 다시 고른다(동적 계획법). 음은 짧게 끊을 수 있지만 새 음은 nps보다 자주 못 낸다.
    const K = strokes.length, pm = Math.max(...strokes.map(S => S.p)), G = strokes.map((S, k) => {
      const A = atomsAt(S.m), H = A.H, W = new Float64Array(H), V = new Float64Array(H); let tm = 1e-30, c = 0; for (const v of S.T) tm = Math.max(tm, v);
      for (let h = 0; h < H; h++) { W[h] = Math.pow(S.T[h] + tm * OPT.soft, -OPT.gamma); c += W[h] * S.T[h] * S.T[h]; }
      const u = (S.e - S.s) / 4 * Math.pow(S.p / pm, OPT.quiet) / c; for (let h = 0; h < H; h++) W[h] *= u; return {A, H, W, V, T: S.T, on: k > 0 && S.s - strokes[k - 1].e <= 1 && strokes[k - 1].m === S.m};
    });
    const swell = (I, o, a, k) => { const E = o.e, x = strokes[k].s - strokes[a].s, y = strokes[k].e - strokes[a].s; let v = 0; for (let t = x; t < y; t++) v += E[Math.min(t, E.length - 1)]; return Math.max(0.02, Math.min(2, v / (y - x))); };
    const lay = (n, sign) => { for (let k = n.si; k <= n.se; k++) { const V = G[k].V, H = G[k].H, c = sign * n.g * n.env[k - n.si]; for (let h = n.q - 1; h < H; h += n.q) V[h] += c * n.w[h]; } };
    const F = new Float64Array(K), best = new Int32Array(K), N = new Array(K), from = new Int32Array(K);
    for (let pass = 0; pass < OPT.passes; pass++) for (const x of seats) {
      const I = INST[x.i], lo = (OPT.min[I.id] || OPT.min.all) / x.n, mates = x.n > 1 ? seats.filter(o => o !== x && o.i === x.i).flatMap(o => o.notes) : []; for (const n of x.notes) lay(n, -1);
      const busy = mates.length ? new Set(mates.flatMap(n => Array.from({length: n.se - n.si + 1}, (_, d) => (n.si + d) * 200 + n.m))) : null; let pre = 0;
      for (let a = 0; a < K; a++) {
        while (pre < a && strokes[pre].s <= strokes[a].s - x.gap) pre++;      // pre-1 = 앞 음으로 쓸 수 있는 마지막 타
        const b = pre ? best[pre - 1] : -1, was = b >= 0 && N[b] && strokes[a].s - strokes[b].s < 60 ? N[b].m : 0; let bv = -1e9, bn = null;
        if (!x.shut || !x.shut[a]) for (const o of G[a].A.by[x.i]) {
          if (I.drums && !drums.has(o.m) || busy && busy.has(a * 200 + o.m)) continue; let A = 0, B = 0; const env = [], pen = was ? OPT.leap * Math.min(24, Math.abs(o.m - was)) / 12 : 0;
          for (let e = a; e < K && (e === a || G[e].on) && strokes[e].s - strokes[a].s < x.gap; e++) {
            const {W, V, T, H} = G[e], z = swell(I, o, a, e); env.push(z); for (let h = o.q - 1; h < H; h += o.q) { const w = z * o.w[h], c = W[h] * w; A += c * (T[h] - V[h]); B += c * w; }
            const g = Math.max(lo * strokes[a].p, A / B), v = 2 * g * A - g * g * B - pen; if (v > bv) { bv = v; bn = {i: x.i, v: x.v, q: o.q, m: o.m, w: o.w, g, si: a, se: e, env: env.slice()}; }
          }
        }
        if (I.fam === 'string') bv += OPT.eager; N[a] = bn; from[a] = b; F[a] = bn ? bv + (b >= 0 ? F[b] : 0) : -1e9; best[a] = a && F[best[a - 1]] >= F[a] ? best[a - 1] : a;
      }
      x.notes = []; for (let k = best[K - 1]; k >= 0 && N[k]; k = from[k]) x.notes.push(N[k]); x.notes.reverse(); for (const n of x.notes) lay(n, 1);
    }
    for (const x of seats) for (const n of x.notes) { const S = strokes[n.si], E = strokes[n.se]; notes.push({i: n.i, v: n.v, q: n.q, m: n.m, w: n.w, b: S.m, s: S.s, L: E.e - S.s, g: n.g, p: S.p, si: n.si, se: n.se, last: E.last}); }
    notes.push(...tg); notes.sort((p, q) => p.s - q.s); const alt = {}; for (const n of notes) { const k = srcOf(INST[n.i]) + n.m; n.alt = alt[k] = (alt[k] || 0) + 1; }
    return {notes, X, emax, strokes};
  }

  // ======================= 소리 만들기 =======================
  const SR = 44100, HOP = 441;
  let NOISE = null, NSPEC = [];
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
  // 숨소리 재료: 음이 섞이지 않은 고른 바람 소리. (플루트 녹음에서 음을 걷어 내 쓰면 찌꺼기가 물방울처럼 울린다)
  function breath() {
    if (NOISE) return NOISE; let seed = 2024; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; NSPEC = [];
    return NOISE = Float32Array.from({length: SR * 5}, () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()));
  }
  // 음표마다 실제 녹음을 첫소리부터 튼다. 소리가 다 피어나는 순간(pk)이 박자에 오도록 그만큼 먼저 시작한다
  function renderNotes(score, off) {
    const {notes, X} = score, N = (X.length + 60) * HOP, L = new Float32Array(N), R = new Float32Array(N);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const n of notes) {
      if (off && off.has(n.i)) continue; const I = INST[n.i], id = srcOf(I), M = META[id], sm = pickSample(id, n.m, n.alt), pcm = PCM[id], r = hz(OPT.temper * n.m + (1 - OPT.temper) * (n.b + 12 * Math.log2(n.q))) / sm.f, j = (rnd() - 0.5) * 2 * OPT.human;
      const amp = Math.sqrt(n.g) * M.gain, at = I.decay ? 0 : Math.min(sm.pk / r, OPT.attack), sk = Math.max(0, sm.pk / r - at), p0 = (sm.t + sk * r) * SR, len = Math.floor((sm.d - sk * r) * SR / r) - 2, o = Math.round((n.s * 0.01 + j - at) * SR), fi = sk ? 0.006 * SR : 1;
      const hold = Math.round(at * SR + n.L * HOP), rel = Math.round((n.last ? OPT.ring : OPT.ring * 0.7) * (I.decay ? 1.5 : 1) * SR), end = Math.min(len, hold + rel), th = (I.pan + ((I.voices || 1) > 1 && I.fam === 'string' ? (n.v - (I.voices - 1) / 2) * 0.09 : 0) + 1) * Math.PI / 4, gl = amp * Math.cos(th), gr = amp * Math.sin(th);
      for (let i = Math.max(0, -o); i < end; i++) {
        const p = p0 + i * r, k = p | 0, f = p - k, w = i < fi ? i / fi : i < hold ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (i - hold) / rel), v = (pcm[k] * (1 - f) + pcm[k + 1] * f) * w;
        if (o + i < N) { L[o + i] += v * gl; R[o + i] += v * gr; }
      }
    }
    return [L, R];
  }
  // 리허설에서 깎인 악기도 최소 몫은 지킨다
  function keepShare({notes}) { for (const n of notes) n.g = Math.max(n.g, n.p * (OPT.min[INST[n.i].id] || OPT.min.all) / (INST[n.i].voices || 1)); }
  // 리허설: 타마다 완성된 소리의 배음 세기를 재서 목표와 다른 만큼 악기 세기를 고친다
  function rehearse(score) {
    const {notes, strokes} = score, [YL, YR] = renderNotes(score), W = 882, win = Float64Array.from({length: W}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / W));
    const Q = strokes.map(S => {
      const H = S.T.length, M = new Float64Array(H), f = hz(S.m); let c = 0, tm = 0; for (const v of S.T) tm = Math.max(tm, v);
      for (let t = S.s; t < S.e; t += 2) {
        const seg = new Float64Array(W), o = t * HOP + (HOP >> 1) - W; for (let i = 0; i < W; i++) seg[i] = ((YL[o + 2 * i] || 0) + (YR[o + 2 * i] || 0)) * 0.7071 * win[i]; c++;
        for (let h = 0; h < H; h++) { const k = 2 * Math.cos(2 * Math.PI * (h + 1) * f * 2 / SR); let a = 0, b = 0; for (let i = 0; i < W; i++) { const s = seg[i] + k * a - b; b = a; a = s; } M[h] += 8 * (a * a + b * b - k * a * b) / (W * W); }
      }
      return M.map((v, h) => Math.max(0.15, Math.min(6, (S.T[h] + tm * 1e-3) / (v / c + tm * 1e-3))));
    });
    for (const n of notes) { let s = 0, w = 0; for (let j = n.si; j <= n.se; j++) { const q = Q[j]; for (let h = n.q - 1; h < Math.min(q.length, n.w.length); h += n.q) { s += n.w[h] * Math.log(q[h]); w += n.w[h]; } } if (w) n.g *= Math.exp(OPT.fix * s / w); }
    keepShare(score);
  }
  // 공연장 울림: 초기 반사 몇 개 + 1.4초 잔향 (좌우가 서로 다르다)
  let HALL = null;
  function hall() {
    if (HALL) return HALL; let seed = 99; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1, n = Math.round(1.5 * SR);
    HALL = [0, 1].map(c => {
      const h = new Float64Array(n); let lp = 0, e = 0;
      for (let i = Math.round(0.022 * SR); i < n; i++) { const t = i / SR, a = 0.12 + 0.75 * Math.exp(-t * 3); lp += a * (rnd() - lp); h[i] = lp * Math.exp(-6.9 * t / 1.4); }
      for (const v of h) e += v * v; e = Math.sqrt(e); for (let i = 0; i < n; i++) h[i] /= e;
      [[0.011, 0.5], [0.017, 0.4], [0.027, 0.33], [0.039, 0.25]].forEach(([t, g], k) => { h[Math.round((t + (c ? 0.0017 : 0) * (k + 1)) * SR)] += g * (k % 2 ? -1 : 1); }); return h;
    }); return HALL;
  }
  function addHall(L, R, wet) {
    const h = hall(), n = 1 << 18, B = n - h[0].length, F = h.map(x => { const re = new Float64Array(n), im = new Float64Array(n); re.set(x); fft(re, im); return [re, im]; }), N = L.length, oL = L.slice(), oR = R.slice();
    for (let p = 0; p < N; p += B) {      // 왼쪽을 실수부, 오른쪽을 허수부에 실어 한 번에: 양쪽 합을 두 홀 응답에 통과
      const re = new Float64Array(n), im = new Float64Array(n); for (let i = 0; i < B && p + i < N; i++) re[i] = (oL[p + i] + oR[p + i]) * 0.5; fft(re, im);
      const a = new Float64Array(n), b = new Float64Array(n), [r0, i0] = F[0], [r1, i1] = F[1];
      for (let k = 0; k < n; k++) { const x = re[k] * r0[k] - im[k] * i0[k], y = re[k] * i0[k] + im[k] * r0[k], u = re[k] * r1[k] - im[k] * i1[k], v = re[k] * i1[k] + im[k] * r1[k]; a[k] = x - v; b[k] = y + u; }
      fft(a, b, true); for (let i = 0; i < n && p + i < N; i++) { L[p + i] += a[i] * wet; R[p + i] += b[i] * wet; }
    }
  }
  // 무성음(ㅅ·ㅊ·ㅎ·거센소리·된소리): 관악기가 짧게 끊어 부는 음(tongues)에 숨소리를 얹는다.
  const HISSERS = ['flute', 'trombone', 'oboe', 'piccolo', 'horn', 'clarinet', 'basstrombone', 'ehorn', 'bassoon', 'trumpet', 'bassclarinet'].map(id => INST.findIndex(I => I.id === id));
  function hissTurns(X) { let n = 0, c = null; return X.map(x => { if (x && x.ci !== c) { c = x.ci; n++; } return n; }); }       // 프레임마다 몇 번째 글자인지
  // 글자마다 음역 하나씩 다섯 명만 불고, 다음 글자는 다른 사람들이 분다. 한 명만 들으면 드문드문한 바람 소리다
  const blowers = turn => Array.from({length: OPT.hbands}, (_, j) => HISSERS[(j * 3 + turn * OPT.hrot) % HISSERS.length]);
  const NBIN = 1024;
  function noiseSpec(t) {                                      // 잡음 녹음을 10ms씩 밀며 구한 스펙트럼 (되풀이해 쓴다)
    const A = NOISE, cnt = Math.floor((A.length - NBIN) / HOP), k = t % cnt, S = NSPEC; if (S[k]) return S[k];
    const re = new Float64Array(NBIN), im = new Float64Array(NBIN); for (let i = 0; i < NBIN; i++) re[i] = A[k * HOP + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / NBIN)); fft(re, im); return S[k] = [re, im];
  }
  function hiss(score, off, L, R) {
    breath(); const {X, emax} = score, n = NBIN, scale = 2 * HOP / n / Math.sqrt(1.5) * 1.22, B = OPT.hbands, fTop = 10500, f0 = 1200;
    // 음역은 넓고 경계가 서로 스며든다: 좁게 자르면 잡음이 물방울처럼 또르륵거린다
    const bin = Array.from({length: n / 2 + 1}, (_, k) => { const f = k * SR / n, b = Math.max(0, Math.min(NB - 1.001, (12 * Math.log2(Math.max(f, 1) / 440) + 69 - KLO - 1.5) / 4)), p = Math.max(0, Math.min(B - 1, (B - 1) * Math.log2(Math.max(f, 1) / f0) / Math.log2(8000 / f0))); return {c: Math.floor(b), w: b - Math.floor(b), p, on: k && f < fTop}; });
    const share = Array.from({length: B}, (_, j) => Float64Array.from(bin, b => b.on && Math.abs(b.p - j) < 1 ? Math.cos(Math.abs(b.p - j) * Math.PI / 2) : 0));
    const win = Float64Array.from({length: n}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)), pan = INST.map(I => { const th = (I.pan * OPT.airpan + 1) * Math.PI / 4; return [Math.cos(th) * scale, Math.sin(th) * scale]; });
    const turns = hissTurns(X);
    for (let t = 0; t < X.length; t++) {
      const x = X[t]; if (!x || x.ne < emax * 1e-6) continue; const o = t * HOP - n / 2 + (HOP >> 1);
      const gain = bin.map(b => b.on ? Math.sqrt((x.Z[b.c] * (1 - b.w) + x.Z[b.c + 1] * b.w) * SR / 2) * OPT.noise : 0);
      const team = blowers(turns[t]).map((i, j) => ({i, j}));
      const on = team.filter(a => !off.has(a.i));
      for (let q = 0; q < on.length; q += 2) {                     // 두 명씩 실수부·허수부에 실어 한 번에 되돌린다
        const re = new Float64Array(n), im = new Float64Array(n), a = on[q], b = on[q + 1];
        [[a, false], [b, true]].forEach(([p, second]) => {
          if (!p) return; const [sr, si] = noiseSpec(t + p.i * 23), S = share[p.j];
          for (let k = 1; k < n / 2; k++) { const c = gain[k] * S[k]; if (!c) continue; const u = sr[k] * c, v = si[k] * c; if (second) { re[k] -= v; im[k] += u; re[n - k] += v; im[n - k] += u; } else { re[k] += u; im[k] += v; re[n - k] += u; im[n - k] -= v; } }
        });
        fft(re, im, true);
        for (let i = 0; i < n; i++) if (o + i >= 0) { const w = win[i], u = re[i] * w, v = b ? im[i] * w : 0; L[o + i] += u * pan[a.i][0] + (b ? v * pan[b.i][0] : 0); R[o + i] += u * pan[a.i][1] + (b ? v * pan[b.i][1] : 0); }
      }
    }
  }
  function mix(score, off) {
    const [a, b] = renderNotes(score, off), tail = Math.round(1.2 * SR), L = new Float32Array(a.length + tail), R = new Float32Array(a.length + tail); L.set(a); R.set(b);
    if (OPT.noise > 0 && OPT.airhall) hiss(score, off, L, R); if (OPT.hall > 0) addHall(L, R, OPT.hall); if (OPT.noise > 0 && !OPT.airhall) hiss(score, off, L, R);      // 숨소리에는 공연장 울림을 걸지 않는다
    let pk = 1e-9; for (const c of [L, R]) for (const v of c) pk = Math.max(pk, Math.abs(v)); return {L, R, pk};
  }
  function render(score) {
    if (!score.ready) { const reh = score.X.length > 1500 ? Math.min(3, OPT.rehearse) : OPT.rehearse; for (let k = 0; k < reh; k++) rehearse(score); score.ready = true; }      // 15초가 넘으면 기다리는 시간을 줄인다
    const off = new Set(OPT.mute.map(id => INST.findIndex(I => I.id === id))); if (off.size && !score.pk) score.pk = mix(score, new Set()).pk;
    const {L, R, pk} = mix(score, off); if (!off.size) score.pk = pk;
    const top = Math.max(pk, score.pk * 0.3), k = Math.tanh(1.3);      // 몇 대만 들을 때는 합주 속 크기보다 키우되, 여린 악기는 여리게
    for (const c of [L, R]) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i] / top * 1.3) / k * 0.92;
    return [L, R];
  }

  function perform(text) {
    const sy = toSyllables(text);
    if (!sy.some(o => o.t === 'syl')) return {notes: [], dur: 0, ci: [], render: () => [new Float32Array(1), new Float32Array(1)]};
    const frames = assembleDB(sy), score = orchestrate(frames, sy);
    return {notes: score.notes, dur: frames.length * 0.01, ci: score.X.map(x => x ? x.ci : -1), frames, score, render: () => render(score)};
  }
  let last = null;                                     // 같은 글에서 악기만 끄고 켤 때는 악보를 그대로 쓰고 그 파트만 뺀다
  function run(text, mute) {
    OPT.mute = mute || []; const p = last && last.text === text ? last.p : perform(text); last = {text, p};
    const audio = p.render(); return {notes: p.score ? forView(p) : [], ci: p.ci, dur: p.dur, audio};
  }
  // 화면용: 악기별 음표 + 무성음(숨·활) 구간
  function forView(p) {
    const {emax, X} = p.score, db = v => Math.max(0, Math.min(1, 1 + Math.log10(v / emax + 1e-9) / 4));
    const notes = p.notes.filter(n => !OPT.mute.includes(INST[n.i].id)).map(n => ({i: n.i, p: n.v, m: n.m, t: n.s * 0.01, d: n.L * 0.01, v: +db(n.g).toFixed(3), pl: !!INST[n.i].decay})).filter(n => n.v > 0.12);
    if (OPT.noise > 0) for (const P of puffs(X, emax)) for (const i of blowers(P.n)) if (!OPT.mute.includes(INST[i].id)) notes.push({i, m: INST[i].hi - 8, t: P.s * 0.01, d: (P.e - P.s) * 0.01, v: 0.6, air: true});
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
    try { const r = ORCH.run(d.text, d.mute); self.postMessage({id: d.id, r}, r.audio.map(a => a.buffer)); }
    catch (err) { self.postMessage({id: d.id, err: String(err && err.message || err)}); }
  };
}
