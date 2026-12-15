/* ===== AGENCI I WERDYKTY 0–100 =====
   Co sekundę siedmiu agentów ocenia każdą parę na danych, które aplikacja już ma (wskaźniki, świece, spread, kalendarz):
     Impuls (MACD, momentum, VWAP, Stochastic), Rewersja (Z-score, RSI, Keltner+RSI 80/20), Zmienność (ATR: czy ruch nabiera siły),
     Poziomy (CPR z poprzedniego dnia: P, BC/TC, R1, S1). VWAP, Stochastic, Keltner+RSI i CPR liczone na M5 tak jak w Scalping M5 v2.
     Tarcza (ryzyko: spread względem ATR, dane makro, zamknięty rynek),
     Werdykt nie liczy trendu M15 (EMA20/50) ani trendu H4 (decyzja użytkownika 15.12.2026); sygnały i filtr H4 bez zmian.
     Przewaga (Monte Carlo: szansa dojścia do TP = 3R przed SL = 1R), Router (składa werdykt).
   Werdykt: ALERT ≥ 70 · OBSERWUJ 45–69 · POMIŃ < 45 · BLOKADA, gdy Tarcza < 30.
   WEJŚCIE Z SIECI (decyzja użytkownika 15.12.2026): gdy para wchodzi w ALERT (albo w ALERCIE zmienia kierunek), powstaje
   sygnał wejścia 'net-signal' → handel składa zlecenie RYNKOWE. Parametry jak Scalping M5 v2 (założenia): SL 1,2 × ATR(14) z M5,
   TP 1,5 × SL, wyjście po czasie 60 min, koszt ≤ 20% SL; ta sama para najwcześniej 5 min po poprzednim wejściu w tym samym kierunku.
   Siła sygnału = werdykt. V.strengths() podaje werdykt i kierunek każdej pary — handel porównuje nim otwarte pozycje.
   Sygnały strategii (reguła progu na zamkniętej świecy) liczą się dalej, ale domyślnie nie otwierają pozycji. */
const VERD = (() => {
  const AG = [
    { id: 'trend', name: 'Impuls', role: 'MACD, momentum, VWAP i Stochastic' },
    { id: 'rewersja', name: 'Rewersja', role: 'odchylenie od średniej (Z-score, RSI, Keltner+RSI 80/20)' },
    { id: 'zmiennosc', name: 'Zmienność', role: 'ATR: czy ruch nabiera siły' },
    { id: 'poziomy', name: 'Poziomy', role: 'CPR: linia centralna P, R1 i S1 z poprzedniego dnia' },
    { id: 'tarcza', name: 'Tarcza', role: 'ryzyko: spread, dane makro, zamknięty rynek' },
    { id: 'przewaga', name: 'Przewaga', role: 'szansa TP (3R) przed SL (1R) z Monte Carlo' },
    { id: 'router', name: 'Router', role: 'składa oceny w werdykt' }
  ];
  const NET = { slAtr: 1.2, rr: 1.5, holdMin: 60, maxCostShare: 0.2, cooldownMin: 5 };
  let nid = 900000;
  const PATHS = 300, STEPS = 48, TPR = 3, SLR = 1;
  const V = { agents: AG, by: {}, log: [], lastT: -1, k: 0.5 };
  const st = sym => V.by[sym] || (V.by[sym] = { sym, verdict: 50, dir: 1, decision: 'POMIŃ', agents: {}, probs: { tp: 0, sl: 0, none: 1 }, reason: '', hist: [] });
  // ocena do werdyktu: wskaźniki bez trendu M15, wagi przeskalowane do sumy 1
  const WT = FX.CFG.weights.Trend || 0;
  const vscore = I => { let s = 0; for (const k of FX.INDICATORS) if (k !== 'Trend') s += (I[k] || 0) * FX.CFG.weights[k]; return clamp(s / (1 - WT) * FX.CFG.gain, -1, 1); };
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
    const o = st(a.sym), I = a.ind, sp = scalpInputs(S, a), X = sp ? sp.x : { VWAP: 0, Stochastic: 0, 'Keltner+RSI': 0, CPR: 0 };
    const sc = sp ? clamp(0.7 * vscore(I) + 0.3 * SCALP.reduce((t, k) => t + X[k], 0) / SCALP.length * 1.4, -1, 1) : vscore(I), dir = Math.abs(sc) < 0.05 ? (o.dir || 1) : Math.sign(sc), side = dir > 0 ? 'BUY' : 'SELL';
    const ag = {};
    ag.trend = to100(dir * (0.3 * I.MACD + 0.3 * I.Momentum + 0.2 * X.VWAP + 0.2 * X.Stochastic));
    ag.rewersja = to100(dir * (0.4 * I['Z-score'] + 0.3 * I.RSI + 0.3 * X['Keltner+RSI']));
    ag.zmiennosc = to100(dir * I['Zmienność ATR']);
    ag.poziomy = to100(dir * X.CPR);
    const pip = a.cost.pip || a.pip, atrPips = a.atr / pip, sprR = atrPips > 0 ? a.spread / atrPips : 0;
    let risk = clamp((sprR - 0.03) / 0.2, 0, 1) * 0.35;
    const reasons = [];
    if (sprR > 0.08) reasons.push('szeroki spread');
    if (a.muted) { risk += 0.6; reasons.push('dane makro: ' + a.muted.title.split(' ·')[0]); }
    if (S.mode === 'live' && !a.open) { risk += 0.8; reasons.push('rynek zamknięty'); }
    ag.tarcza = Math.round(clamp(100 - risk * 100, 0, 100));
    // wkłady wejść do agentów (dla panelu Sieć decyzyjna): + = za kierunkiem werdyktu, − = przeciw
    const pSpr = clamp((sprR - 0.03) / 0.2, 0, 1) * 0.35;
    o.parts = {
      trend: { MACD: dir * 0.3 * I.MACD, Momentum: dir * 0.3 * I.Momentum, VWAP: dir * 0.2 * X.VWAP, Stochastic: dir * 0.2 * X.Stochastic },
      rewersja: { 'Z-score': dir * 0.4 * I['Z-score'], RSI: dir * 0.3 * I.RSI, 'Keltner+RSI': dir * 0.3 * X['Keltner+RSI'] },
      zmiennosc: { 'Zmienność ATR': dir * I['Zmienność ATR'] },
      poziomy: { CPR: dir * X.CPR },
      tarcza: { Spread: -pSpr, Makro: a.muted ? -0.6 : 0, Rynek: S.mode === 'live' && !a.open ? -0.8 : 0 }
    };
    o.inputs = { sprR, muted: a.muted ? a.muted.title.split(' ·')[0] : null, closed: S.mode === 'live' && !a.open, score: a.score, vscore: sc, scalp: X, scalpTxt: sp ? sp.txt : null, vwapVol: sp ? sp.vwapVol : false };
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
    if (o.decision === 'ALERT' && (prevDec !== 'ALERT' || prevDir !== dir)) netEntry(S, a, o);
    if (prevDec !== o.decision && (o.decision === 'ALERT' || prevDec === 'ALERT' || o.decision === 'BLOKADA')) push(S, { sym: a.sym, kind: o.decision, v, dir, text: `${o.decision} ${v} · ${dir > 0 ? 'KUP' : 'SPRZEDAJ'} · ${why}` });
    return o;
  }
  // sygnał wejścia z sieci: zlecenie rynkowe w kierunku werdyktu
  function netEntry(S, a, o) {
    const z = SC[a.sym] && SC[a.sym].st, atr = z && z.atr > 0 ? z.atr : 0; if (!atr || !(a.bid > 0)) return null;
    const now = Date.now(), L = o.lastEntry; if (L && L.dir === o.dir && now - L.ts < NET.cooldownMin * 60e3) return null;
    const side = o.dir > 0 ? 'BUY' : 'SELL', d = o.dir > 0 ? 1 : -1, entry = side === 'BUY' ? a.ask : a.bid, slDist = NET.slAtr * atr, tpDist = NET.rr * slDist;
    const pip = a.cost.pip || a.pip, comm = FX.commissionPips(a.sym, entry, a.cost), slPips = slDist / pip, cost = a.spread + comm;
    const sig = { id: ++nid, src: 'net', strat: 'net', stratName: 'Sieć decyzyjna', sym: a.sym, side, price: entry, bid: a.bid, ask: a.ask, spread: a.spread,
      conf: o.verdict / 100, verdict: o.verdict, decision: o.decision, score: o.inputs ? o.inputs.vscore : 0, atr, sl: entry - d * slDist, tp: entry + d * tpDist,
      slPips, tpPips: tpDist / pip, comm, exp: now + NET.holdMin * 60e3, costShare: slPips > 0 ? cost / slPips : null, costly: cost > NET.maxCostShare * slPips,
      trendH4: null, passH4: true, muted: a.muted ? a.muted.title : null, closed: S.mode === 'live' && !a.open, live: S.mode === 'live', ts: now, time: new Date(now), reasons: [] };
    o.lastEntry = { ts: now, dir: o.dir };
    S.emit('net-signal', sig);
    return sig;
  }
  V.NET = NET;
  V.strengths = () => { const m = {}; for (const k in V.by) m[k] = { v: V.by[k].verdict, dir: V.by[k].dir, dec: V.by[k].decision }; return m; };
  function push(S, e) { e.time = new Date(); V.log.unshift(e); if (V.log.length > 150) V.log.pop(); S.emit('vlog', e); }
  V.list = () => Object.values(V.by).sort((x, y) => y.verdict - x.verdict);
  SIM.on('tick', S => { if (S.t - V.lastT < 1 && V.lastT >= 0) return; V.lastT = S.t; for (const a of S.assets) evalAsset(S, a); S.emit('verdict', V); });
  SIM.on('signal', s => push(SIM, { sym: s.sym, kind: 'SYGNAŁ', v: (V.by[s.sym] || {}).verdict, dir: s.side === 'BUY' ? 1 : -1,
    text: `${s.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} @ ${s.price.toFixed(FX.pair(s.sym).digits)} · SL ${s.slPips.toFixed(1)} / TP ${s.tpPips.toFixed(1)} pips${s.muted ? ' · wyciszony: ' + s.muted : ''}${s.passH4 ? '' : ' · przeciw H4'}` }));
  return V;
})();
