/* ===== AGENCI I WERDYKTY 0–100 =====
   Co sekundę sześciu agentów ocenia każdą parę na danych, które aplikacja już ma (wskaźniki, świece, spread, kalendarz):
     Trend (MACD, momentum, trend + zgodność z H4), Rewersja (Z-score, RSI), Zmienność (ATR: czy ruch nabiera siły),
     Tarcza (ryzyko: spread względem ATR, dane makro, zamknięty rynek, kierunek przeciw H4),
     Przewaga (Monte Carlo: szansa dojścia do TP = 3R przed SL = 1R), Router (składa werdykt).
   Werdykt: ALERT ≥ 70 · OBSERWUJ 45–69 · POMIŃ < 45 · BLOKADA, gdy Tarcza < 30.
   To opis bieżącej sytuacji, nie osobny sygnał: sygnał KUP/SPRZEDAJ daje tylko reguła progu na zamkniętej świecy. */
const VERD = (() => {
  const AG = [
    { id: 'trend', name: 'Trend', role: 'MACD, momentum, trend i zgodność z H4' },
    { id: 'rewersja', name: 'Rewersja', role: 'odchylenie od średniej (Z-score, RSI)' },
    { id: 'zmiennosc', name: 'Zmienność', role: 'ATR: czy ruch nabiera siły' },
    { id: 'tarcza', name: 'Tarcza', role: 'ryzyko: spread, dane makro, zamknięty rynek, kierunek przeciw H4' },
    { id: 'przewaga', name: 'Przewaga', role: 'szansa TP (3R) przed SL (1R) z Monte Carlo' },
    { id: 'router', name: 'Router', role: 'składa oceny w werdykt' }
  ];
  const PATHS = 300, STEPS = 48, TPR = 3, SLR = 1;
  const V = { agents: AG, by: {}, log: [], lastT: -1, k: 0.5 };
  const st = sym => V.by[sym] || (V.by[sym] = { sym, verdict: 50, dir: 1, decision: 'POMIŃ', agents: {}, probs: { tp: 0, sl: 0, none: 1 }, reason: '', hist: [] });
  const to100 = v => Math.round(clamp(50 + 50 * v, 0, 100));
  // Monte Carlo w jednostkach R (R = odległość SL). Zmienność na horyzont ~ 24 świece: σ_H ≈ ATR·√24 / (1,5·ATR) ≈ 3,3 R
  function mc(mu) { let tp = 0, sl = 0; const sig = Math.sqrt(24) / FX.CFG.slAtr, dt = 1 / STEPS, sq = Math.sqrt(dt) * sig;
    for (let p = 0; p < PATHS; p++) { let x = 0; for (let k = 0; k < STEPS; k++) { x += mu * dt + gauss() * sq; if (x >= TPR) { tp++; break; } if (x <= -SLR) { sl++; break; } } }
    return { tp: tp / PATHS, sl: sl / PATHS, none: (PATHS - tp - sl) / PATHS }; }
  function evalAsset(S, a) {
    const o = st(a.sym), I = a.ind, sc = a.score, dir = Math.abs(sc) < 0.05 ? (o.dir || 1) : Math.sign(sc), side = dir > 0 ? 'BUY' : 'SELL';
    const ag = {}, tr = a.trend, h4ok = FX.passH4(side, tr);
    ag.trend = to100(dir * (0.35 * I.MACD + 0.35 * I.Momentum + 0.3 * I.Trend) * 0.85 + (tr ? (h4ok ? 0.15 : -0.15) : 0));
    ag.rewersja = to100(dir * (0.55 * I['Z-score'] + 0.45 * I.RSI));
    ag.zmiennosc = to100(dir * I['Zmienność ATR']);
    const pip = a.cost.pip || a.pip, atrPips = a.atr / pip, sprR = atrPips > 0 ? a.spread / atrPips : 0;
    let risk = clamp((sprR - 0.03) / 0.2, 0, 1) * 0.35;
    const reasons = [];
    if (sprR > 0.08) reasons.push('szeroki spread');
    if (a.muted) { risk += 0.6; reasons.push('dane makro: ' + a.muted.title.split(' ·')[0]); }
    if (S.mode === 'live' && !a.open) { risk += 0.8; reasons.push('rynek zamknięty'); }
    if (tr && !h4ok) { risk += 0.2; reasons.push('przeciw trendowi H4'); }
    ag.tarcza = Math.round(clamp(100 - risk * 100, 0, 100));
    // wkłady wejść do agentów (dla panelu Sieć decyzyjna): + = za kierunkiem werdyktu, − = przeciw
    const pSpr = clamp((sprR - 0.03) / 0.2, 0, 1) * 0.35;
    o.parts = {
      trend: { MACD: dir * 0.35 * I.MACD * 0.85, Momentum: dir * 0.35 * I.Momentum * 0.85, Trend: dir * 0.3 * I.Trend * 0.85, H4: tr ? (h4ok ? 0.15 : -0.15) : 0 },
      rewersja: { 'Z-score': dir * 0.55 * I['Z-score'], RSI: dir * 0.45 * I.RSI },
      zmiennosc: { 'Zmienność ATR': dir * I['Zmienność ATR'] },
      tarcza: { Spread: -pSpr, Makro: a.muted ? -0.6 : 0, Rynek: S.mode === 'live' && !a.open ? -0.8 : 0, H4: tr && !h4ok ? -0.2 : 0 }
    };
    o.inputs = { sprR, h4: tr ? (tr.up ? 1 : -1) : 0, h4ok: !!(tr && h4ok), muted: a.muted ? a.muted.title.split(' ·')[0] : null, closed: S.mode === 'live' && !a.open, score: sc };
    const pr = mc(V.k * Math.abs(sc) * 2 + 0.6 * (ag.trend - 50) / 100);
    o.probs = { tp: o.probs.tp * 0.5 + pr.tp * 0.5, sl: o.probs.sl * 0.5 + pr.sl * 0.5, none: 0 }; o.probs.none = Math.max(0, 1 - o.probs.tp - o.probs.sl);
    const ev = o.probs.tp * TPR - o.probs.sl * SLR; ag.przewaga = to100(clamp(ev / 1.2, -1, 1));
    const dirAvg = 0.34 * ag.trend + 0.18 * ag.rewersja + 0.18 * ag.zmiennosc + 0.3 * ag.przewaga;
    let v = (50 + (dirAvg - 50) * 1.6) * (0.8 + 0.2 * ag.tarcza / 100) + Math.abs(sc) * 18 - 8;
    v = Math.round(clamp(v, 0, 100)); ag.router = v;
    const prevDec = o.decision, prevDir = o.dir; o.verdict = v; o.dir = dir; o.agents = ag;
    const lvl = d => d === 'ALERT' ? 2 : d === 'OBSERWUJ' ? 1 : 0, L0 = lvl(prevDec), m = prevDir && prevDir !== dir ? 0 : 5;
    let lv = v >= 70 ? 2 : v >= 45 ? 1 : 0; if (lv < L0 && v >= [0, 45, 70][L0] - m) lv = L0;
    o.decision = ag.tarcza < 30 ? 'BLOKADA' : ['POMIŃ', 'OBSERWUJ', 'ALERT'][lv];
    o.hist.push(v); if (o.hist.length > 120) o.hist.shift();
    const kier = AG.slice(0, 3).map(g => ({ g, v: ag[g.id] })).sort((x, y) => y.v - x.v);
    const za = kier.filter(x => x.v >= 60).map(x => x.g.name.toLowerCase()), przeciw = kier.filter(x => x.v < 40).map(x => x.g.name.toLowerCase());
    let why = za.length ? `${za.join(' i ')} za ${dir > 0 ? 'wzrostem' : 'spadkiem'}` : `słaba zgodność (${dir > 0 ? 'wzrost' : 'spadek'})`;
    if (przeciw.length) why += `; ${przeciw.join(', ')} przeciw`;
    if (reasons.length) why += '; ' + reasons.join(', ');
    why += `; szansa TP ${Math.round(o.probs.tp * 100)}% / SL ${Math.round(o.probs.sl * 100)}%`;
    o.reason = why;
    if (prevDec !== o.decision && (o.decision === 'ALERT' || prevDec === 'ALERT' || o.decision === 'BLOKADA')) push(S, { sym: a.sym, kind: o.decision, v, dir, text: `${o.decision} ${v} · ${dir > 0 ? 'KUP' : 'SPRZEDAJ'} · ${why}` });
    return o;
  }
  function push(S, e) { e.time = new Date(); V.log.unshift(e); if (V.log.length > 150) V.log.pop(); S.emit('vlog', e); }
  V.list = () => Object.values(V.by).sort((x, y) => y.verdict - x.verdict);
  SIM.on('tick', S => { if (S.t - V.lastT < 1 && V.lastT >= 0) return; V.lastT = S.t; for (const a of S.assets) evalAsset(S, a); S.emit('verdict', V); });
  SIM.on('signal', s => push(SIM, { sym: s.sym, kind: 'SYGNAŁ', v: (V.by[s.sym] || {}).verdict, dir: s.side === 'BUY' ? 1 : -1,
    text: `${s.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} @ ${s.price.toFixed(FX.pair(s.sym).digits)} · SL ${s.slPips.toFixed(1)} / TP ${s.tpPips.toFixed(1)} pips${s.muted ? ' · wyciszony: ' + s.muted : ''}${s.passH4 ? '' : ' · przeciw H4'}` }));
  return V;
})();
