/* ===== AGENCI I WERDYKTY 0–100 =====
   Co sekundę siedmiu agentów ocenia każdą parę na danych, które aplikacja już ma (wskaźniki, świece, spread, kalendarz):
     Impuls (MACD, momentum, VWAP, Stochastic), Rewersja (Z-score, RSI, Keltner+RSI 80/20), Zmienność (ATR: czy ruch nabiera siły),
     Poziomy (CPR z poprzedniego dnia: P, BC/TC, R1, S1). VWAP, Stochastic, Keltner+RSI i CPR liczone na M5 tak jak w Scalping M5 v2.
     Tarcza (ryzyko: spread względem ATR; dane makro i zamknięty rynek nie wchodzą do werdyktu),
     Okresy EMA w sieci według interwału (tabela użytkownika, FX.emaFor): trend M15 = EMA9/21, trend H4 = EMA20/50.
     Werdykt nie liczy trendu M15 ani trendu H4 (decyzja użytkownika 15.12.2026); sygnały i filtr H4 bez zmian.
     Przewaga (Monte Carlo: szansa dojścia do TP = 3R przed SL = 1R), Router (składa werdykt).
   Werdykt: ALERT ≥ 70 · OBSERWUJ 45–69 · POMIŃ < 45 · BLOKADA, gdy Tarcza < 30.
   WEJŚCIE Z SIECI (decyzja użytkownika 15.12.2026): gdy para wchodzi w ALERT (albo w ALERCIE zmienia kierunek), powstaje
   sygnał wejścia 'net-signal' → handel składa zlecenie RYNKOWE. Parametry jak Scalping M5 v2 (założenia): SL 1,2 × ATR(14) z M5,
   TP 3 × SL (R:R 1:3 wg użytkownika), wyjście po czasie 60 min, koszt ≤ 20% SL; ta sama para najwcześniej 5 min po poprzednim wejściu w tym samym kierunku.
   Siła sygnału = werdykt. V.strengths() podaje werdykt i kierunek każdej pary — handel porównuje nim otwarte pozycje.
   Sygnały strategii (reguła progu na zamkniętej świecy) liczą się dalej, ale domyślnie nie otwierają pozycji.
   PROFILE SIECI (prośba użytkownika 15.12.2026): sieć przełącza się razem z wybraną strategią (ręcznie albo z harmonogramu):
     Scalping M5 / M5 v2 → jak wyżej (VWAP, Stochastic, Keltner+RSI, CPR z M5; wejścia w sesji Londynu lub NY).
     London breakout → wejście Zakres nocy (00–07 Londyn) zamiast wskaźników M5; wejście tylko 07:00–10:00 Londynu, gdy cena jest
       poza zakresem w kierunku werdyktu, najwyżej raz dziennie na parę; SL w środku zakresu (min. 1 × ATR M15), wyjście o 16:00 Londynu, koszt ≤ 15% SL.
     Swing H4 → wskaźniki M15 Z trendem (EMA9/21 M15) i trend H4 jako wejście; wejście tylko zgodnie z trendem H4 (jak filtr strategii),
       SL 1,5 × ATR(14) M15, bez wyjścia po czasie, ta sama para najwcześniej po 60 min; bez wejść 17:00–18:00 NY (rolowanie, szerokie spready).
     R:R 1:3 we wszystkich profilach (decyzja użytkownika). Otwarte pozycje przy przełączeniu zostają z własnym SL/TP/wyjściem.
   Wejście: para wchodzi w ALERT (albo w ALERCIE zmienia kierunek) → wejście „uzbrojone”; zlecenie powstaje, gdy warunki profilu
   (okno czasu, trend H4, cooldown) są spełnione, dopóki para jest w ALERCIE. */
const VERD = (() => {
  const AG = [
    { id: 'trend', name: 'Impuls', role: 'MACD, momentum, VWAP i Stochastic' },
    { id: 'rewersja', name: 'Rewersja', role: 'odchylenie od średniej (Z-score, RSI, Keltner+RSI 80/20)' },
    { id: 'zmiennosc', name: 'Zmienność', role: 'ATR: czy ruch nabiera siły' },
    { id: 'poziomy', name: 'Poziomy', role: 'CPR: linia centralna P, R1 i S1 z poprzedniego dnia' },
    { id: 'tarcza', name: 'Tarcza', role: 'ryzyko: spread względem ATR' },
    { id: 'przewaga', name: 'Przewaga', role: 'szansa TP (3R) przed SL (1R) z Monte Carlo' },
    { id: 'router', name: 'Router', role: 'składa oceny w werdykt' }
  ];
  const NET = { slAtr: 1.2, rr: 3, holdMin: 60, maxCostShare: 0.2, cooldownMin: 5 };
  const ROLE0 = AG.map(g => g.role);
  // profile sieci zgodne ze strategiami. ag: wagi wejść w agentach; base: udział oceny wskaźników M15; ex: wagi wejść dodatkowych w ocenie
  const NAMES = { MACD: 'MACD', Momentum: 'Momentum', Trend: `Trend M15 (EMA${FX.emaFor('M15').join('/')})`, 'Trend H4': `Trend H4 (EMA${FX.emaFor('H4').join('/')})`, VWAP: 'VWAP M5', Stochastic: 'Stochastic M5',
    'Z-score': 'Z-score', RSI: 'RSI', 'Keltner+RSI': 'Keltner+RSI M5', 'Zmienność ATR': 'Zmienność ATR', CPR: 'CPR (pivot)', 'Zakres nocy': 'Zakres nocy 00–07' };
  const PROF = {
    scalp: { id: 'scalp', name: 'Scalping M5 v2', trend: false, base: 0.7, ex: { VWAP: 0.105, Stochastic: 0.105, 'Keltner+RSI': 0.105, CPR: 0.105 },
      inputs: ['MACD', 'Momentum', 'VWAP', 'Stochastic', 'Z-score', 'RSI', 'Keltner+RSI', 'Zmienność ATR', 'CPR'],
      ag: { trend: { MACD: 0.3, Momentum: 0.3, VWAP: 0.2, Stochastic: 0.2 }, rewersja: { 'Z-score': 0.4, RSI: 0.3, 'Keltner+RSI': 0.3 }, zmiennosc: { 'Zmienność ATR': 1 }, poziomy: { CPR: 1 } },
      roles: {}, net: { ...NET, sessions: ['londyn', 'nowyjork'] },
      desc: 'SL 1,2 × ATR(14) M5, TP 3 × SL, wyjście po 60 min, tylko w sesji Londynu lub Nowego Jorku' },
    london: { id: 'london', name: 'London breakout', trend: false, base: 0.6, ex: { 'Zakres nocy': 0.4 },
      inputs: ['MACD', 'Momentum', 'Zakres nocy', 'Z-score', 'RSI', 'Zmienność ATR'],
      ag: { trend: { MACD: 0.3, Momentum: 0.3, 'Zakres nocy': 0.4 }, rewersja: { 'Z-score': 0.55, RSI: 0.45 }, zmiennosc: { 'Zmienność ATR': 1 }, poziomy: { 'Zakres nocy': 1 } },
      roles: { trend: 'MACD, momentum i wybicie z zakresu nocy', rewersja: 'odchylenie od średniej (Z-score, RSI)', poziomy: 'zakres nocy 00–07 Londynu: cena nad szczytem / pod dołkiem' },
      net: { rr: 3, minSlAtr: 1, maxCostShare: 0.15 },
      desc: 'tylko 07:00–10:00 Londynu, cena poza zakresem nocy, raz dziennie na parę; SL w środku zakresu, TP 3 × SL, wyjście 16:00 Londynu' },
    swing: { id: 'swing', name: 'Swing H4', trend: true, base: 0.8, ex: { 'Trend H4': 0.2 },
      inputs: ['MACD', 'Momentum', 'Trend', 'Trend H4', 'Z-score', 'RSI', 'Zmienność ATR', 'CPR'],
      ag: { trend: { MACD: 0.25, Momentum: 0.25, Trend: 0.25, 'Trend H4': 0.25 }, rewersja: { 'Z-score': 0.55, RSI: 0.45 }, zmiennosc: { 'Zmienność ATR': 1 }, poziomy: { CPR: 1 } },
      roles: { trend: 'MACD, momentum, trend M15 i trend H4', rewersja: 'odchylenie od średniej (Z-score, RSI)' },
      net: { slAtr: FX.CFG.slAtr, rr: 3, cooldownMin: 60, maxCostShare: null },
      desc: 'tylko zgodnie z trendem H4; SL 1,5 × ATR(14) M15, TP 3 × SL, bez wyjścia po czasie' }
  };
  const PROF_OF = { grid: 'swing', london: 'london', scalp: 'scalp', scalp2: 'scalp', pa: 'swing' };
  let prof = PROF.scalp;
  let nid = 900000;
  const PATHS = 300, STEPS = 48, TPR = 3, SLR = 1;
  const V = { agents: AG, by: {}, log: [], lastT: -1, k: 0.5 };
  const st = sym => V.by[sym] || (V.by[sym] = { sym, verdict: 50, dir: 1, decision: 'POMIŃ', agents: {}, probs: { tp: 0, sl: 0, none: 1 }, reason: '', hist: [] });
  // ocena do werdyktu: wskaźniki bez trendu M15, wagi przeskalowane do sumy 1
  const WT = FX.CFG.weights.Trend || 0;
  const vnorm = withTrend => withTrend ? 1 : 1 - WT;
  const vscore = (I, withTrend) => { let s = 0; for (const k of FX.INDICATORS) if (withTrend || k !== 'Trend') s += (I[k] || 0) * FX.CFG.weights[k]; return clamp(s / vnorm(withTrend) * FX.CFG.gain, -1, 1); };
  // wejścia profilu London breakout i Swing H4
  const LR = {};
  function londonInputs(a, now) {
    const last = a.bars[a.bars.length - 1]; if (!last) return null;
    let c = LR[a.sym]; const T = MARKET.local('Europe/London', now), day = T.y * 10000 + T.m * 100 + T.d;
    if (!c || c.t !== last.t || c.day !== day || now - c.at > 60e3) c = LR[a.sym] = { t: last.t, day, at: now, R: STRAT.londonRange(a.bars, now) };
    const R = c.R, px = a.mid || a.bid;
    if (!R || !(R.atr > 0)) return { v: 0, txt: 'brak zakresu nocy', R };
    const v = px > R.h ? Math.tanh((px - R.h) / (0.5 * R.atr)) : px < R.l ? -Math.tanh((R.l - px) / (0.5 * R.atr)) : 0.3 * (2 * (px - R.l) / Math.max(1e-12, R.w) - 1);
    const pip = a.cost.pip || a.pip, txt = (px > R.h ? `nad zakresem +${((px - R.h) / pip).toFixed(1).replace('.', ',')} pips` : px < R.l ? `pod zakresem −${((R.l - px) / pip).toFixed(1).replace('.', ',')} pips` : 'w zakresie')
      + (R.ok ? '' : ' · zakres poza normą');
    return { v, txt, R };
  }
  // trend H4 sieci: EMA wg tabeli dla H4 (20/50), na zamkniętych świecach H4
  function h4Input(a) { const [f, sl] = FX.emaFor('H4'), closed = (a.h4 || []).slice(-400); // a.h4 = zamknięte świece H4
    if (closed.length < 60) return { v: 0, txt: 'brak danych H4' };
    const c = closed.map(b => b.c), i = c.length - 1, ef = FX.ema(c, f)[i], es = FX.ema(c, sl)[i], up = ef > es, g = es ? (ef - es) / es : 0;
    return { v: (up ? 1 : -1) * Math.max(0.4, Math.tanh(Math.abs(g) / 0.002)), txt: up ? `EMA${f} > EMA${sl} (wzrost)` : `EMA${f} < EMA${sl} (spadek)` }; }
  // trend M15 sieci: EMA wg tabeli dla M15 (9/21) na świecach M15 z formującą się; zastępuje Trend z oceny strategii (EMA20/50)
  function m15Trend(a) { const b = a.cur ? a.bars.concat([a.cur]) : a.bars, r = FX.trendEma(b, 'M15'); return r ? r.v : 0; }
  // wskaźniki Scalping M5 v2 (−1 SPRZEDAJ … +1 KUP), liczone na zamkniętych świecach M5, cena bieżąca
  const SC = {}, SCALP = ['VWAP', 'Stochastic', 'Keltner+RSI', 'CPR'];
  function scalpInputs(S, a) {
    const bars = S.tf === 'M5' ? a.bars : a.m5, last = bars && bars[bars.length - 1];
    let c = SC[a.sym]; if (!last) return null;
    if (!c || c.t !== last.t || c.n !== bars.length) c = SC[a.sym] = { t: last.t, n: bars.length, st: STRAT.scalpState(bars.slice(-700)) };
    const z = c.st; if (!z || !(z.atr > 0)) return null;
    const px = a.mid || a.bid, x = {}, txt = {};
    x.VWAP = z.vwap ? Math.tanh((px - z.vwap) / (0.5 * z.atr)) : 0; txt.VWAP = z.vwap ? (px >= z.vwap ? 'cena nad VWAP' : 'cena pod VWAP') : 'za wcześnie w dniu';
    const kd = z.stK - z.stD; x.Stochastic = Math.tanh(kd / 8) * ((z.stK > 80 && kd > 0) || (z.stK < 20 && kd < 0) ? 0.5 : 1);
    txt.Stochastic = `%K ${Math.round(z.stK)} ${kd >= 0 ? '>' : '<'} %D ${Math.round(z.stD)}`;
    const pos = (px - z.kcMid) / Math.max(1e-12, z.kcUp - z.kcMid), ext = clamp((Math.abs(pos) - 0.6) / 0.4, 0, 1), rs = (z.rsi - 50) / 30;
    x['Keltner+RSI'] = Math.sign(pos) === Math.sign(rs) ? -Math.sign(pos) * ext * clamp(Math.abs(rs), 0, 1) : 0;
    txt['Keltner+RSI'] = `RSI(7) ${Math.round(z.rsi)}${z.rsi >= 80 ? ' wykup' : z.rsi <= 20 ? ' wyprzedaż' : ''} · ${pos >= 1 ? 'nad górną wstęgą' : pos <= -1 ? 'pod dolną wstęgą' : ext > 0 ? (pos > 0 ? 'przy górnej wstędze' : 'przy dolnej wstędze') : 'w kanale'}`;
    const L = z.cpr;
    if (L) { x.CPR = Math.tanh((px - L.p) / Math.max(1e-12, px >= L.p ? L.r1 - L.p : L.p - L.s1));
      txt.CPR = px > L.r1 ? 'nad R1: wybicie' : px > L.tc ? 'nad P, cel R1' : px >= L.bc ? 'w zakresie CPR' : px >= L.s1 ? 'pod P, cel S1' : 'pod S1: wybicie'; }
    else { x.CPR = 0; txt.CPR = 'brak poprzedniego dnia'; }
    return { x, txt, vwapVol: z.vwapVol };
  }
  const to100 = v => Math.round(clamp(50 + 50 * v, 0, 100));
  // Monte Carlo w jednostkach R (R = odległość SL). Zmienność na horyzont ~ 24 świece: σ_H ≈ ATR·√24 / (1,5·ATR) ≈ 3,3 R
  function mc(mu) { let tp = 0, sl = 0; const sig = Math.sqrt(24) / FX.CFG.slAtr, dt = 1 / STEPS, sq = Math.sqrt(dt) * sig;
    for (let p = 0; p < PATHS; p++) { let x = 0; for (let k = 0; k < STEPS; k++) { x += mu * dt + gauss() * sq; if (x >= TPR) { tp++; break; } if (x <= -SLR) { sl++; break; } } }
    return { tp: tp / PATHS, sl: sl / PATHS, none: (PATHS - tp - sl) / PATHS }; }
  function evalAsset(S, a) {
    const o = st(a.sym), P = prof, I = P.trend ? { ...a.ind, Trend: m15Trend(a) } : a.ind, now = Date.now(), sp = scalpInputs(S, a);
    const X = sp ? { ...sp.x } : { VWAP: 0, Stochastic: 0, 'Keltner+RSI': 0, CPR: 0 }, XT = sp ? { ...sp.txt } : {};
    if (P.id === 'london') { const L = londonInputs(a, now); X['Zakres nocy'] = L ? L.v : 0; XT['Zakres nocy'] = L ? L.txt : 'brak świec'; o.range = L ? L.R : null; }
    if (P.id === 'swing') { const H = h4Input(a); X['Trend H4'] = H.v; XT['Trend H4'] = H.txt; }
    const val = k => FX.INDICATORS.includes(k) ? (I[k] || 0) : (X[k] || 0);
    // ocena profilu: wskaźniki M15 (Swing H4 z trendem M15) + wejścia dodatkowe; bez danych M5 profil scalpingu liczy same wskaźniki
    const exOn = P.id !== 'scalp' || !!sp, vs = vscore(I, P.trend), scP = {};
    for (const k of FX.INDICATORS) if (P.trend || k !== 'Trend') scP[k] = (exOn ? P.base : 1) * (I[k] || 0) * FX.CFG.weights[k] / vnorm(P.trend);
    let sc = exOn ? P.base * vs : vs; if (exOn) for (const k in P.ex) { sc += P.ex[k] * (X[k] || 0); scP[k] = P.ex[k] * (X[k] || 0); }
    sc = clamp(sc, -1, 1);
    const dir = Math.abs(sc) < 0.05 ? (o.dir || 1) : Math.sign(sc), side = dir > 0 ? 'BUY' : 'SELL';
    const ag = {}, parts = {};
    for (const g in P.ag) { let v = 0; parts[g] = {}; for (const k in P.ag[g]) { const c = dir * P.ag[g][k] * val(k); parts[g][k] = c; v += c; } ag[g] = to100(v); }
    const pip = a.cost.pip || a.pip, atrPips = a.atr / pip, sprR = atrPips > 0 ? a.spread / atrPips : 0;
    let risk = clamp((sprR - 0.03) / 0.2, 0, 1) * 0.35;
    const reasons = [];
    if (sprR > 0.08) reasons.push('szeroki spread');
    // dane makro i zamknięty rynek nie wchodzą do werdyktu (decyzja użytkownika 15.12.2026); wyciszanie sygnałów działa osobno
    ag.tarcza = Math.round(clamp(100 - risk * 100, 0, 100));
    // wkłady wejść do agentów (dla panelu Sieć decyzyjna): + = za kierunkiem werdyktu, − = przeciw
    const pSpr = clamp((sprR - 0.03) / 0.2, 0, 1) * 0.35;
    parts.tarcza = { Spread: -pSpr };
    parts.przewaga = {}; for (const k in scP) parts.przewaga[k] = dir * scP[k] * 2.5;
    o.parts = parts;
    o.inputs = { sprR, score: a.score, vscore: sc, x: X, xTxt: XT, vwapVol: sp ? sp.vwapVol : false, prof: P.id };
    const pr = mc(V.k * Math.abs(sc) * 2 + 0.6 * (ag.trend - 50) / 100);
    o.probs = { tp: o.probs.tp * 0.5 + pr.tp * 0.5, sl: o.probs.sl * 0.5 + pr.sl * 0.5, none: 0 }; o.probs.none = Math.max(0, 1 - o.probs.tp - o.probs.sl);
    const ev = o.probs.tp * TPR - o.probs.sl * SLR; ag.przewaga = to100(clamp(ev / 1.2, -1, 1));
    const dirAvg = 0.3 * ag.trend + 0.16 * ag.rewersja + 0.14 * ag.zmiennosc + 0.12 * ag.poziomy + 0.28 * ag.przewaga;
    let v = (50 + (dirAvg - 50) * 1.6) * (0.8 + 0.2 * ag.tarcza / 100) + Math.abs(sc) * 18 - 8;
    v = Math.round(clamp(v, 0, 100)); ag.router = v;
    const prevDec = o.decision, prevDir = o.dir; o.verdict = v; o.dir = dir; o.agents = ag;
    const lvl = d => d === 'ALERT' ? 2 : d === 'OBSERWUJ' ? 1 : 0, L0 = lvl(prevDec), m = prevDir && prevDir !== dir ? 0 : 5;
    let lv = v >= 70 ? 2 : v >= 45 ? 1 : 0; if (lv < L0 && v >= [0, 45, 70][L0] - m) lv = L0;
    o.decision = ag.tarcza < 30 ? 'BLOKADA' : ['POMIŃ', 'OBSERWUJ', 'ALERT'][lv];
    o.hist.push(v); if (o.hist.length > 120) o.hist.shift();
    const kier = AG.slice(0, 4).map(g => ({ g, v: ag[g.id] })).sort((x, y) => y.v - x.v);
    const za = kier.filter(x => x.v >= 60).map(x => x.g.name.toLowerCase()), przeciw = kier.filter(x => x.v < 40).map(x => x.g.name.toLowerCase());
    let why = za.length ? `${za.join(' i ')} za ${dir > 0 ? 'wzrostem' : 'spadkiem'}` : `słaba zgodność (${dir > 0 ? 'wzrost' : 'spadek'})`;
    if (przeciw.length) why += `; ${przeciw.join(', ')} przeciw`;
    if (reasons.length) why += '; ' + reasons.join(', ');
    why += `; szansa TP ${Math.round(o.probs.tp * 100)}% / SL ${Math.round(o.probs.sl * 100)}%`;
    o.reason = why;
    if (o.decision === 'ALERT' && (prevDec !== 'ALERT' || prevDir !== dir)) o.armed = true;
    if (o.decision !== 'ALERT') o.armed = false;
    if (o.armed && netEntry(S, a, o)) o.armed = false;
    if (prevDec !== o.decision && (o.decision === 'ALERT' || prevDec === 'ALERT' || o.decision === 'BLOKADA')) push(S, { sym: a.sym, kind: o.decision, v, dir, text: `${o.decision} ${v} · ${dir > 0 ? 'KUP' : 'SPRZEDAJ'} · ${why}` });
    return o;
  }
  // sygnał wejścia z sieci: zlecenie rynkowe w kierunku werdyktu
  // warunki wejścia profilu: { atr, slDist, exp, cd (min) } albo null (jeszcze nie teraz — wejście czeka, dopóki para jest w ALERCIE)
  function gate(S, a, o, now, entry) {
    const P = prof, N = P.net;
    if (P.id === 'scalp') {
      const z = SC[a.sym] && SC[a.sym].st, atr = z && z.atr > 0 ? z.atr : 0; if (!atr) return null;
      if (S.mode === 'live' && !MARKET.SESSIONS.some(s => N.sessions.includes(s.id) && MARKET.sessionOpen(s, now))) return null;
      return { atr, slDist: N.slAtr * atr, exp: now + N.holdMin * 60e3, cd: N.cooldownMin };
    }
    if (P.id === 'london') {
      const R = o.range; if (!R || !R.ok || !(R.window || S.mode === 'sim')) return null;
      const out = o.dir > 0 ? a.bid > R.h : a.bid < R.l; if (!out) return null;
      const day = R.y * 10000 + R.m * 100 + R.d; if (o.lonDay === day) return null;   // najwyżej raz dziennie na parę
      o.lonDay = day;
      return { atr: R.atr, slDist: Math.max(Math.abs(entry - R.mid), N.minSlAtr * R.atr), exp: S.mode === 'sim' ? now + 60 * 60e3 : R.exitT, cd: 0 };
    }
    // Swing H4
    if (!(a.atr > 0) || !FX.passH4(o.dir > 0 ? 'BUY' : 'SELL', a.trend)) return null;           // tylko zgodnie z trendem H4
    const ny = MARKET.local('America/New_York', now); if (ny.min >= 17 * 60 && ny.min < 18 * 60) return null; // rolowanie: szerokie spready
    return { atr: a.atr, slDist: N.slAtr * a.atr, exp: null, cd: N.cooldownMin };
  }
  function netEntry(S, a, o) {
    if (!(a.bid > 0)) return null;
    const now = Date.now(), L = o.lastEntry, P = prof, N = P.net, side = o.dir > 0 ? 'BUY' : 'SELL', d = o.dir > 0 ? 1 : -1, entry = side === 'BUY' ? a.ask : a.bid;
    const cd = N.cooldownMin || 0;
    if (cd && L && L.dir === o.dir && now - L.ts < cd * 60e3) return null;
    const G = gate(S, a, o, now, entry); if (!G) return null;
    const atr = G.atr, slDist = G.slDist, tpDist = N.rr * slDist;
    const pip = a.cost.pip || a.pip, comm = FX.commissionPips(a.sym, entry, a.cost), slPips = slDist / pip, cost = a.spread + comm;
    const sig = { id: ++nid, src: 'net', strat: 'net', stratName: 'Sieć decyzyjna · ' + P.name, profile: P.id, sym: a.sym, side, price: entry, bid: a.bid, ask: a.ask, spread: a.spread,
      conf: o.verdict / 100, verdict: o.verdict, decision: o.decision, score: o.inputs ? o.inputs.vscore : 0, atr, sl: entry - d * slDist, tp: entry + d * tpDist,
      slPips, tpPips: tpDist / pip, comm, exp: G.exp, costShare: slPips > 0 ? cost / slPips : null, costly: N.maxCostShare != null && cost > N.maxCostShare * slPips,
      trendH4: a.trend ? a.trend.up : null, passH4: P.id === 'swing' ? FX.passH4(side, a.trend) : true, muted: a.muted ? a.muted.title : null, closed: S.mode === 'live' && !a.open, live: S.mode === 'live', ts: now, time: new Date(now), reasons: [] };
    o.lastEntry = { ts: now, dir: o.dir };
    S.emit('net-signal', sig);
    return sig;
  }
  // przełączenie profilu sieci razem ze strategią; werdykty liczone od nowa (ALERT po przełączeniu = nowe wejście wg nowego profilu)
  function setProfile(stratId) {
    const P = PROF[PROF_OF[stratId] || 'scalp']; if (P === prof) return false;
    prof = P; AG.forEach((g, i) => { g.role = P.roles[g.id] || ROLE0[i]; });
    for (const k in V.by) { const o = V.by[k]; o.decision = 'POMIŃ'; o.armed = false; o.hist = []; }
    for (const k in LR) delete LR[k];
    V.lastT = -1; SIM.emit('netprofile', P);
    push(SIM, { sym: '—', kind: 'PROFIL', v: null, dir: 0, text: `Sieć decyzyjna: profil ${P.name} (${P.desc})` });
    return true;
  }
  V.profile = () => prof;
  V.profiles = PROF;
  // wejścia profilu dla panelu: id, nazwa, agenci, do których płyną
  V.inputs = () => [...prof.inputs.map(k => ({ id: k, name: NAMES[k] || k, to: [...Object.keys(prof.ag).filter(g => k in prof.ag[g]), ...(k in prof.ex || FX.INDICATORS.includes(k) ? ['przewaga'] : [])] })),
    { id: 'Spread', name: 'Spread / ATR', to: ['tarcza'] }];
  V.setProfile = setProfile;
  V.NET = NET;
  V.strengths = () => { const m = {}; for (const k in V.by) m[k] = { v: V.by[k].verdict, dir: V.by[k].dir, dec: V.by[k].decision }; return m; };
  function push(S, e) { e.time = new Date(); V.log.unshift(e); if (V.log.length > 150) V.log.pop(); S.emit('vlog', e); }
  V.list = () => Object.values(V.by).sort((x, y) => y.verdict - x.verdict);
  SIM.on('strategy', id => setProfile(id));
  setProfile(SIM.strategy);
  SIM.on('tick', S => { if (S.t - V.lastT < 1 && V.lastT >= 0) return; V.lastT = S.t; for (const a of S.assets) evalAsset(S, a); S.emit('verdict', V); });
  SIM.on('signal', s => push(SIM, { sym: s.sym, kind: 'SYGNAŁ', v: (V.by[s.sym] || {}).verdict, dir: s.side === 'BUY' ? 1 : -1,
    text: `${s.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} @ ${s.price.toFixed(FX.pair(s.sym).digits)} · SL ${s.slPips.toFixed(1)} / TP ${s.tpPips.toFixed(1)} pips${s.muted ? ' · wyciszony: ' + s.muted : ''}${s.passH4 ? '' : ' · przeciw H4'}` }));
  return V;
})();
