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

   4) pa      — Price Action (bez wskaźników; prośba użytkownika 16.12.2026). Analiza od góry:
                H4: struktura rynku z fraktalnych szczytów i dołków (2 świece z każdej strony): HH+HL = wzrost, LH+LL = spadek, inaczej konsolidacja;
                    strefy S/R = co najmniej 2 szczyty/dołki z ostatnich 120 świec H4 w odległości ≤0,35×ATR(H4), bez względu na typ (zmiana biegunów).
                H1: formacja na zamkniętej świecy (H1 składane ze świec M15):
                    Pin Bar — knot ≥ 2/3 świecy, dotyka strefy, zamknięcie po właściwej stronie; aktywacja za przeciwnym końcem świecy, SL za knotem, TP najbliższy poziom H4 (min. 1:2).
                    Fakey — matka → Inside Bar → fałszywe wybicie jednej strony i zamknięcie z powrotem w zakresie matki; aktywacja za świecą Fakey, SL za jej ekstremum, TP ekstremum trendu H4 (min. 1:2).
                    Outside Bar (objęcie) — korpus obejmuje korpus poprzedniej świecy przeciwnego koloru, na strefie; wejście od razu po zamknięciu, SL za ekstremum formacji, TP najbliższy poziom H4 (min. 1:2);
                        przy SL > 2,5×ATR(H1) brak sygnału (wariant „na korekcie” wymagałby zlecenia Limit).
                    Inside Bar — tylko w kierunku trendu H4; aktywacja za ekstremum matki, SL za przeciwną stroną matki (za Inside Barem, gdy matka > 2,5×ATR), TP 2× wysokość matki.
                    Nigdy pod prąd struktury H4. Gdy po drodze nie ma poziomu H4: TP 3×SL; poziom dalej niż 5×SL: TP 5×SL.
                M15: aplikacja składa tylko zlecenia rynkowe, więc zlecenie Stop jest zastąpione wejściem po zamknięciu świecy M15 za poziomem aktywacji
                    (bufor 0,1×ATR(H1)). Oczekująca formacja przepada po 4 h, po dotknięciu poziomu SL, gdy zamknięcie odjechało od aktywacji o > 0,5×SL albo gdy pojawi się nowa formacja.
                Wejścia „Limit na 50% świecy” nie są obsługiwane. Break-even po 1:1 robi trailing stop (shared/trailing.js), częściowe zamknięcie 50% — nie.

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
    pa: { patternMin: 60, swingK: 2, h4Look: 120, zoneAtr: 0.35, nearAtr: 0.3, minTouches: 2, pinWick: 2 / 3, minRangeAtr: 0.5, bufAtr: 0.1,
      validBars: 4, chaseSl: 0.5, minRr: 2, maxRr: 5, openRr: 3, ibMult: 2, ibAggrAtr: 2.5, engMaxSlAtr: 2.5, rank: ['fakey', 'pin', 'engulf', 'inside'], maxCostShare: 0.15, lookback: 400 },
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
      desc: 'Zakres z nocy 00:00–07:00 czasu Londynu. Pierwsze zamknięcie świecy M15 nad zakresem (KUP) albo pod nim (SPRZEDAJ) między 07:00 a 10:00, najwyżej raz dziennie na parę. SL w środku zakresu, TP 2×SL, wyjście o 16:00 czasu Londynu. Pomija sygnał, gdy spread + prowizja > 15% SL.' },
    { id: 'pa', name: 'Price Action (Pin Bar, Inside Bar, objęcie, Fakey)', short: 'Price Action', tf: 'M15', h4: false, btTfs: ['M15'], rr: CFG.pa.openRr, maxCostShare: CFG.pa.maxCostShare, lookback: CFG.pa.lookback,
      desc: 'Bez wskaźników. Struktura rynku i strefy wsparcia/oporu z H4, formacje na zamkniętej świecy H1: Pin Bar i objęcie na strefie, Fakey, Inside Bar tylko z trendem H4. Wejście po zamknięciu świecy M15 za poziomem aktywacji formacji (zamiast zlecenia Stop), objęcie od razu po zamknięciu. SL za ekstremum formacji, TP na najbliższym poziomie H4 (min. R:R 1:2), Inside Bar 2× matka. Nigdy pod prąd struktury H4. Pomija sygnał, gdy spread + prowizja > 15% SL.' }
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

  // ===== 4) Price Action: struktura H4, strefy S/R H4, formacje świecowe H1, aktywacja na zamknięciu M15 =====
  // świece wyższego interwału złożone ze świec bazowych (n = liczba świec bazowych w środku, i1 = indeks ostatniej)
  function aggregate(bars, tfMin) {
    const d = tfMin * 60e3, out = [];
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i], t = Math.floor(b.t / d) * d, L = out[out.length - 1];
      if (!L || L.t !== t) out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, n: 1, i0: i, i1: i });
      else { L.h = Math.max(L.h, b.h); L.l = Math.min(L.l, b.l); L.c = b.c; L.n++; L.i1 = i; }
    }
    return out;
  }
  // szczyty i dołki fraktalne (k świec po obu stronach); potwierdzone dopiero po k kolejnych świecach
  function swings(h, k) {
    const out = [];
    for (let m = k; m < h.length - k; m++) {
      let hi = true, lo = true;
      for (let j = 1; j <= k; j++) { if (!(h[m].h > h[m - j].h && h[m].h >= h[m + j].h)) hi = false; if (!(h[m].l < h[m - j].l && h[m].l <= h[m + j].l)) lo = false; }
      if (hi) out.push({ m, px: h[m].h, type: 'H' }); if (lo) out.push({ m, px: h[m].l, type: 'L' });
    }
    return out;
  }
  const PA_NAMES = { pin: 'Pin Bar', inside: 'Inside Bar', engulf: 'Outside Bar (objęcie)', fakey: 'Fakey' };
  // strefy z punktów zwrotnych: szczyty i dołki blisko siebie (bez względu na typ — przebity opór staje się wsparciem)
  function clusterZones(pts, tol, minN) {
    const zones = [];
    for (const s of [...pts].sort((x, y) => x.px - y.px)) {
      const z = zones[zones.length - 1];
      if (z && s.px - z.lo <= tol) { z.hi = Math.max(z.hi, s.px); z.n++; z.types.add(s.type); }
      else zones.push({ lo: s.px, hi: s.px, n: 1, types: new Set([s.type]) });
    }
    return zones.filter(z => z.n >= minN).map(z => ({ lo: z.lo, hi: z.hi, n: z.n, flip: z.types.size > 1 }));
  }
  const structTrend = (hs, ls) => {
    if (hs.length < 2 || ls.length < 2) return 'range';
    const [h1, h2] = hs.slice(-2), [l1, l2] = ls.slice(-2);
    return h2.px > h1.px && l2.px > l1.px ? 'up' : h2.px < h1.px && l2.px < l1.px ? 'down' : 'range';
  };
  // wspólny model Price Action: świece H1 ze świec bazowych, kontekst H4 (struktura, strefy), formacje na zamkniętej świecy H1
  function paModel(bars, tf = 'M15', ctx = {}) {
    const K = CFG.pa, base = FX.TF_MIN[tf], per = Math.round(K.patternMin / base), n = bars.length;
    if (n < 60 || !(per >= 1)) return null;
    const H = aggregate(bars, K.patternMin), A1 = FX.atr(H, 14);
    // H4: z własnych świec, gdy historia jest dość długa (backtest — zawsze ten sam szereg cen), inaczej świece H4 z cTradera (na żywo jest tylko 400 × M15)
    const own = aggregate(bars, 240).filter(b => b.n === Math.round(240 / base)), h4src = own.length >= K.h4Look + 20 || !(ctx.h4 && ctx.h4.length >= 30) ? own : ctx.h4;
    const A4 = FX.atr(h4src, 14), SW = swings(h4src, K.swingK), d4 = 240 * 60e3, cache = new Map();
    const c4 = h4src.map(b => b.c), E20 = FX.ema(c4, 20), E50 = FX.ema(c4, 50);
    const dg = bars[n - 1].c < 20 ? 5 : 3, px = x => x.toFixed(dg).replace('.', ','), r1 = x => x.toFixed(1).replace('.', ',');
    function lastH4(t) { let lo = 0, hi = h4src.length - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (h4src[m].t + d4 <= t) { ans = m; lo = m + 1; } else hi = m - 1; } return ans; }
    // stan wyższego interwału po zamknięciu H4 nr k: trend ze struktury i strefy S/R
    function ctxH4(k) {
      if (cache.has(k)) return cache.get(k);
      let R = null;
      const a = A4[k];
      if (k >= 20 && a > 0) {
        const pts = SW.filter(s => s.m <= k - K.swingK && s.m >= k - K.h4Look);
        const hs = pts.filter(s => s.type === 'H'), ls = pts.filter(s => s.type === 'L');
        const key = clusterZones(pts, K.zoneAtr * a, K.minTouches);
        R = { k, trend: structTrend(hs, ls), key, pts, a, hs, ls, maxH: hs.length ? Math.max(...hs.map(s => s.px)) : null, minL: ls.length ? Math.min(...ls.map(s => s.px)) : null,
          e20: k >= 49 ? E20[k] : null, e50: k >= 49 ? E50[k] : null };
      }
      cache.set(k, R); return R;
    }
    const zoneAt = (zones, a, d, ext, close) => { // strefa wsparcia (d=1) dotknięta dołkiem, zamknięcie nad nią; opór (d=−1) odwrotnie
      const nr = K.nearAtr * a;
      return zones.find(z => d > 0 ? ext <= z.hi + nr && ext >= z.lo - 2 * nr && close >= z.lo : ext >= z.lo - nr && ext <= z.hi + 2 * nr && close <= z.hi) || null;
    };
    // najbliższy poziom strukturalny za ceną from (strefa albo szczyt/dołek H4)
    function nextLevel(C, d, from, minGap) {
      const c = [];
      for (const z of C.key) c.push(d > 0 ? z.lo : z.hi);
      for (const s of C.pts) c.push(s.px);
      const ok = c.filter(x => d * (x - from) > minGap).sort((x, y) => d * (x - y));
      return ok.length ? ok[0] : null;
    }
    // wszystkie formacje na zamkniętej świecy H1 nr j (bez filtrów trendu i strefy); buf = bufor SL/aktywacji w ATR(H1)
    function raw(j, bufK = K.bufAtr) {
      const b = H[j], a1 = A1[j]; if (j < 16 || b.n !== per || !(a1 > 0)) return null;
      const k = lastH4(b.t + K.patternMin * 60e3), C = k >= 0 ? ctxH4(k) : null; if (!C) return null;
      const p = H[j - 1], q = H[j - 2], rng = b.h - b.l, buf = bufK * a1, out = [];
      if (p.n !== per) return null;
      const body = Math.abs(b.c - b.o), zAt = (d, ext) => zoneAt(C.key, C.a, d, ext, b.c);
      // Pin Bar: knot ≥ 2/3 świecy; aktywacja za przeciwnym końcem świecy, SL za knotem
      if (rng >= K.minRangeAtr * a1) for (const d of [1, -1]) {
        const wick = d > 0 ? Math.min(b.o, b.c) - b.l : b.h - Math.max(b.o, b.c);
        if (wick < K.pinWick * rng) continue;
        const ext = d > 0 ? b.l : b.h;
        out.push({ type: 'pin', d, ext, sig: rng, trigger: d > 0 ? b.h + buf : b.l - buf, sl: ext - d * buf, z: zAt(d, ext), tp: 'level', minRr: K.minRr,
          why: `${PA_NAMES.pin} ${d > 0 ? 'wzrostowy' : 'spadkowy'} na H1 (knot ${Math.round(wick / rng * 100)}% świecy)`, entry: `zamknięcie M15 ${d > 0 ? 'nad szczytem' : 'pod dołkiem'} Pin Bara (${px(d > 0 ? b.h + buf : b.l - buf)})` });
      }
      // Fakey: matka (q) → inside bar (p) → fałszywe wybicie jednej strony i zamknięcie z powrotem w zakresie matki
      if (p.h <= q.h && p.l >= q.l && q.n === per) for (const d of [1, -1]) {
        const fake = d > 0 ? b.l < p.l && b.h < q.h : b.h > p.h && b.l > q.l, back = b.c <= q.h && b.c >= q.l && (d > 0 ? b.c - b.l : b.h - b.c) >= 0.5 * rng;
        if (!fake || !back) continue;
        const ext = d > 0 ? b.l : b.h;
        out.push({ type: 'fakey', d, ext, sig: rng, trigger: d > 0 ? b.h + buf : b.l - buf, sl: ext - d * buf, z: zAt(d, ext), tp: 'extreme', minRr: K.minRr,
          why: `${PA_NAMES.fakey} ${d > 0 ? 'wzrostowy' : 'spadkowy'} na H1 (fałszywe wybicie ${d > 0 ? 'dołem' : 'górą'} z Inside Bara)`, entry: `zamknięcie M15 ${d > 0 ? 'nad szczytem' : 'pod dołkiem'} świecy Fakey (${px(d > 0 ? b.h + buf : b.l - buf)})` });
      }
      // Outside Bar / objęcie: korpus obejmuje korpus poprzedniej (przeciwnego koloru); wejście rynkowe po zamknięciu
      for (const d of [1, -1]) {
        const eng = d > 0 ? p.c < p.o && b.c > b.o && b.c >= p.o && b.o <= p.c : p.c > p.o && b.c < b.o && b.c <= p.o && b.o >= p.c;
        if (!eng || body <= Math.abs(p.c - p.o)) continue;
        const ext = d > 0 ? Math.min(b.l, p.l) : Math.max(b.h, p.h);
        out.push({ type: 'engulf', d, ext, sig: rng, trigger: null, close: b.c, sl: ext - d * buf, z: zAt(d, ext), tp: 'level', minRr: K.minRr,
          why: `${PA_NAMES.engulf} ${d > 0 ? 'hossy' : 'bessy'} na H1`, entry: 'rynkowe po zamknięciu świecy obejmującej' });
      }
      // Inside Bar: w całości w zakresie matki; aktywacja za ekstremum matki (w obie strony — kierunek wybiera trend)
      if (b.h <= p.h && b.l >= p.l && (b.h < p.h || b.l > p.l)) for (const d of [1, -1]) {
        const mr = p.h - p.l, aggr = mr > K.ibAggrAtr * a1;
        const sl = aggr ? (d > 0 ? b.l - buf : b.h + buf) : (d > 0 ? p.l - buf : p.h + buf), trig = d > 0 ? p.h + buf : p.l - buf;
        out.push({ type: 'inside', d, ext: d > 0 ? p.l : p.h, sig: mr, trigger: trig, sl, z: null, tp: 'mother', mr, aggr, minRr: 0,
          why: `${PA_NAMES.inside} na H1 ${d > 0 ? '(wybicie w górę)' : '(wybicie w dół)'} (matka ${r1(mr / a1)}×ATR)`, entry: `zamknięcie M15 ${d > 0 ? 'nad szczytem' : 'pod dołkiem'} świecy matki (${px(trig)})`,
          slTxt: aggr ? 'SL za Inside Barem (matka bardzo duża)' : 'SL za przeciwną stroną matki' });
      }
      return out.map(S => ({ ...S, j, C, i1: b.i1, a1, born: b.t + K.patternMin * 60e3 })).sort((x, y) => K.rank.indexOf(x.type) - K.rank.indexOf(y.type));
    }
    return { K, H, A1, per, n, h4src, lastH4, ctxH4, zoneAt, nextLevel, raw, px, r1, bars };
  }

  function prepPA(bars, tf = 'M15', ctx = {}) {
    const M = paModel(bars, tf, ctx); if (!M) return () => null;
    const { K, H, per, n, nextLevel, raw, px, r1 } = M, sigs = new Map();
    const zTxt = (z, d) => `${d > 0 ? 'Wsparcie' : 'Opór'} H4 ${px(z.lo)}–${px(z.hi)} (${z.n} dotknięcia${z.flip ? ', zmiana biegunów' : ''})`;
    const trTxt = t => t === 'up' ? 'Struktura H4: wyższe szczyty i dołki (HH/HL)' : t === 'down' ? 'Struktura H4: niższe szczyty i dołki (LH/LL)' : 'Struktura H4: konsolidacja';
    const against = (S) => S.d > 0 ? S.C.trend === 'down' : S.C.trend === 'up';
    // formacja strategii na zamkniętej świecy H1 nr j: Pin Bar i objęcie na strefie, Fakey, Inside Bar z trendem; nigdy pod prąd H4
    function detect(j) {
      const all = raw(j); if (!all) return null;
      const ok = all.filter(S => {
        if (against(S)) return false;
        if (S.type === 'pin') return !!S.z;
        if (S.type === 'engulf') return !!S.z && Math.abs(S.close - S.sl) <= K.engMaxSlAtr * S.a1;  // za długa świeca: wejście na korekcie nieobsługiwane
        if (S.type === 'inside') return S.C.trend !== 'range' && S.d === (S.C.trend === 'up' ? 1 : -1);
        return true;
      });
      if (!ok.length) return null;
      const S = ok[0];
      return S.type === 'inside' ? { ...S, why: `${PA_NAMES.inside} na H1 w trendzie ${S.d > 0 ? 'wzrostowym' : 'spadkowym'} (matka ${r1(S.mr / S.a1)}×ATR)` } : S;
    }
    // sygnał (wejście po cenie close świecy bazowej i): SL ze świecy formacji, TP wg rodzaju formacji
    function fire(S, i) {
      const b = bars[i], e = b.c, d = S.d, slD = d * (e - S.sl), C = S.C; if (!(slD > 0)) return null;
      let tp = null, tpTxt = '';
      if (S.tp === 'mother') { tp = e + d * K.ibMult * S.mr; tpTxt = `TP ${K.ibMult}× wysokość matki`; }
      else {
        const lv = S.tp === 'extreme' ? (d > 0 ? C.maxH : C.minL) : nextLevel(C, d, e, 0.2 * slD);
        const far = lv != null && d * (lv - e) > 0.2 * slD ? lv : null;
        if (far == null) { tp = e + d * K.openRr * slD; tpTxt = `TP ${K.openRr}×SL (brak poziomu H4 po drodze)`; }
        else {
          const rr = d * (far - e) / slD; if (rr < S.minRr) return null;                           // za mało miejsca do najbliższego poziomu
          if (rr > K.maxRr) { tp = e + d * K.maxRr * slD; tpTxt = `TP ${K.maxRr}×SL (poziom H4 dalej)`; }
          else { tp = far; tpTxt = `TP na ${S.tp === 'extreme' ? (d > 0 ? 'szczycie' : 'dołku') + ' trendu' : 'najbliższym poziomie'} H4 ${px(far)}`; }
        }
      }
      const tpD = d * (tp - e); if (!(tpD > 0)) return null;
      const rr = tpD / slD, aligned = (d > 0 && C.trend === 'up') || (d < 0 && C.trend === 'down'), conf = (aligned ? 1 : 0) + (S.z ? 1 : 0) + (rr >= 3 ? 1 : 0);
      const side = d > 0 ? 'BUY' : 'SELL', reasons = [[S.why, 0.4], [trTxt(C.trend), aligned ? 0.3 : 0.1]];
      if (S.z) reasons.push([zTxt(S.z, d), 0.3]);
      reasons.push([`Wejście: ${S.entry}`, 0.1], [`${S.slTxt || 'SL za ekstremum formacji'} ${px(S.sl)} · ${tpTxt} · R:R 1:${r1(rr)}`, 0.1]);
      return { side, setup: S.type, score: d * Math.min(0.85, 0.5 + 0.1 * conf), atr: S.a1, slDist: slD, tpDist: tpD, exp: null,
        pa: { pattern: S.type, name: PA_NAMES[S.type], trigger: S.trigger, sl: S.sl, tp, rr, trend: C.trend, zone: S.z ? { lo: S.z.lo, hi: S.z.hi } : null, patternT: H[S.j].t },
        reasons: reasons.map(([name, v]) => ({ name, value: d * v })) };
    }
    // przebieg po świecach bazowych: nowa formacja zastępuje oczekującą; oczekująca wygasa, gdy cena dotknie SL, odjedzie za daleko albo minie czas
    const byI1 = new Map(); for (let j = 0; j < H.length; j++) if (H[j].n === per) byI1.set(H[j].i1, j);
    let pend = null;
    for (let i = 0; i < n; i++) {
      const b = bars[i];
      if (pend && i > pend.i1) {
        const d = pend.d, hitSl = d > 0 ? b.l <= pend.sl : b.h >= pend.sl;
        if (hitSl || i - pend.i1 > K.validBars * per) pend = null;
        else if (d * (b.c - pend.trigger) >= 0) {
          if (d * (b.c - pend.trigger) <= K.chaseSl * d * (pend.trigger - pend.sl)) { const s = fire(pend, i); if (s) sigs.set(i, s); }
          pend = null;
        }
      }
      if (byI1.has(i)) {
        const S = detect(byI1.get(i));
        if (S) { if (S.trigger == null) { const s = fire(S, i); if (s) sigs.set(i, s); pend = null; } else pend = S; }
      }
    }
    return i => sigs.get(i) || null;
  }

  // ===== Price Action: macierz scoringowa sieci decyzyjnej (prośba użytkownika 16.12.2026) =====
  // Otwarcie: Struktura H4 30 · Strefa S/R 25 · Formacja 20 · Konfluencja 15 · R:R 10 = 100 pkt.
  //   Struktura: 30 zgodnie z trendem H4, 15 konsolidacja, 0 + WETO pod prąd H4 (bez weta, gdy struktura H1 już się odwróciła w stronę wejścia).
  //   Strefa: 25 strefa H4 (≥ 2 dotknięcia, także zmiana biegunów), 10 strefa lokalna z H1, 0 brak („próżnia”).
  //   Formacja: 20 Pin Bar / objęcie / Fakey na strefie, 10 te same poza strefą albo Inside Bar.
  //   Konfluencja: 15 geometria (Fibonacci 50–61,8% ostatniego impulsu H4, linia trendu H4 przez 2 ostatnie dołki/szczyty, poziom okrągły co 50 pipsów);
  //     wersja hybrydowa zamiast geometrii: EMA20/EMA50 H4 przy strefie 10 + ATR 5 (świeca sygnalna ≤ 2,5 × ATR(14) H1) — liczy się większa z dwóch wartości.
  //   R:R do najbliższej przeszkody H4 (cena aktywacji → SL z buforem 0,5 × ATR): 10 od 1:2,5, 5 od 1:1,5, 0 + WETO poniżej 1:1,5.
  //   WETO też: świeca sygnalna > 2,5 × ATR(14) H1 (wyczerpanie ruchu). Lokalizacja (struktura + strefa) < 40 pkt → para pominięta.
  //   Próg: 85–100 setup A+ (pełne ryzyko), 70–84 setup B (połowa ryzyka), poniżej 70 albo weto — brak transakcji.
  const NETPA = { bufAtr: 0.5, sigMaxAtr: 2.5, minLoc: 40, roundPips: 50, partial: 0.5 };
  function paScore(S, M, loc) {
    const K = CFG.pa, C = S.C, d = S.d, a = C.a, tol = K.nearAtr * a, px = M.px, r1 = M.r1, veto = [], t = {};
    const want = d > 0 ? 'up' : 'down', opp = d > 0 ? 'down' : 'up';
    // 1) struktura H4
    let st = C.trend === want ? 30 : C.trend === 'range' ? 15 : 0;
    t.struct = C.trend === want ? `zgodnie z trendem H4 (${d > 0 ? 'HH/HL' : 'LH/LL'})` : C.trend === 'range' ? 'konsolidacja H4' : `pod prąd trendu H4 (${d > 0 ? 'LH/LL' : 'HH/HL'})`;
    if (C.trend === opp) { if (loc.trend === want) t.struct += ', struktura H1 już odwrócona'; else veto.push('pod prąd trendu H4 bez odwrócenia struktury'); }
    // 2) strefa S/R
    const zl = S.z ? null : M.zoneAt(loc.zones, loc.a, d, S.ext, S.close != null ? S.close : M.H[S.j].c), lv = S.z ? 25 : zl ? 10 : 0, Z = S.z || zl;
    t.level = S.z ? `${d > 0 ? 'wsparcie' : 'opór'} H4 ${px(S.z.lo)}–${px(S.z.hi)} (${S.z.n} dotknięcia${S.z.flip ? ', zmiana biegunów' : ''})` : zl ? `lokalna strefa H1 ${px(zl.lo)}–${px(zl.hi)}` : 'brak strefy w pobliżu (próżnia)';
    // 3) formacja
    const book = S.type !== 'inside', tr = book && Z ? 20 : 10;
    t.trig = `${S.why}${book ? (Z ? ', na poziomie' : ', poza strefą') : ''}`;
    // 4) konfluencja geometryczna (albo hybrydowa: EMA + ATR)
    const X = Z ? (Z.lo + Z.hi) / 2 : S.ext, near = (y, w = tol) => y != null && Math.abs(X - y) <= w + (Z ? (Z.hi - Z.lo) / 2 : 0);
    const step = X < 20 ? NETPA.roundPips * 1e-4 : NETPA.roundPips * 1e-2, rnd = Math.round(X / step) * step, geo = [];
    if (near(rnd)) geo.push(`poziom okrągły ${px(rnd)}`);
    const hs = C.hs, ls = C.ls;
    if (d > 0 && hs.length && ls.length) { const Hh = hs[hs.length - 1], Lb = ls.filter(s => s.m < Hh.m).pop(); if (Lb) { const R = Hh.px - Lb.px, f5 = Hh.px - 0.5 * R, f6 = Hh.px - 0.618 * R; if (X <= f5 + tol && X >= f6 - tol) geo.push('Fibonacci 50–61,8%'); } }
    if (d < 0 && hs.length && ls.length) { const Ll = ls[ls.length - 1], Hb = hs.filter(s => s.m < Ll.m).pop(); if (Hb) { const R = Hb.px - Ll.px, f5 = Ll.px + 0.5 * R, f6 = Ll.px + 0.618 * R; if (X >= f5 - tol && X <= f6 + tol) geo.push('Fibonacci 50–61,8%'); } }
    const two = d > 0 ? ls.slice(-2) : hs.slice(-2);
    if (two.length === 2 && two[1].m > two[0].m && d * (two[1].px - two[0].px) > 0) { const v = two[1].px + (C.k - two[1].m) * (two[1].px - two[0].px) / (two[1].m - two[0].m); if (near(v)) geo.push('linia trendu H4'); }
    const ema = [C.e20 != null && near(C.e20) ? 'EMA20' : null, C.e50 != null && near(C.e50) ? 'EMA50' : null].filter(Boolean);
    const atrOk = S.sig <= NETPA.sigMaxAtr * S.a1; if (!atrOk) veto.push(`świeca sygnalna ${r1(S.sig / S.a1)}×ATR (> ${r1(NETPA.sigMaxAtr)}×ATR)`);
    const gPts = geo.length ? 15 : 0, hPts = (ema.length ? 10 : 0) + (atrOk ? 5 : 0), kf = Math.max(gPts, hPts);
    t.konf = gPts >= hPts && geo.length ? geo.join(', ') : ema.length ? `${ema.join(' i ')} H4 przy strefie + ATR w normie` : atrOk ? 'brak geometrii; ATR w normie' : 'brak';
    // 5) R:R do najbliższej przeszkody H4
    const entry = S.trigger != null ? S.trigger : S.close, slD = d * (entry - S.sl);
    let rr = 0, tp1 = null, tp2 = null;
    // przeszkody: strefy S/R H4 (≥ 2 dotknięcia) i ostatnie szczyty/dołki struktury H4 (bez drobnych punktów zwrotnych)
    const obs = [...C.key.map(z => d > 0 ? z.lo : z.hi), ...C.hs.slice(-2).map(x => x.px), ...C.ls.slice(-2).map(x => x.px)];
    const next = (from, gap) => { const ok = obs.filter(x => d * (x - from) > gap).sort((x, y) => d * (x - y)); return ok.length ? ok[0] : null; };
    if (slD > 0) {
      const L1 = next(entry, 0.2 * slD);
      tp1 = L1 != null ? L1 : entry + d * K.openRr * slD; rr = d * (tp1 - entry) / slD;
      if (rr > K.maxRr) { rr = K.maxRr; tp1 = entry + d * K.maxRr * slD; }
      const L2 = next(tp1, 0.2 * slD);
      tp2 = L2 != null && d * (L2 - entry) <= K.maxRr * slD ? L2 : entry + d * Math.min(K.maxRr, Math.max(rr + 1, K.openRr)) * slD;
    }
    const rp = rr >= 2.5 ? 10 : rr >= 1.5 ? 5 : 0;
    if (!(rr >= 1.5)) veto.push(slD > 0 ? `R:R 1:${r1(rr)} do najbliższej przeszkody (< 1:1,5)` : 'brak miejsca na SL');
    t.rr = slD > 0 ? `1:${r1(rr)} do ${next(entry, 0.2 * slD) != null ? `${d > 0 ? 'oporu' : 'wsparcia'} H4 ${px(next(entry, 0.2 * slD))}` : 'celu 3×SL (brak przeszkody H4)'}` : '—';
    const pts = { struct: st, level: lv, trig: tr, konf: kf, rr: rp }, total = st + lv + tr + kf + rp, locPts = st + lv;
    return { pts, total, loc: locPts, veto, txt: t, entry, sl: S.sl, tp1, tp2, rr, slD, geo, ema, atrOk, zone: Z ? { lo: Z.lo, hi: Z.hi } : null,
      grade: veto.length || locPts < NETPA.minLoc ? null : total >= 85 ? 'A+' : total >= 70 ? 'B' : null };
  }

  // stan Price Action dla sieci decyzyjnej na ostatniej zamkniętej świecy bazowej: najlepsza aktualna formacja z oceną,
  // struktura H1 (do trailingu po strukturze) i silne formacje przeciwne na ostatniej świecy H1 (do wcześniejszego wyjścia)
  function paState(bars, tf = 'M15', ctx = {}) {
    const lb = CFG.pa.lookback, b = bars.length > lb ? bars.slice(-lb) : bars, M = paModel(b, tf, ctx); if (!M) return null;
    const { K, H, A1, per } = M, n = b.length, last = n - 1, dur = FX.TF_MIN[tf] * 60e3, tNow = b[last].t + dur;
    const k = M.lastH4(tNow), C = k >= 0 ? M.ctxH4(k) : null; if (!C) return null;
    const Hc = H.filter(h => h.n === per && h.i1 <= last), a1 = A1[H.indexOf(Hc[Hc.length - 1])] || 0;
    const sw = swings(Hc, K.swingK), hs = sw.filter(s => s.type === 'H'), ls = sw.filter(s => s.type === 'L');
    const loc = { trend: structTrend(hs, ls), zones: clusterZones(sw.filter(s => s.m >= Hc.length - 100), K.zoneAtr * a1, K.minTouches), a: a1,
      low: ls.length ? ls[ls.length - 1].px - NETPA.bufAtr * a1 : null, high: hs.length ? hs[hs.length - 1].px + NETPA.bufAtr * a1 : null };
    const cands = [];
    for (let q = Hc.length - 1; q >= 0 && q >= Hc.length - K.validBars; q--) {
      const j = H.indexOf(Hc[q]), all = M.raw(j, NETPA.bufAtr); if (!all) continue;
      for (const S of all) {
        // od zamknięcia formacji: dotknięcie SL albo zamknięcie za daleko za aktywacją unieważnia; objęcie tylko na świeżo zamkniętej świecy
        let ok = true;
        if (S.trigger == null) ok = S.i1 === last;
        else for (let i = S.i1 + 1; i <= last && ok; i++) { const x = b[i]; if (S.d > 0 ? x.l <= S.sl : x.h >= S.sl) ok = false; else if (S.d * (x.c - S.trigger) > K.chaseSl * S.d * (S.trigger - S.sl)) ok = false; }
        if (!ok) continue;
        const sc = paScore(S, M, loc);
        cands.push({ ...S, C: undefined, score: sc, key: `${Hc[q].t}:${S.type}:${S.d}`, fresh: S.i1 === last, patternT: Hc[q].t, name: PA_NAMES[S.type] });
      }
    }
    cands.sort((x, y) => (x.score.veto.length ? 1 : 0) - (y.score.veto.length ? 1 : 0) || y.score.total - x.score.total || y.patternT - x.patternT);
    // silna formacja przeciwna (objęcie albo Fakey) na właśnie zamkniętej świecy H1 → wyjście z pozycji w przeciwną stronę
    const jl = H.indexOf(Hc[Hc.length - 1]), lastAll = Hc.length && Hc[Hc.length - 1].i1 === last ? (M.raw(jl, NETPA.bufAtr) || []) : [];
    const strong = lastAll.filter(S => (S.type === 'engulf' || S.type === 'fakey') && S.sig >= K.minRangeAtr * S.a1);
    const opp = { exitBuy: strong.find(S => S.d < 0) ? PA_NAMES[strong.find(S => S.d < 0).type] : null, exitSell: strong.find(S => S.d > 0) ? PA_NAMES[strong.find(S => S.d > 0).type] : null, t: Hc.length ? Hc[Hc.length - 1].t : null };
    return { t: b[last].t, trend: C.trend, h1trend: loc.trend, key: C.key, a4: C.a, a1, best: cands[0] || null, cands, struct: { low: loc.low, high: loc.high }, opp, px: M.px, r1: M.r1 };
  }

  function prepare(id, bars, tf, ctx) {
    const s = get(id), t = tf || s.tf;
    if (s.id === 'pa') return prepPA(bars, t, ctx);
    if (s.id === 'scalp') return prepScalp(bars, t);
    if (s.id === 'scalp2') return prepScalp2(bars, t);
    if (s.id === 'london') return prepLondon(bars, t);
    return prepGrid(bars);
  }
  // sygnał ostatniej zamkniętej świecy (na żywo)
  function evaluateLast(id, bars, tf, ctx) { const n = get(id).lookback || 400, b = bars.length > n ? bars.slice(-n) : bars; if (b.length < 61) return null; return prepare(id, b, tf, ctx)(b.length - 1); }
  // czy koszty (spread + prowizja, w pipsach) mieszczą się w dozwolonym udziale SL
  function costOk(id, slPips, costPips) { const s = get(id); return s.maxCostShare == null || !(slPips > 0) || costPips <= s.maxCostShare * slPips; }
  // filtr trendu H4: strategie scalpingowe go nie używają (decyzja użytkownika 15.12.2026) — każdy kierunek przechodzi
  const usesH4 = id => get(id).h4 !== false;
  const h4Pass = (id, side, tr) => usesH4(id) ? FX.passH4(side, tr) : true;
  const costShare = (slPips, costPips) => slPips > 0 ? costPips / slPips : null;

  const STRAT = { LIST, BY, CFG, DEFAULT, get, forTf, prepare, evaluateLast, costOk, costShare, tradingDay, scalpState, londonRange, usesH4, h4Pass, aggregate, swings, paState, NETPA };
  if (isNode) module.exports = STRAT; else root.STRAT = STRAT;
})(typeof window !== 'undefined' ? window : globalThis);
