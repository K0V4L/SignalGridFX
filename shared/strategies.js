/* ===== STRATEGIE: wybór reguły sygnału =====
   Każda strategia to czysta funkcja na zamkniętych świecach (BID). Ten sam kod liczy sygnały na żywo, w dzienniku i w backteście.

   prepare(id, bars) → at(i): sygnał na zamknięciu świecy i albo null:
     { side:'BUY'|'SELL', score:−1…+1, atr, slDist, tpDist (w cenie, od ceny wejścia), exp (ms: wyjście po czasie albo null), reasons:[{name,value}] }

   1) grid    — Swing H4 (obecna, domyślna; dawniej „Signal Grid”): 6 wskaźników → ocena, próg ±0,38 na M15, SL 1,5×ATR, TP 3×SL.
   2) sx      — Scalping M1 (specyfikacja użytkownika 16.12.2026; zastępuje Scalping M5 i M5 v2). Szczegóły przy prepSx niżej.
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
  // ===== Scalping M1 (id sx): parametry ze specyfikacji użytkownika (16.12.2026); oznaczone „zał.” = moje założenia =====
  const SX = {
    syms: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'AUD/USD', 'USD/CAD', 'NZD/USD'], // tylko główne pary (bez krzyżowych i złota)
    maxSpread: 0.2, minAtrPips: 1.2, newsMin: 5,     // bramki M1: spread ≤ 0,2 pips, ATR(14) ≥ 1,2 pips, dane makro ±5 min (bez limitu godzin — decyzje użytkownika 16.12.2026)
    ema: [21, 200], stoch: [5, 3, 3], stLo: 20, stHi: 80, stMid: [30, 60], bb: [20, 2], atrN: 14,
    W: { ctx: 25, str: 35, mom: 20, vol: 20 }, entry: 70, aplus: 85, riskB: 0.5,                     // macierz wejścia M1 (użytkownik 16.12.2026: struktura 35, kontekst 25, wolumen/zmienność 20, momentum 20; części wag jak w pierwszej macierzy, zaokrąglone) i progi: 70–84 połowa ryzyka (0,5%), ≥ 85 A+ pełne (1%)
    slopeN: 3, flatAtr: 0.15,          // zał.: nachylenie EMA = zmiana z 3 świec; „płaskie”, gdy |zmiana EMA21| < 0,15 × ATR
    touchAtr: 0.25, pinWick: 0.6,      // zał.: odbicie = dołek świecy ≤ 0,25 × ATR od wsparcia/EMA21; pin bar: knot ≥ 60% świecy
    swingK: 2, swingLook: 30, roundPips: 50, minRoomAtr: 1.5, // lokalne szczyty/dołki z ostatnich 30 świec M1 (fraktale 2+2), poziomy okrągłe co 50 pips; opór < 1,5 × ATR = brak miejsca
    sqLook: 100, sqPct: 0.2, sqRecent: 3, volN: 20, volUp: 1.3, volLow: 0.7, // zał.: squeeze = szerokość wstęg w dolnych 20% ze 100 świec; wolumen „rośnie” ≥ 1,3 × średnia z 20
    slBufAtr: 0.1, minSlAtr: 1.2, minSlPips: 2.5, maxSlPips: 5, minRr: 1.5, maxRr: 3, openTpAtr: 2, // SL M1: pod świecą sygnalną (+0,1 ATR zał.), min. 1,2 × ATR i 2,5 pips, ponad 5 pips = brak wejścia; TP lokalny szczyt min. 1,5R (maks. 3R zał.), bez szczytu 2 × ATR
    X: { hard: 100, wick: 45, stoch: 30, decay: 25 }, exitFull: 75, exitHalf: 50, stExit: 85, wickPct: 0.6, wickLook: 5, decayBars: 4, // macierz wyjścia; brak ruchu: 4 świece M1 (użytkownik: 3–5 min)
    holdMin: 60, minVwapMin: 60, maxCostShare: null, lookback: 1500 // zał.: awaryjne wyjście po 60 min; VWAP od 1 h dnia handlowego; bramka kosztów = tylko spread i ATR (spec. użytkownika; prowizja ~0,7 pips to 14–28% SL); 1500 × M1 = 25 h (cały dzień dla VWAP)
  };
  const SX_DESC = 'Interwał M1. Tylko główne pary, o każdej porze (bez limitu godzin), spread ≤ 0,2 pips, ATR(14) ≥ 1,2 pips, bez wejść ±5 min od ważnych danych. Macierz wejścia na zamkniętej świecy M1: struktura Price Action: odbicie od wsparcia/EMA21 z objęciem lub pin barem (35), kontekst VWAP + EMA21/200 (25), wolumen tickowy + Bollinger squeeze (20), Stochastic(5,3,3) z wyprzedania (20). Wejście od 70 pkt (połowa ryzyka), A+ od 85 (pełne). SL pod świecą sygnalną (min. 1,2 × ATR i 2,5 pips, maks. 5 pips), TP na lokalnym szczycie (min. 1,5R). Wyjście z macierzy: zamknięcie za EMA21/VWAP, knot odrzucenia, Stochastic > 85 w dół, brak ruchu 4 świece; ≥ 75 całość, 50–74 połowa + stop na wejście.';

  const CFG = {
    sx: SX,
    pa: { patternMin: 60, swingK: 2, h4Look: 120, zoneAtr: 0.35, nearAtr: 0.3, minTouches: 2, pinWick: 2 / 3, minRangeAtr: 0.5, bufAtr: 0.1,
      validBars: 4, chaseSl: 0.5, minRr: 2, maxRr: 5, openRr: 3, ibMult: 2, ibAggrAtr: 2.5, engMaxSlAtr: 2.5, rank: ['fakey', 'pin', 'engulf', 'inside'], maxCostShare: 0.15, lookback: 400 },
    london: { rangeFrom: 0, rangeTo: 7 * 60, tradeTo: 10 * 60, exitAt: 16 * 60, minRangeBars: 20, minRangeAtr: 2, maxRangeAtr: 12, minSlAtr: 1, rr: 2, maxCostShare: 0.15 }
  };

  const LIST = [
    { id: 'grid', name: 'Swing H4 (ocena wskaźników)', short: 'Swing H4', tf: 'M15', extras: true, btTfs: ['M15', 'H1', 'H4'], rr: FX.CFG.rr, maxCostShare: null,
      desc: `6 wskaźników → ocena −1…+1, sygnał po przekroczeniu ±${String(FX.CFG.threshold).replace('.', ',')} na zamkniętej świecy M15. SL ${String(FX.CFG.slAtr).replace('.', ',')}×ATR, TP ${FX.CFG.rr}×SL.` },
    { id: 'sx', name: 'Scalping M1 (VWAP, EMA, Stochastic, BB, Price Action)', short: 'Scalping M1', tf: 'M1', h4: false, noTrail: true, btTfs: ['M1'], btDays: 90, rr: SX.minRr, maxCostShare: SX.maxCostShare, maxSpread: SX.maxSpread, syms: SX.syms, lookback: SX.lookback,
      desc: SX_DESC },
    { id: 'london', name: 'Wybicie sesji londyńskiej (rano)', short: 'London breakout', tf: 'M15', btTfs: ['M15'], rr: CFG.london.rr, maxCostShare: CFG.london.maxCostShare,
      desc: 'Zakres z nocy 00:00–07:00 czasu Londynu. Pierwsze zamknięcie świecy M15 nad zakresem (KUP) albo pod nim (SPRZEDAJ) między 07:00 a 10:00, najwyżej raz dziennie na parę. SL w środku zakresu, TP 2×SL, wyjście o 16:00 czasu Londynu. Pomija sygnał, gdy spread + prowizja > 15% SL.' },
    { id: 'pa', name: 'Price Action (Pin Bar, Inside Bar, objęcie, Fakey)', short: 'Price Action', tf: 'M15', extras: true, h4: false, btTfs: ['M15'], rr: CFG.pa.openRr, maxCostShare: CFG.pa.maxCostShare, lookback: CFG.pa.lookback,
      desc: 'Bez wskaźników. Struktura rynku i strefy wsparcia/oporu z H4, formacje na zamkniętej świecy H1: Pin Bar i objęcie na strefie, Fakey, Inside Bar tylko z trendem H4. Wejście po zamknięciu świecy M15 za poziomem aktywacji formacji (zamiast zlecenia Stop), objęcie od razu po zamknięciu. SL za ekstremum formacji, TP na najbliższym poziomie H4 (min. R:R 1:2), Inside Bar 2× matka. Nigdy pod prąd struktury H4. Pomija sygnał, gdy spread + prowizja > 15% SL.' }
  ];
  const BY = {}; for (const s of LIST) BY[s.id] = s;
  const DEFAULT = 'grid';
  // stare identyfikatory (usunięte Scalping M5 i M5 v2, 16.12.2026) → nowy scalping; zapisane ustawienia i harmonogram przechodzą same
  const ALIAS = { scalp: 'sx', scalp2: 'sx' };
  const get = id => BY[id] || BY[ALIAS[id]] || BY[DEFAULT];
  const forTf = tf => LIST.filter(s => s.tf === tf);
  // Czy strategia liczy sygnały dla instrumentu. Instrumenty dodatkowe (FX.EXTRA: inne pary, ropa, gaz, srebro, indeksy)
  // tylko w strategiach z extras: true — Swing H4 i Price Action (prośba użytkownika 16.12.2026). 8 par podstawowych bez zmian we wszystkich.
  const allows = (id, sym) => !FX.isExtra(sym) || !!get(id).extras;
  const EXTRA_IDS = LIST.filter(s => s.extras).map(s => s.id);

  // ===== 1) Swing H4 (id grid) =====
  function prepGrid(bars) {
    const S = FX.series(bars);
    return i => {
      const s = S[i]; if (!s || Math.abs(s.score) <= FX.CFG.threshold) return null;
      const sl = FX.CFG.slAtr * s.atr;
      return { side: s.score > 0 ? 'BUY' : 'SELL', score: s.score, atr: s.atr, slDist: sl, tpDist: sl * FX.CFG.rr, exp: null, reasons: FX.topReasons(s.ind) };
    };
  }

  // ===== wspólne narzędzia M5: dzień handlowy, VWAP, Stochastic, CPR =====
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
  // ===== 2) Scalping M1 (sx; do 16.12.2026 na M5) — specyfikacja użytkownika 16.12.2026 =====
  // Bramki 0/1 (G): główna para, ATR(14) ≥ 1,2 pips; na żywo także spread ≤ 0,2 pips i dane makro ±5 min (sieć/handel). Bez limitu godzin (decyzja użytkownika).
  // Ocena = G × (kontekst 25 + struktura 35 + momentum 20 + zmienność 20) — wagi M1 (pierwotnie 30/30/25/15 dla M5).
  // Wybór: wszystko liczone na samym M1 (kontekst = VWAP + EMA200 na M1 ≈ EMA40 na M5), bez wersji wieloprzedziałowej. Kierunek wyznacza strona VWAP (cena po przeciwnej stronie = blokada).
  //   Kontekst (M1): nad VWAP, EMA21 > EMA200, obie rosną, cena nad EMA200 → 25; nad VWAP, średnie płaskie → 13; inaczej 0.
  //   Struktura: odbicie od lokalnego wsparcia / EMA21 / poziomu okrągłego z objęciem albo pin barem → 35; zwykła świeca kierunkowa → 18;
  //     najbliższy opór (lokalny szczyt) bliżej niż 1,5 × ATR → 0 i weto (brak miejsca na ruch).
  //   Momentum: Stochastic(5,3,3) był < 20 w ostatnich 3 świecach i %K przecina %D w górę → 20; %K 30–60 i rośnie → 8; > 80 → 0 (spóźnione).
  //   Zmienność: wolumen tickowy ≥ 1,3 × średnia + wybicie ze zwężenia wstęg Bollingera → 20; tylko jedno z nich → 13 (zał.); przeciętny wolumen → 7.
  // Wyjście (sxExit): zamknięcie za EMA21 albo VWAP 100, knot > 60% na lokalnym ekstremum 45, Stochastic > 85 i przecięcie w dół 30,
  //   brak nowego ekstremum w kierunku pozycji przez 4 świece M1 25. ≥ 75 → zamknij całość; 50–74 → zamknij 50% i stop na wejście (raz).
  function sxModel(bars, tf = 'M1', ctx = {}) {
    const K = SX, n = bars.length; if (n < 60) return null;
    const P = ctx.sym ? FX.pair(ctx.sym) : null, pip = P ? P.pip : (bars[n - 1].c < 20 ? 1e-4 : 1e-2);
    const c = bars.map(b => b.c), A = FX.atr(bars, K.atrN), e21 = FX.ema(c, K.ema[0]), e50 = FX.ema(c, K.ema[1]); // e50 = wolna EMA kontekstu (na M1: EMA200)
    const day = bars.map(b => tradingDay(b.t)), V = vwapDaily(bars, day), ST = stochastic(bars, ...K.stoch), hasVol = bars.some(b => b.v > 0);
    const mid = FX.sma(c, K.bb[0]), sd = c.map((_, i) => { if (i < K.bb[0] - 1) return NaN; let m = mid[i], s2 = 0; for (let j = i - K.bb[0] + 1; j <= i; j++) s2 += (c[j] - m) ** 2; return Math.sqrt(s2 / K.bb[0]); });
    const up = mid.map((m, i) => m + K.bb[1] * sd[i]), dn = mid.map((m, i) => m - K.bb[1] * sd[i]), wd = mid.map((m, i) => m > 0 ? (up[i] - dn[i]) / m : NaN);
    const vAvg = FX.sma(bars.map(b => b.v || 0), K.volN), dur = FX.TF_MIN[tf] * 60e3, minVw = Math.max(1, Math.round(K.minVwapMin / FX.TF_MIN[tf])), cpr = cprLevels(bars, day, 150);
    const dg = (P && P.digits) || (bars[n - 1].c < 20 ? 5 : 3), px = x => x.toFixed(dg).replace('.', ','), r1 = x => x.toFixed(1).replace('.', ',');
    // lokalne szczyty/dołki (fraktale k=2) potwierdzone przed świecą i
    const SW = []; for (let m = K.swingK; m < n - K.swingK; m++) { let hi = true, lo = true;
      for (let j = 1; j <= K.swingK; j++) { if (!(bars[m].h > bars[m - j].h && bars[m].h >= bars[m + j].h)) hi = false; if (!(bars[m].l < bars[m - j].l && bars[m].l <= bars[m + j].l)) lo = false; }
      if (hi) SW.push({ m, px: bars[m].h, type: 'H' }); if (lo) SW.push({ m, px: bars[m].l, type: 'L' }); }
    const swingsAt = i => SW.filter(s => s.m + K.swingK < i && s.m >= i - K.swingLook);
    const gates = i => {
      const g = [];
      if (ctx.sym && !K.syms.includes(ctx.sym)) g.push('nie jest główną parą');
      if (!(A[i] >= K.minAtrPips * pip)) g.push(`ATR(14) ${r1(A[i] / pip)} pips < ${r1(K.minAtrPips)}`);
      return g;
    };
    // ocena wejścia w kierunku d (1 = KUP, −1 = SPRZEDAJ) na zamkniętej świecy i
    function score(i, d) {
      const b = bars[i], p = bars[i - 1], a = A[i], vw = V.n[i] >= minVw ? V.vw[i] : null; if (!(a > 0)) return null;
      const pts = { ctx: 0, str: 0, mom: 0, vol: 0 }, txt = {}, veto = [], W = K.W, w = (k, f) => Math.round(W[k] * f);
      // 1) kontekst
      const s21 = e21[i] - e21[i - K.slopeN], s50 = e50[i] - e50[i - K.slopeN], vwOk = vw != null && d * (b.c - vw) > 0, flat = Math.abs(s21) < K.flatAtr * a;
      if (vw == null) { veto.push('VWAP: za wcześnie w dniu handlowym'); txt.ctx = 'za mało świec od początku dnia (VWAP)'; }
      else if (!vwOk) { veto.push(`cena ${d > 0 ? 'pod' : 'nad'} VWAP: blokada kierunku`); txt.ctx = `cena ${d > 0 ? 'pod' : 'nad'} VWAP`; }
      else if (d * (e21[i] - e50[i]) > 0 && d * s21 > 0 && d * s50 > 0 && !flat && d * (b.c - e50[i]) > 0) { pts.ctx = w('ctx', 1); txt.ctx = `${d > 0 ? 'nad' : 'pod'} VWAP, EMA21 ${d > 0 ? '>' : '<'} EMA${K.ema[1]}, obie ${d > 0 ? 'rosną' : 'spadają'}`; }
      else if (flat) { pts.ctx = w('ctx', 0.5); txt.ctx = `${d > 0 ? 'nad' : 'pod'} VWAP, średnie płaskie (konsolidacja)`; }
      else txt.ctx = `${d > 0 ? 'nad' : 'pod'} VWAP, ale EMA21/${K.ema[1]} nie wspierają kierunku`;
      // 2) struktura: wsparcie (d>0) / opór (d<0) = EMA21, lokalne dołki/szczyty, poziomy okrągłe
      const sw = swingsAt(i), ext = d > 0 ? b.l : b.h, step = K.roundPips * pip, rnd = Math.round(ext / step) * step;
      const lv = [{ px: e21[i], n: 'EMA21' }, ...sw.filter(s => s.type === (d > 0 ? 'L' : 'H')).map(s => ({ px: s.px, n: d > 0 ? 'lokalne wsparcie' : 'lokalny opór' })), { px: rnd, n: `poziom okrągły ${px(rnd)}` }];
      const tol = K.touchAtr * a, hit = lv.find(L => (Math.abs(ext - L.px) <= tol || d * (L.px - ext) > 0 && d * (L.px - ext) <= 2 * tol) && d * (b.c - L.px) > 0);
      const rng = b.h - b.l, wick = d > 0 ? Math.min(b.o, b.c) - b.l : b.h - Math.max(b.o, b.c), dirBar = d * (b.c - b.o) > 0;
      const pin = rng > 0 && wick >= K.pinWick * rng, eng = dirBar && d * (p.c - p.o) < 0 && d * (b.c - p.o) >= 0 && d * (p.c - b.o) >= 0;
      if (hit && (pin || eng)) { pts.str = w('str', 1); txt.str = `odbicie od: ${hit.n} (${px(hit.px)}), ${eng ? 'objęcie' : 'pin bar'}`; }
      else if (dirBar) { pts.str = w('str', 0.5); txt.str = `świeca ${d > 0 ? 'wzrostowa' : 'spadkowa'} bez wyraźnego odrzucenia${hit ? ` (przy: ${hit.n})` : ''}`; }
      else txt.str = 'brak świecy w kierunku';
      const opp = sw.filter(s => s.type === (d > 0 ? 'H' : 'L') && d * (s.px - b.c) > 0).sort((x, y) => d * (x.px - y.px))[0] || null;
      if (opp && d * (opp.px - b.c) < K.minRoomAtr * a) { pts.str = 0; veto.push(`${d > 0 ? 'opór' : 'wsparcie'} ${px(opp.px)} bliżej niż 1,5 × ATR`); txt.str = `${d > 0 ? 'opór' : 'wsparcie'} za blisko (${r1(d * (opp.px - b.c) / a)} × ATR)`; }
      // 3) momentum: Stochastic(5,3,3) (dla SPRZEDAJ odbicie lustrzane)
      const k = j => d > 0 ? ST.k[j] : 100 - ST.k[j], kd = j => d > 0 ? ST.k[j] - ST.d[j] : ST.d[j] - ST.k[j];
      const low3 = Math.min(k(i), k(i - 1), k(i - 2), k(i - 3)), cross = kd(i) > 0 && kd(i - 1) <= 0, K0 = Math.round(ST.k[i]);
      if (k(i) > K.stHi) txt.mom = `%K ${K0}: już ${d > 0 ? 'wykupiony' : 'wyprzedany'} (spóźnione wejście)`;
      else if (cross && low3 < K.stLo) { pts.mom = w('mom', 1); txt.mom = `wyjście ze strefy ${d > 0 ? 'wyprzedania' : 'wykupienia'} i przecięcie %K/%D (${K0})`; }
      else if (k(i) >= K.stMid[0] && k(i) <= K.stMid[1] && k(i) > k(i - 1)) { pts.mom = w('mom', 0.4); txt.mom = `%K ${K0} w strefie neutralnej, ${d > 0 ? 'rośnie' : 'spada'}`; }
      else txt.mom = `%K ${K0}: brak sygnału`;
      // 4) zmienność i wolumen
      const vr = hasVol && vAvg[i - 1] > 0 ? (b.v || 0) / vAvg[i - 1] : null, wl = wd.slice(Math.max(0, i - K.sqLook), i).filter(x => x > 0).sort((x, y) => x - y);
      const q = wl.length >= 30 ? wl[Math.floor(K.sqPct * (wl.length - 1))] : null, sq = q != null && Math.min(...wd.slice(i - K.sqRecent, i)) <= q;
      const brk = sq && d * (b.c - (d > 0 ? up[i] : dn[i])) > 0, vUp = vr != null && vr >= K.volUp;
      if (vUp && brk) { pts.vol = w('vol', 1); txt.vol = `wolumen ${r1(vr)} × średnia + wybicie ze zwężenia wstęg`; }
      else if (vUp || brk) { pts.vol = w('vol', 2 / 3); txt.vol = vUp ? `wolumen ${r1(vr)} × średnia, bez wybicia ze zwężenia` : 'wybicie ze zwężenia wstęg, bez wzrostu wolumenu'; }
      else if (vr == null || vr >= K.volLow) { pts.vol = w('vol', 1 / 3); txt.vol = vr == null ? 'brak wolumenu tickowego: przeciętny' : `przeciętny wolumen (${r1(vr)} × średnia)`; }
      else txt.vol = `niski wolumen (${r1(vr)} × średnia)`;
      // SL / TP
      const slDist = Math.max(d * (b.c - (ext - d * K.slBufAtr * a)), K.minSlAtr * a, K.minSlPips * pip);
      if (slDist > K.maxSlPips * pip + 1e-12) veto.push(`SL ${r1(slDist / pip)} pips > ${r1(K.maxSlPips)} pips`);
      let tpDist, tpTxt;
      if (opp) { const dist = d * (opp.px - b.c); tpDist = Math.min(dist, K.maxRr * slDist); tpTxt = `${d > 0 ? 'lokalny szczyt' : 'lokalny dołek'} ${px(opp.px)}`;
        if (dist < K.minRr * slDist && !veto.some(v => v.includes('1,5 × ATR'))) veto.push(`R:R do ${d > 0 ? 'szczytu' : 'dołka'} 1:${r1(dist / slDist)} (< 1:1,5)`); }
      else { tpDist = Math.max(K.openTpAtr * a, K.minRr * slDist); tpTxt = 'brak lokalnego szczytu: 2 × ATR'; }
      const G = gates(i), raw = pts.ctx + pts.str + pts.mom + pts.vol, total = G.length || !vwOk ? 0 : raw;
      return { d, side: d > 0 ? 'BUY' : 'SELL', pts, raw, total, gates: G, veto, txt, atr: a, slDist, tpDist, rr: tpDist / slDist, tpTxt, vwap: vw, e21: e21[i], e50: e50[i], stK: ST.k[i], stD: ST.d[i],
        grade: !G.length && !veto.length && total >= K.aplus ? 'A+' : !G.length && !veto.length && total >= K.entry ? 'B' : null };
    }
    // kierunek = strona VWAP; bez VWAP lepsza z dwóch ocen
    function best(i) { const vw = V.n[i] >= minVw ? V.vw[i] : null, b = bars[i];
      if (vw != null && b.c !== vw) return score(i, b.c > vw ? 1 : -1);
      const x = score(i, 1), y = score(i, -1); return !x ? y : !y ? x : (y.raw > x.raw ? y : x); }
    // dane wyjścia na zamkniętej świecy i (niezależne od pozycji; upływ czasu liczy pozycja)
    function exitBar(i) {
      const b = bars[i], rng = b.h - b.l, vw = V.n[i] >= minVw ? V.vw[i] : null, prevH = Math.max(...bars.slice(Math.max(0, i - K.wickLook), i).map(x => x.h)), prevL = Math.min(...bars.slice(Math.max(0, i - K.wickLook), i).map(x => x.l));
      const kMax = Math.max(ST.k[i], ST.k[i - 1], ST.k[i - 2]), kMin = Math.min(ST.k[i], ST.k[i - 1], ST.k[i - 2]);
      return { t: b.t, dur, o: b.o, h: b.h, l: b.l, c: b.c, e21: e21[i], vwap: vw, atr: A[i],
        wickBuy: rng > 0 && b.h - Math.max(b.o, b.c) > K.wickPct * rng && b.h >= prevH, wickSell: rng > 0 && Math.min(b.o, b.c) - b.l > K.wickPct * rng && b.l <= prevL,
        stBuy: kMax >= K.stExit && ST.k[i] < ST.d[i] && ST.k[i - 1] >= ST.d[i - 1], stSell: kMin <= 100 - K.stExit && ST.k[i] > ST.d[i] && ST.k[i - 1] <= ST.d[i - 1] };
    }
    return { K, bars, n, pip, dur, A, e21, e50, V, ST, cpr, day, score, best, exitBar, gates, px, r1 };
  }
  // presja na zamknięcie pozycji: e = exitBar, side, pos = { bars: zamknięte świece od wejścia, stale: świece bez nowego ekstremum w kierunku pozycji }
  function sxExit(e, side, pos = {}) {
    const K = SX, d = side === 'BUY' ? 1 : -1, parts = {}, why = [];
    if (d * (e.c - e.e21) < 0 || (e.vwap != null && d * (e.c - e.vwap) < 0)) { parts.hard = K.X.hard; why.push(`zamknięcie świecy ${d > 0 ? 'pod' : 'nad'} ${d * (e.c - e.e21) < 0 ? 'EMA21' : 'VWAP'}`); }
    if (d > 0 ? e.wickBuy : e.wickSell) { parts.wick = K.X.wick; why.push(`knot odrzucenia > 60% na lokalnym ${d > 0 ? 'szczycie' : 'dołku'}`); }
    if (d > 0 ? e.stBuy : e.stSell) { parts.stoch = K.X.stoch; why.push(`Stochastic ${d > 0 ? '> 85 i przecięcie w dół' : '< 15 i przecięcie w górę'}`); }
    if ((pos.bars || 0) >= K.decayBars && (pos.stale || 0) >= K.decayBars) { parts.decay = K.X.decay; why.push(`brak ruchu w kierunku pozycji przez ${pos.stale} świec`); }
    const score = Math.min(100, Object.values(parts).reduce((s, x) => s + x, 0));
    return { score, parts, why, act: score >= K.exitFull ? 'close' : score >= K.exitHalf ? 'half' : null };
  }
  // śledzenie pozycji świeca po świecy: best = najlepsza cena w kierunku pozycji, stale = świece bez nowego ekstremum
  function sxTrack(T, side, bar) { const d = side === 'BUY' ? 1 : -1, fav = d > 0 ? bar.h : bar.l;
    T.bars = (T.bars || 0) + 1; if (T.best == null || d * (fav - T.best) > 0) { T.best = fav; T.stale = 0; } else T.stale = (T.stale || 0) + 1; return T; }
  // stan dla sieci decyzyjnej i Śladu decyzji: ocena wejścia i dane wyjścia na ostatniej zamkniętej świecy (M1)
  function sxState(bars, ctx = {}, tf = 'M1') {
    const b = bars.length > SX.lookback ? bars.slice(-SX.lookback) : bars, M = sxModel(b, tf, ctx); if (!M) return null;
    const i = b.length - 1, s = M.best(i); if (!s) return null;
    return { t: b[i].t, dur: M.dur, s, exit: M.exitBar(i), atr: M.A[i], cpr: M.cpr.get(M.day[i]) || null, px: M.px, r1: M.r1 };
  }
  function prepSx(bars, tf = 'M1', ctx = {}) {
    const M = sxModel(bars, tf, ctx); if (!M) return () => null;
    return i => {
      if (i < 60) return null; const s = M.best(i); if (!s || !s.grade) return null;
      return { side: s.side, score: s.d * s.total / 100, atr: s.atr, slDist: s.slDist, tpDist: s.tpDist, exp: bars[i].t + M.dur + SX.holdMin * 60e3, grade: s.grade, riskMult: s.grade === 'A+' ? 1 : SX.riskB, sx: true,
        reasons: [{ name: `Kontekst ${s.pts.ctx}: ${s.txt.ctx}`, value: s.d * s.pts.ctx / SX.W.ctx }, { name: `Struktura ${s.pts.str}: ${s.txt.str}`, value: s.d * s.pts.str / SX.W.str },
          { name: `Momentum ${s.pts.mom}: ${s.txt.mom}`, value: s.d * s.pts.mom / SX.W.mom }, { name: `Zmienność ${s.pts.vol}: ${s.txt.vol}`, value: s.d * s.pts.vol / SX.W.vol }] };
    };
  }
  // dane wyjścia dla backtestu: exitBar dla każdej świecy
  function sxExits(bars, tf = 'M1', ctx = {}) { const M = sxModel(bars, tf, ctx); return M ? i => (i >= 3 ? M.exitBar(i) : null) : () => null; }
  // CPR z poprzedniego dnia na świecach M5 (wejście „Poziomy” w profilu Swing H4)
  function cprNow(bars) { if (!bars || bars.length < 60) return null; const day = bars.map(b => tradingDay(b.t)); return cprLevels(bars, day, 150).get(day[day.length - 1]) || null; }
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
    if (s.id === 'sx') return prepSx(bars, t, ctx);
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

  const STRAT = { LIST, BY, CFG, DEFAULT, get, forTf, allows, EXTRA_IDS, prepare, evaluateLast, costOk, costShare, tradingDay, sxState, sxModel, sxExit, sxTrack, sxExits, cprNow, SX, londonRange, usesH4, h4Pass, aggregate, swings, paState, NETPA };
  if (isNode) module.exports = STRAT; else root.STRAT = STRAT;
})(typeof window !== 'undefined' ? window : globalThis);
