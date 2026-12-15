/* ===== STRATEGIE: wybór reguły sygnału =====
   Każda strategia to czysta funkcja na zamkniętych świecach (BID). Ten sam kod liczy sygnały na żywo, w dzienniku i w backteście.

   prepare(id, bars) → at(i): sygnał na zamknięciu świecy i albo null:
     { side:'BUY'|'SELL', score:−1…+1, atr, slDist, tpDist (w cenie, od ceny wejścia), exp (ms: wyjście po czasie albo null), reasons:[{name,value}] }

   1) grid    — Swing H4 (obecna, domyślna; dawniej „Signal Grid”): 6 wskaźników → ocena, próg ±0,38 na M15, SL 1,5×ATR, TP 3×SL.
   2) scalp   — Scalping M5: trend EMA20/EMA50 na M5, cofnięcie do EMA20 i powrót, RSI(7) bez skrajności,
                tylko w sesji Londynu albo Nowego Jorku; SL 1,2×ATR(14), TP 1,5×SL, wyjście po czasie po 60 min.
   2b) scalp2 — Scalping M5 v2 (wg zestawu „najlepsze wskaźniki scalpingowe”): trzy układy wejścia, jeden sygnał na świecę,
                tylko w sesji Londynu albo Nowego Jorku; SL 1,2×ATR(14), wyjście po czasie po 60 min, koszt ≤20% SL.
                a) VWAP: zamknięcie przebija VWAP dnia (reset 17:00 NY, wolumen tickowy z cTradera; min. 1 h od początku dnia),
                   świeca w kierunku przebicia, potwierdzenie MACD(8,21,5): linia MACD po właściwej stronie linii sygnałowej (wymagane); rosnący histogram,
                   MACD daleko od zera oraz Stochastic(5,3,3) %K za %D i jeszcze nie w strefie 80/20 podnoszą ocenę (nie blokują). TP 1,5×SL.
                b) Keltner(7) + RSI(7) 80/20: cena dotknęła górnej (dolnej) wstęgi Keltnera, RSI(7) był w strefie wykupu (wyprzedaży)
                   i zawraca, świeca spadkowa (wzrostowa) albo doji, zamknięcie wraca do środka wstęgi. TP 1,5×SL.
                c) CPR z poprzedniego dnia (P, BC, TC, R1, S1): odbicie od S1/R1 w rynku bocznym (TP na P),
                   przebicie P z potwierdzeniem MACD (TP na R1/S1), wybicie R1/S1 w trendzie z rosnącym wolumenem tickowym (TP 1,5×SL).
                   TP z poziomu tylko, gdy wypada w 1–3×SL; inaczej brak sygnału.
                Stochastic i MACD służą tylko jako potwierdzenie (sam sygnał z nich nie powstaje). Dywergencje pominięte (za wolne do scalpingu).
                SL 3–4 pipsów z opisu nie jest używany: przy koszcie ~0,7–1 pipsa to 20–30% SL, więc filtr kosztów i tak by go odrzucał.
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
    scalp2: { rsiN: 7, rsiHi: 80, rsiLo: 20, kcN: 7, kcMult: 1.5, stoch: [5, 3, 3], stHi: 80, stLo: 20, macd: [8, 21, 5], minVwapBars: 12,
      dojiBody: 0.15, flatAtr: 0.3, volMult: 1.5, minPrevDayBars: 150, slAtr: 1.2, rr: 1.5, lvlRr: [1, 3], maxBars: 12, sessions: ['londyn', 'nowyjork'], maxCostShare: 0.2, lookback: 700 },
    london: { rangeFrom: 0, rangeTo: 7 * 60, tradeTo: 10 * 60, exitAt: 16 * 60, minRangeBars: 20, minRangeAtr: 2, maxRangeAtr: 12, minSlAtr: 1, rr: 2, maxCostShare: 0.15 }
  };

  const LIST = [
    { id: 'grid', name: 'Swing H4 (ocena wskaźników)', short: 'Swing H4', tf: 'M15', btTfs: ['M15', 'H1', 'H4'], rr: FX.CFG.rr, maxCostShare: null,
      desc: `6 wskaźników → ocena −1…+1, sygnał po przekroczeniu ±${String(FX.CFG.threshold).replace('.', ',')} na zamkniętej świecy M15. SL ${String(FX.CFG.slAtr).replace('.', ',')}×ATR, TP ${FX.CFG.rr}×SL.` },
    { id: 'scalp', name: 'Scalping M5', short: 'Scalping M5', tf: 'M5', h4: false, btTfs: ['M5'], rr: CFG.scalp.rr, maxCostShare: CFG.scalp.maxCostShare,
      desc: 'Trend EMA20/EMA50 na M5, cofnięcie do EMA20 i powrót w kierunku trendu, RSI(7) bez skrajności, tylko w sesji Londynu lub Nowego Jorku. SL 1,2×ATR, TP 1,5×SL, wyjście po 60 min. Pomija sygnał, gdy spread + prowizja > 20% SL. Bez filtra trendu H4.' },
    { id: 'scalp2', name: 'Scalping M5 v2 (VWAP, Keltner+RSI, CPR)', short: 'Scalping M5 v2', tf: 'M5', h4: false, btTfs: ['M5'], rr: CFG.scalp2.rr, maxCostShare: CFG.scalp2.maxCostShare, lookback: CFG.scalp2.lookback,
      desc: 'Trzy układy na M5 w sesji Londynu lub Nowego Jorku: przebicie VWAP dnia z potwierdzeniem MACD(8,21,5) i Stochastic(5,3,3); odbicie od wstęgi Keltnera(7) z RSI(7) wychodzącym ze strefy 80/20; poziomy CPR z poprzedniego dnia (odbicie od S1/R1, przebicie P, wybicie R1/S1). SL 1,2×ATR, TP 1,5×SL albo do poziomu CPR, wyjście po 60 min. Pomija sygnał, gdy spread + prowizja > 20% SL. Bez filtra trendu H4.' },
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

  // ===== 2b) Scalping M5 v2: VWAP, Keltner+RSI, CPR; MACD i Stochastic jako potwierdzenie =====
  const NY = 'America/New_York';
  // dzień handlowy FX zaczyna się o 17:00 czasu nowojorskiego (przesunięcie o 7 h daje datę dnia handlowego)
  function tradingDay(t) { const L = MARKET.local(NY, t + 7 * 3600e3); return L.y * 10000 + L.m * 100 + L.d; }
  // VWAP od początku dnia handlowego; typowa cena (H+L+C)/3 × wolumen tickowy. Bez wolumenu (symulacja) każda świeca waży 1.
  function vwapDaily(bars, day) {
    const out = new Array(bars.length), n = new Array(bars.length); let pv = 0, vs = 0, k = 0;
    for (let i = 0; i < bars.length; i++) {
      if (i && day[i] !== day[i - 1]) { pv = 0; vs = 0; k = 0; }
      const b = bars[i], v = b.v > 0 ? b.v : 1; pv += (b.h + b.l + b.c) / 3 * v; vs += v; k++; out[i] = pv / vs; n[i] = k;
    }
    return { vw: out, n };
  }
  // Stochastic: %K wygładzony, %D
  function stochastic(bars, kN, kS, dS) {
    const raw = bars.map((b, i) => { if (i < kN - 1) return NaN; let hh = -Infinity, ll = Infinity; for (let j = i - kN + 1; j <= i; j++) { hh = Math.max(hh, bars[j].h); ll = Math.min(ll, bars[j].l); } return hh > ll ? 100 * (b.c - ll) / (hh - ll) : 50; });
    const k = FX.sma(raw.map(x => isNaN(x) ? 50 : x), kS), d = FX.sma(k.map(x => isNaN(x) ? 50 : x), dS); return { k, d };
  }
  // CPR (Central Pivot Range) z poprzedniego dnia handlowego
  function cprLevels(bars, day, minBars) {
    const days = new Map(), order = [];
    for (let i = 0; i < bars.length; i++) { const b = bars[i]; let D = days.get(day[i]); if (!D) { D = { h: -Infinity, l: Infinity, c: b.c, n: 0 }; days.set(day[i], D); order.push(day[i]); } D.h = Math.max(D.h, b.h); D.l = Math.min(D.l, b.l); D.c = b.c; D.n++; }
    const lv = new Map();
    for (let j = 1; j < order.length; j++) { const P0 = days.get(order[j - 1]); if (P0.n < minBars) continue;
      const P = (P0.h + P0.l + P0.c) / 3, bc = (P0.h + P0.l) / 2, tc = 2 * P - bc;
      lv.set(order[j], { p: P, tc: Math.max(tc, bc), bc: Math.min(tc, bc), r1: 2 * P - P0.l, s1: 2 * P - P0.h }); }
    return lv;
  }
  // stan wskaźników Scalping M5 v2 na ostatniej zamkniętej świecy (dla werdyktu i panelu Sieć decyzyjna)
  function scalpState(bars) {
    const K = CFG.scalp2, n = bars.length, i = n - 1; if (n < 60) return null;
    const c = bars.map(b => b.c), A = FX.atr(bars, 14), A7 = FX.atr(bars, K.kcN), day = bars.map(b => tradingDay(b.t)), V = vwapDaily(bars, day);
    const r = FX.rsi(c, K.rsiN), kc = FX.ema(c, K.kcN), ST = stochastic(bars, ...K.stoch), cpr = cprLevels(bars, day, K.minPrevDayBars);
    return { t: bars[i].t, atr: A[i], vwap: V.n[i] >= K.minVwapBars ? V.vw[i] : null, vwapVol: bars.some(b => b.v > 0), rsi: r[i],
      kcMid: kc[i], kcUp: kc[i] + K.kcMult * A7[i], kcDn: kc[i] - K.kcMult * A7[i], stK: ST.k[i], stD: ST.d[i], cpr: cpr.get(day[i]) || null };
  }
  function prepScalp2(bars, tf = 'M5') {
    const K = CFG.scalp2, dur = FX.TF_MIN[tf] * 60e3, c = bars.map(b => b.c), A = FX.atr(bars, 14), A7 = FX.atr(bars, K.kcN);
    const day = bars.map(b => tradingDay(b.t)), V = vwapDaily(bars, day), hasVol = bars.some(b => b.v > 0);
    const r = FX.rsi(c, K.rsiN), kcM = FX.ema(c, K.kcN), up = kcM.map((m, i) => m + K.kcMult * A7[i]), dn = kcM.map((m, i) => m - K.kcMult * A7[i]);
    const ST = stochastic(bars, ...K.stoch), mF = FX.ema(c, K.macd[0]), mS = FX.ema(c, K.macd[1]), ml = mF.map((v, i) => v - mS[i]), sg = FX.ema(ml, K.macd[2]), hi = ml.map((v, i) => v - sg[i]);
    const e20 = FX.ema(c, 20), e50 = FX.ema(c, 50), vAvg = FX.sma(bars.map(b => b.v || 0), 20), cpr = cprLevels(bars, day, K.minPrevDayBars);
    const sess = MARKET.SESSIONS.filter(s => K.sessions.includes(s.id)), f = x => String(Math.round(x));
    return i => {
      if (i < 60 || !(A[i] > 0) || !(A7[i] > 0)) return null;
      const b = bars[i], p = bars[i - 1], tClose = b.t + dur;
      if (!sess.some(s => MARKET.sessionOpen(s, tClose - 1))) return null;
      const sl = K.slAtr * A[i], body = Math.abs(b.c - b.o), rng = b.h - b.l, doji = rng > 0 && body <= K.dojiBody * rng;
      const macdUp = hi[i] > 0, macdDn = hi[i] < 0, macdGrow = d => d * (hi[i] - hi[i - 1]) > 0, strong = d => d * ml[i] > 0.1 * A[i];
      const stK = ST.k[i], stD = ST.d[i], stUp = stK > stD, stDn = stK < stD;
      const out = (side, setup, tpDist, reasons, conf) => {
        const d = side === 'BUY' ? 1 : -1;
        return { side, setup, score: d * Math.min(0.85, 0.45 + 0.1 * conf), atr: A[i], slDist: sl, tpDist, exp: tClose + K.maxBars * dur, reasons: reasons.map(([name, v]) => ({ name, value: d * v })) };
      };
      // a) przebicie VWAP
      if (day[i] === day[i - 1] && V.n[i] >= K.minVwapBars) {
        const vw = V.vw[i], vwP = V.vw[i - 1], lbl = hasVol ? 'VWAP' : 'VWAP (bez wolumenu)';
        if (p.c <= vwP && b.c > vw && b.c > b.o && b.c > p.c && macdUp)
          return out('BUY', 'vwap', sl * K.rr, [[`Przebicie ${lbl} w górę`, 0.5], ['MACD(8,21,5) nad linią sygnałową' + (macdGrow(1) ? ', histogram rośnie' : '') + (strong(1) ? ', nad zerem' : ''), 0.3], ...(stUp && stK < K.stHi ? [[`Stochastic %K ${f(stK)} nad %D, poniżej 80`, 0.2]] : [])], 1 + (macdGrow(1) ? 1 : 0) + (strong(1) ? 1 : 0) + (stUp && stK < K.stHi ? 1 : 0));
        if (p.c >= vwP && b.c < vw && b.c < b.o && b.c < p.c && macdDn)
          return out('SELL', 'vwap', sl * K.rr, [[`Przebicie ${lbl} w dół`, 0.5], ['MACD(8,21,5) pod linią sygnałową' + (macdGrow(-1) ? ', histogram spada' : '') + (strong(-1) ? ', pod zerem' : ''), 0.3], ...(stDn && stK > K.stLo ? [[`Stochastic %K ${f(stK)} pod %D, powyżej 20`, 0.2]] : [])], 1 + (macdGrow(-1) ? 1 : 0) + (strong(-1) ? 1 : 0) + (stDn && stK > K.stLo ? 1 : 0));
      }
      // b) Keltner(7) + RSI(7) 80/20: odwrócenie przy wstędze
      const touchUp = Math.max(b.h, p.h) >= Math.min(up[i], up[i - 1]), touchDn = Math.min(b.l, p.l) <= Math.max(dn[i], dn[i - 1]);
      if (touchUp && r[i - 1] >= K.rsiHi && r[i] < r[i - 1] && (b.c < b.o || doji) && b.c < up[i]) {
        const st = ST.k[i - 1] >= K.stHi && stDn;
        return out('SELL', 'keltner', sl * K.rr, [['Dotknięcie górnej wstęgi Keltnera(7)', 0.4], [`RSI(7) ${f(r[i])} wychodzi z wykupu`, 0.4], ...(st ? [['Stochastic schodzi z wykupu', 0.2]] : [])], 1 + (st ? 1 : 0) + (doji ? 0 : 1));
      }
      if (touchDn && r[i - 1] <= K.rsiLo && r[i] > r[i - 1] && (b.c > b.o || doji) && b.c > dn[i]) {
        const st = ST.k[i - 1] <= K.stLo && stUp;
        return out('BUY', 'keltner', sl * K.rr, [['Dotknięcie dolnej wstęgi Keltnera(7)', 0.4], [`RSI(7) ${f(r[i])} wychodzi z wyprzedaży`, 0.4], ...(st ? [['Stochastic wychodzi z wyprzedaży', 0.2]] : [])], 1 + (st ? 1 : 0) + (doji ? 0 : 1));
      }
      // c) CPR z poprzedniego dnia
      const L = cpr.get(day[i]);
      if (L) {
        const lvlOk = t => t >= K.lvlRr[0] * sl && t <= K.lvlRr[1] * sl, flat = Math.abs(e20[i] - e50[i]) < K.flatAtr * A[i];
        const volUp = hasVol && vAvg[i - 1] > 0 && b.v > K.volMult * vAvg[i - 1];
        if (flat && b.l <= L.s1 && b.c > L.s1 && b.c > b.o && lvlOk(L.p - b.c))
          return out('BUY', 'cpr', L.p - b.c, [['Odbicie od S1 (CPR) w rynku bocznym', 0.6], ['TP na linii centralnej P', 0.2]], 1);
        if (flat && b.h >= L.r1 && b.c < L.r1 && b.c < b.o && lvlOk(b.c - L.p))
          return out('SELL', 'cpr', b.c - L.p, [['Odbicie od R1 (CPR) w rynku bocznym', 0.6], ['TP na linii centralnej P', 0.2]], 1);
        if (p.c <= L.p && b.c > L.p && b.c > b.o && macdUp && lvlOk(L.r1 - b.c))
          return out('BUY', 'cpr', L.r1 - b.c, [['Przebicie linii centralnej P (CPR) w górę', 0.5], ['MACD(8,21,5) potwierdza', 0.3], ['TP na R1', 0.1]], 2);
        if (p.c >= L.p && b.c < L.p && b.c < b.o && macdDn && lvlOk(b.c - L.s1))
          return out('SELL', 'cpr', b.c - L.s1, [['Przebicie linii centralnej P (CPR) w dół', 0.5], ['MACD(8,21,5) potwierdza', 0.3], ['TP na S1', 0.1]], 2);
        if (!flat && e20[i] > e50[i] && p.c <= L.r1 && b.c > L.r1 && b.c > b.o && (volUp || macdUp && macdGrow(1) && strong(1)))
          return out('BUY', 'cpr', sl * K.rr, [['Wybicie nad R1 (CPR) w trendzie', 0.5], [volUp ? 'Rosnący wolumen tickowy' : 'MACD(8,21,5) potwierdza', 0.3]], 2);
        if (!flat && e20[i] < e50[i] && p.c >= L.s1 && b.c < L.s1 && b.c < b.o && (volUp || macdDn && macdGrow(-1) && strong(-1)))
          return out('SELL', 'cpr', sl * K.rr, [['Wybicie pod S1 (CPR) w trendzie', 0.5], [volUp ? 'Rosnący wolumen tickowy' : 'MACD(8,21,5) potwierdza', 0.3]], 2);
      }
      return null;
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

  // zakres nocy 00:00–07:00 czasu Londynu dla dnia londyńskiego chwili t (dla sieci decyzyjnej w trybie London breakout)
  // ok = zakres kompletny i o szerokości w granicach jak w strategii (2–12 × ATR)
  function londonRange(bars, t, tf = 'M15') {
    const K = CFG.london, durMin = FX.TF_MIN[tf], T = MARKET.local(LON, t), A = FX.atr(bars, 14); let R = null;
    for (let i = 0; i < bars.length; i++) {
      const L = MARKET.local(LON, bars[i].t); if (L.y !== T.y || L.m !== T.m || L.d !== T.d) continue;
      if (L.min >= K.rangeFrom && L.min + durMin <= K.rangeTo) { R = R || { h: -Infinity, l: Infinity, n: 0 }; R.h = Math.max(R.h, bars[i].h); R.l = Math.min(R.l, bars[i].l); R.n++; R.atr = A[i]; }
    }
    if (!R) return null;
    R.mid = (R.h + R.l) / 2; R.w = R.h - R.l; R.min = T.min; R.y = T.y; R.m = T.m; R.d = T.d;
    R.ok = R.n >= K.minRangeBars && R.atr > 0 && R.w >= K.minRangeAtr * R.atr && R.w <= K.maxRangeAtr * R.atr;
    R.window = T.min >= K.rangeTo && T.min < K.tradeTo && T.dow >= 1 && T.dow <= 5;
    R.exitT = MARKET.at(LON, T.y, T.m, T.d, Math.floor(K.exitAt / 60), K.exitAt % 60);
    return R;
  }

  function prepare(id, bars, tf) {
    const s = get(id), t = tf || s.tf;
    if (s.id === 'scalp') return prepScalp(bars, t);
    if (s.id === 'scalp2') return prepScalp2(bars, t);
    if (s.id === 'london') return prepLondon(bars, t);
    return prepGrid(bars);
  }
  // sygnał ostatniej zamkniętej świecy (na żywo)
  function evaluateLast(id, bars, tf) { const n = get(id).lookback || 400, b = bars.length > n ? bars.slice(-n) : bars; if (b.length < 61) return null; return prepare(id, b, tf)(b.length - 1); }
  // czy koszty (spread + prowizja, w pipsach) mieszczą się w dozwolonym udziale SL
  function costOk(id, slPips, costPips) { const s = get(id); return s.maxCostShare == null || !(slPips > 0) || costPips <= s.maxCostShare * slPips; }
  // filtr trendu H4: strategie scalpingowe go nie używają (decyzja użytkownika 15.12.2026) — każdy kierunek przechodzi
  const usesH4 = id => get(id).h4 !== false;
  const h4Pass = (id, side, tr) => usesH4(id) ? FX.passH4(side, tr) : true;
  const costShare = (slPips, costPips) => slPips > 0 ? costPips / slPips : null;

  const STRAT = { LIST, BY, CFG, DEFAULT, get, forTf, prepare, evaluateLast, costOk, costShare, tradingDay, scalpState, londonRange, usesH4, h4Pass };
  if (isNode) module.exports = STRAT; else root.STRAT = STRAT;
})(typeof window !== 'undefined' ? window : globalThis);
