/* ===== STRATEGIE: wybór reguły sygnału =====
   Każda strategia to czysta funkcja na zamkniętych świecach (BID). Ten sam kod liczy sygnały na żywo, w dzienniku i w backteście.

   prepare(id, bars) → at(i): sygnał na zamknięciu świecy i albo null:
     { side:'BUY'|'SELL', score:−1…+1, atr, slDist, tpDist (w cenie, od ceny wejścia), exp (ms: wyjście po czasie albo null), reasons:[{name,value}] }

   1) grid    — Swing H4 (obecna, domyślna; dawniej „Signal Grid”): 6 wskaźników → ocena, próg ±0,38 na M15, SL 1,5×ATR, TP 3×SL.
   2) scalp   — Scalping M5: trend EMA20/EMA50 na M5, cofnięcie do EMA20 i powrót, RSI(7) bez skrajności,
                tylko w sesji Londynu albo Nowego Jorku; SL 1,2×ATR(14), TP 1,5×SL, wyjście po czasie po 60 min.
   3) london  — Poranne wybicie z sesji londyńskiej (M15): zakres cen z nocy 00:00–07:00 czasu Londynu,
                pierwsze zamknięcie świecy nad/pod zakresem między 07:00 a 10:00 = sygnał (najwyżej jeden na parę dziennie);
                SL w środku zakresu (co najmniej 1×ATR), TP 2×SL, wyjście po czasie o 16:00 czasu Londynu.

   Koszty: scalping i wybicie mają mały SL, więc spread + prowizja to duża część ruchu. Sygnał jest pomijany, gdy
   koszt transakcji przekracza ustalony udział w odległości SL (maxCostShare). Wartości to założenia do sprawdzenia w backteście.
*/
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const FX = isNode ? require('./fx.js') : root.FX;
  const MARKET = isNode ? require('./market.js') : root.MARKET;
  const LON = 'Europe/London';

  const CFG = {
    scalp: { emaFast: 20, emaSlow: 50, rsiN: 7, rsiBuy: [45, 75], rsiSell: [25, 55], minGapAtr: 0.1, slAtr: 1.2, rr: 1.5, maxBars: 12, sessions: ['londyn', 'nowyjork'], maxCostShare: 0.2 },
    london: { rangeFrom: 0, rangeTo: 7 * 60, tradeTo: 10 * 60, exitAt: 16 * 60, minRangeBars: 20, minRangeAtr: 2, maxRangeAtr: 12, minSlAtr: 1, rr: 2, maxCostShare: 0.15 }
  };

  const LIST = [
    { id: 'grid', name: 'Swing H4 (ocena wskaźników)', short: 'Swing H4', tf: 'M15', btTfs: ['M15', 'H1', 'H4'], rr: FX.CFG.rr, maxCostShare: null,
      desc: `6 wskaźników → ocena −1…+1, sygnał po przekroczeniu ±${String(FX.CFG.threshold).replace('.', ',')} na zamkniętej świecy M15. SL ${String(FX.CFG.slAtr).replace('.', ',')}×ATR, TP ${FX.CFG.rr}×SL.` },
    { id: 'scalp', name: 'Scalping M5', short: 'Scalping M5', tf: 'M5', btTfs: ['M5'], rr: CFG.scalp.rr, maxCostShare: CFG.scalp.maxCostShare,
      desc: 'Trend EMA20/EMA50 na M5, cofnięcie do EMA20 i powrót w kierunku trendu, RSI(7) bez skrajności, tylko w sesji Londynu lub Nowego Jorku. SL 1,2×ATR, TP 1,5×SL, wyjście po 60 min. Pomija sygnał, gdy spread + prowizja > 20% SL.' },
    { id: 'london', name: 'Wybicie sesji londyńskiej (rano)', short: 'London breakout', tf: 'M15', btTfs: ['M15'], rr: CFG.london.rr, maxCostShare: CFG.london.maxCostShare,
      desc: 'Zakres z nocy 00:00–07:00 czasu Londynu. Pierwsze zamknięcie świecy M15 nad zakresem (KUP) albo pod nim (SPRZEDAJ) między 07:00 a 10:00, najwyżej raz dziennie na parę. SL w środku zakresu, TP 2×SL, wyjście o 16:00 czasu Londynu. Pomija sygnał, gdy spread + prowizja > 15% SL.' }
  ];
  const BY = {}; for (const s of LIST) BY[s.id] = s;
  const DEFAULT = 'grid';
  const get = id => BY[id] || BY[DEFAULT];
  const forTf = tf => LIST.filter(s => s.tf === tf);

  // ===== 1) Swing H4 (id grid) =====
  function prepGrid(bars) {
    const S = FX.series(bars);
    return i => {
      const s = S[i]; if (!s || Math.abs(s.score) <= FX.CFG.threshold) return null;
      const sl = FX.CFG.slAtr * s.atr;
      return { side: s.score > 0 ? 'BUY' : 'SELL', score: s.score, atr: s.atr, slDist: sl, tpDist: sl * FX.CFG.rr, exp: null, reasons: FX.topReasons(s.ind) };
    };
  }

  // ===== 2) Scalping M5 =====
  function prepScalp(bars, tf = 'M5') {
    const K = CFG.scalp, dur = FX.TF_MIN[tf] * 60e3, c = bars.map(b => b.c);
    const ef = FX.ema(c, K.emaFast), es = FX.ema(c, K.emaSlow), r = FX.rsi(c, K.rsiN), A = FX.atr(bars, 14);
    const sess = MARKET.SESSIONS.filter(s => K.sessions.includes(s.id));
    return i => {
      if (i < 60 || !(A[i] > 0)) return null;
      const b = bars[i], p = bars[i - 1], tClose = b.t + dur, gap = ef[i] - es[i];
      if (Math.abs(gap) < K.minGapAtr * A[i]) return null;                        // brak wyraźnego trendu
      let side = null;
      if (gap > 0 && p.l <= ef[i - 1] && b.c > ef[i] && b.c > b.o && r[i] >= K.rsiBuy[0] && r[i] <= K.rsiBuy[1]) side = 'BUY';
      else if (gap < 0 && p.h >= ef[i - 1] && b.c < ef[i] && b.c < b.o && r[i] >= K.rsiSell[0] && r[i] <= K.rsiSell[1]) side = 'SELL';
      if (!side) return null;
      if (!sess.some(s => MARKET.sessionOpen(s, tClose - 1))) return null;         // tylko płynne godziny (węższy spread)
      const d = side === 'BUY' ? 1 : -1, str = Math.tanh(Math.abs(gap) / A[i]), sl = K.slAtr * A[i];
      return { side, score: d * (0.45 + 0.4 * str), atr: A[i], slDist: sl, tpDist: sl * K.rr, exp: tClose + K.maxBars * dur,
        reasons: [{ name: 'Trend EMA20/EMA50 (M5)', value: d * str }, { name: 'Cofnięcie do EMA20', value: d * 0.5 }, { name: `RSI(7) ${Math.round(r[i])}`, value: d * 0.3 }] };
    };
  }

  // ===== 3) Wybicie sesji londyńskiej =====
  function prepLondon(bars, tf = 'M15') {
    const K = CFG.london, dur = FX.TF_MIN[tf] * 60e3, durMin = FX.TF_MIN[tf], A = FX.atr(bars, 14);
    const day = new Array(bars.length), min = new Array(bars.length), ranges = new Map(), first = new Map();
    for (let i = 0; i < bars.length; i++) {
      const L = MARKET.local(LON, bars[i].t); day[i] = L.y * 10000 + L.m * 100 + L.d; min[i] = L.min;
      if (L.min >= K.rangeFrom && L.min + durMin <= K.rangeTo) {                    // świeca w całości w zakresie nocnym
        const R = ranges.get(day[i]) || { h: -Infinity, l: Infinity, n: 0, y: L.y, m: L.m, d: L.d };
        R.h = Math.max(R.h, bars[i].h); R.l = Math.min(R.l, bars[i].l); R.n++; R.atr = A[i]; ranges.set(day[i], R); // ATR z końca nocy, bez świecy wybicia
      } else if (L.min >= K.rangeTo && L.min + durMin <= K.tradeTo && !first.has(day[i])) {
        const R = ranges.get(day[i]);                                                 // pierwsze zamknięcie poza zakresem w oknie porannym
        if (R && (bars[i].c > R.h || bars[i].c < R.l)) first.set(day[i], i);
      }
    }
    return i => {
      if (first.get(day[i]) !== i) return null;
      const R = ranges.get(day[i]); if (!R || R.n < K.minRangeBars || !(R.atr > 0)) return null;
      const w = R.h - R.l, a = R.atr; if (w < K.minRangeAtr * a || w > K.maxRangeAtr * a) return null; // zakres za wąski (szum) albo za szeroki (ruch już był)
      const b = bars[i], side = b.c > R.h ? 'BUY' : 'SELL', d = side === 'BUY' ? 1 : -1, mid = (R.h + R.l) / 2;
      const sl = Math.max(Math.abs(b.c - mid), K.minSlAtr * a), out = side === 'BUY' ? b.c - R.h : R.l - b.c;
      return { side, score: d * (0.5 + 0.3 * Math.tanh(out / a)), atr: a, slDist: sl, tpDist: sl * K.rr,
        exp: MARKET.at(LON, R.y, R.m, R.d, Math.floor(K.exitAt / 60), K.exitAt % 60), range: { h: R.h, l: R.l },
        reasons: [{ name: side === 'BUY' ? 'Wybicie nad zakres nocy' : 'Wybicie pod zakres nocy', value: d * 0.6 }, { name: `Zakres ${(w / a).toFixed(1).replace('.', ',')}×ATR`, value: d * 0.3 }] };
    };
  }

  function prepare(id, bars, tf) {
    const s = get(id), t = tf || s.tf;
    if (s.id === 'scalp') return prepScalp(bars, t);
    if (s.id === 'london') return prepLondon(bars, t);
    return prepGrid(bars);
  }
  // sygnał ostatniej zamkniętej świecy (na żywo)
  function evaluateLast(id, bars, tf) { const b = bars.length > 400 ? bars.slice(-400) : bars; if (b.length < 61) return null; return prepare(id, b, tf)(b.length - 1); }
  // czy koszty (spread + prowizja, w pipsach) mieszczą się w dozwolonym udziale SL
  function costOk(id, slPips, costPips) { const s = get(id); return s.maxCostShare == null || !(slPips > 0) || costPips <= s.maxCostShare * slPips; }
  const costShare = (slPips, costPips) => slPips > 0 ? costPips / slPips : null;

  const STRAT = { LIST, BY, CFG, DEFAULT, get, forTf, prepare, evaluateLast, costOk, costShare };
  if (isNode) module.exports = STRAT; else root.STRAT = STRAT;
})(typeof window !== 'undefined' ? window : globalThis);
