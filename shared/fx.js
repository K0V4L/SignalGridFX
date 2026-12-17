/* ===== FX: pary, pipsy, koszty, wskaźniki i reguła sygnału =====
   Ten sam plik działa w przeglądarce (dashboard), w procesie głównym aplikacji i w backteście (Node),
   dzięki czemu sygnały na żywo i w backteście liczone są tym samym kodem.

   Świeca: {t (ms, otwarcie), o, h, l, c} — ceny BID (tak jak świece z cTrader Open API).
   Ocena: 6 ważonych wskaźników w skali −1…+1 → ocena −1…+1. Sygnał, gdy |ocena| > 0,38 na zamkniętej świecy.
*/
(function (root) {
  const PAIRS = [
    // pip: wielkość pipsa; spread: typowy spread IC Markets Raw w pipsach (gdy nie ma pomiaru z cTradera)
    { sym: 'EUR/USD', name: 'EURUSD', base: 'EUR', quote: 'USD', pip: 0.0001, digits: 5, spread: 0.1, seed: 1.0842, vol: 0.00055, color: '#4cc9f0' },
    { sym: 'GBP/USD', name: 'GBPUSD', base: 'GBP', quote: 'USD', pip: 0.0001, digits: 5, spread: 0.3, seed: 1.2710, vol: 0.00065, color: '#8f7bff' },
    { sym: 'USD/JPY', name: 'USDJPY', base: 'USD', quote: 'JPY', pip: 0.01, digits: 3, spread: 0.2, seed: 151.20, vol: 0.075, color: '#ff9ecb' },
    { sym: 'USD/CHF', name: 'USDCHF', base: 'USD', quote: 'CHF', pip: 0.0001, digits: 5, spread: 0.3, seed: 0.8830, vol: 0.00045, color: '#37e2a6' },
    { sym: 'AUD/USD', name: 'AUDUSD', base: 'AUD', quote: 'USD', pip: 0.0001, digits: 5, spread: 0.2, seed: 0.6580, vol: 0.00040, color: '#ffcc4d' },
    { sym: 'USD/CAD', name: 'USDCAD', base: 'USD', quote: 'CAD', pip: 0.0001, digits: 5, spread: 0.3, seed: 1.3620, vol: 0.00045, color: '#ff8c42' },
    { sym: 'EUR/JPY', name: 'EURJPY', base: 'EUR', quote: 'JPY', pip: 0.01, digits: 3, spread: 0.4, seed: 163.90, vol: 0.090, color: '#b8f2e6' },
    { sym: 'XAU/USD', name: 'XAUUSD', base: 'XAU', quote: 'USD', pip: 0.1, digits: 2, spread: 1.2, seed: 2620.0, vol: 2.6, color: '#f7a93b' }
  ];
  // Instrumenty dodatkowe (prośba użytkownika 16.12.2026): inne pary walutowe, ropa, gaz, srebro i indeksy — tylko dla strategii
  // Swing H4, Scalping M1, Price Action i Daytrading (STRAT.allows). Domyślnie żaden nie jest włączony; użytkownik wybiera je w panelu Kwotowania (＋ instrumenty).
  // name/alt: nazwy symbolu w cTraderze (porównanie bez znaków innych niż litery i cyfry). pip/digits/spread/seed/vol to wartości do symulacji
  // i zapas — na żywo pip i liczba miejsc po przecinku przychodzą z cTradera (broker nadpisuje je dla instrumentów dodatkowych).
  // rate: prowizja jako ułamek wartości za stronę (0 = bez prowizji, jak CFD na indeksy i ropę w IC Markets Raw — założenie; cTrader ma pierwszeństwo).
  const X = (sym, name, kind, base, quote, pip, digits, spread, seed, vol, color, extra = {}) => ({ sym, name, kind, base, quote, pip, digits, spread, seed, vol, color, extra: true, ...extra });
  const EXTRA = [
    X('NZD/USD', 'NZDUSD', 'fx', 'NZD', 'USD', 0.0001, 5, 0.3, 0.5800, 0.00040, '#7bdff2'),
    X('EUR/GBP', 'EURGBP', 'fx', 'EUR', 'GBP', 0.0001, 5, 0.3, 0.8500, 0.00030, '#a0c4ff'),
    X('EUR/CHF', 'EURCHF', 'fx', 'EUR', 'CHF', 0.0001, 5, 0.4, 0.9400, 0.00030, '#bdb2ff'),
    X('EUR/AUD', 'EURAUD', 'fx', 'EUR', 'AUD', 0.0001, 5, 0.6, 1.6500, 0.00070, '#caffbf'),
    X('EUR/CAD', 'EURCAD', 'fx', 'EUR', 'CAD', 0.0001, 5, 0.6, 1.5000, 0.00060, '#fdffb6'),
    X('GBP/JPY', 'GBPJPY', 'fx', 'GBP', 'JPY', 0.01, 3, 0.8, 195.00, 0.110, '#ffadad'),
    X('GBP/CHF', 'GBPCHF', 'fx', 'GBP', 'CHF', 0.0001, 5, 0.7, 1.0700, 0.00055, '#ffd6a5'),
    X('GBP/AUD', 'GBPAUD', 'fx', 'GBP', 'AUD', 0.0001, 5, 0.9, 1.9500, 0.00085, '#e4c1f9'),
    X('AUD/JPY', 'AUDJPY', 'fx', 'AUD', 'JPY', 0.01, 3, 0.4, 97.00, 0.060, '#f1c0e8'),
    X('AUD/CAD', 'AUDCAD', 'fx', 'AUD', 'CAD', 0.0001, 5, 0.6, 0.9100, 0.00040, '#cfbaf0'),
    X('CAD/JPY', 'CADJPY', 'fx', 'CAD', 'JPY', 0.01, 3, 0.6, 108.00, 0.065, '#98f5e1'),
    X('CHF/JPY', 'CHFJPY', 'fx', 'CHF', 'JPY', 0.01, 3, 0.8, 180.00, 0.090, '#8eecf5'),
    X('NZD/JPY', 'NZDJPY', 'fx', 'NZD', 'JPY', 0.01, 3, 0.8, 88.00, 0.060, '#90dbf4'),
    X('XAG/USD', 'XAGUSD', 'metal', 'XAG', 'USD', 0.01, 3, 2.5, 30.00, 0.060, '#c0c7d4', { label: 'Srebro' }),
    X('XTI/USD', 'XTIUSD', 'energy', 'XTI', 'USD', 0.01, 2, 3, 70.00, 0.120, '#c98b5a', { label: 'Ropa WTI', alt: ['WTI', 'USOIL', 'XTI', 'WTIUSD', 'SPOTCRUDE'], rate: 0 }),
    X('XBR/USD', 'XBRUSD', 'energy', 'XBR', 'USD', 0.01, 2, 3, 74.00, 0.120, '#a86f43', { label: 'Ropa Brent', alt: ['BRENT', 'UKOIL', 'XBR', 'BRENTUSD', 'SPOTBRENT'], rate: 0 }),
    X('XNG/USD', 'XNGUSD', 'energy', 'XNG', 'USD', 0.001, 3, 4, 3.500, 0.012, '#7ec4cf', { label: 'Gaz ziemny', alt: ['NATGAS', 'NGAS', 'XNG', 'NGUSD'], rate: 0 }),
    X('US500', 'US500', 'index', 'US500', 'USD', 1, 2, 0.5, 6000, 3, '#9bf6ff', { label: 'S&P 500', alt: ['SPX500', 'USA500', 'US500CASH', 'SP500'], rate: 0 }),
    X('US30', 'US30', 'index', 'US30', 'USD', 1, 2, 1.5, 44000, 25, '#b9fbc0', { label: 'Dow Jones 30', alt: ['DJ30', 'WS30', 'US30CASH', 'DOW30'], rate: 0 }),
    X('USTEC', 'USTEC', 'index', 'USTEC', 'USD', 1, 2, 1.2, 21000, 15, '#ffc6ff', { label: 'Nasdaq 100', alt: ['NAS100', 'US100', 'NDX100', 'USTECH', 'US100CASH'], rate: 0 }),
    X('DE40', 'DE40', 'index', 'DE40', 'EUR', 1, 2, 1.0, 20000, 15, '#fbf8cc', { label: 'DAX 40', alt: ['GER40', 'DE30', 'GER30', 'DAX40', 'GER40CASH'], rate: 0 }),
    X('UK100', 'UK100', 'index', 'UK100', 'GBP', 1, 2, 1.0, 8300, 6, '#fde4cf', { label: 'FTSE 100', alt: ['FTSE100', 'UK100CASH'], rate: 0 }),
    X('JP225', 'JP225', 'index', 'JP225', 'JPY', 1, 2, 7, 39000, 60, '#ffcfd2', { label: 'Nikkei 225', alt: ['JPN225', 'NIKKEI225', 'JP225CASH'], rate: 0 })
  ];
  const GROUPS = [{ id: 'fx', name: 'Pary walutowe' }, { id: 'commodity', name: 'Surowce (ropa, gaz, srebro)', kinds: ['metal', 'energy'] }, { id: 'index', name: 'Indeksy' }];
  const BY = {}; for (const p of PAIRS) { BY[p.sym] = p; BY[p.name] = p; }
  for (const p of EXTRA) { BY[p.sym] = p; BY[p.name] = p; }
  const isExtra = sym => !!(BY[sym] && BY[sym].extra);
  // wybór użytkownika (tablica albo tekst „US500,XTI/USD”) → poprawne symbole instrumentów dodatkowych w kolejności katalogu
  const extrasFrom = v => { const want = new Set((Array.isArray(v) ? v : String(v || '').split(',')).map(x => String(x).trim()).filter(Boolean));
    return EXTRA.filter(p => want.has(p.sym)).map(p => p.sym); };
  // waluta kwotowania (w niej liczony jest zysk/strata ruchu ceny)
  const quoteOf = sym => (BY[sym] && BY[sym].quote) || String(sym).split('/')[1] || 'USD';
  // nazwy symbolu w cTraderze do porównania (bez znaków innych niż litery i cyfry)
  const symKey = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const brokerNames = p => [p.name, ...(p.alt || [])].map(symKey);

  // Prowizja IC Markets Raw (cTrader): 3 USD za stronę od 100 000 USD obrotu = 0,003% wartości transakcji za stronę.
  // Jako ułamek wartości nie zależy od waluty, więc w pipsach: stawka × cena / pips. Gdy cTrader poda własną stawkę symbolu, ma pierwszeństwo.
  const COMMISSION_RATE = 3 / 100000;

  const CFG = {
    threshold: 0.38,     // próg oceny jak w Signal Grid Crypto
    cooldownSec: 15,     // odstęp między sygnałami tej samej pary jak w Signal Grid Crypto (sprawdzane na zamknięciu świecy)
    confK: 1.4,          // pewność = |ocena| × 1,4 (maks. 99%)
    slAtr: 1.5,          // SL = 1,5 × ATR(14)
    rr: 3,               // TP = 3 × SL (R:R 1:3)
    muteBeforeMin: 15, muteAfterMin: 15, // wyciszenie wokół ważnych danych makro
    weights: { RSI: 0.14, MACD: 0.18, Momentum: 0.20, 'Z-score': 0.20, 'Zmienność ATR': 0.10, Trend: 0.18 },
    gain: 1.9
  };
  const INDICATORS = Object.keys(CFG.weights);
  const TF_MIN = { M1: 1, M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, D1: 1440 };

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const pair = s => BY[s] || null;
  const toPips = (sym, priceDiff, pipOverride) => priceDiff / ((pipOverride) || pair(sym).pip);
  const fromPips = (sym, pips, pipOverride) => pips * ((pipOverride) || pair(sym).pip);
  const round = (x, d) => { const m = Math.pow(10, d); return Math.round(x * m) / m; };

  // prowizja w pipsach za całą transakcję (wejście + wyjście)
  function commissionPips(sym, price, cost) {
    const p = pair(sym), pip = (cost && cost.pip) || p.pip;
    if (cost && cost.commissionPipsRT != null) return cost.commissionPipsRT;
    const rate = cost && cost.rate != null ? cost.rate : p.rate != null ? p.rate : COMMISSION_RATE;
    return 2 * rate * price / pip;
  }

  // ===== wskaźniki (serie na całej tablicy) =====
  function ema(arr, n) { const out = new Array(arr.length), k = 2 / (n + 1); let e = arr[0]; for (let i = 0; i < arr.length; i++) { e = i ? e + (arr[i] - e) * k : arr[0]; out[i] = e; } return out; }
  function sma(arr, n) { const out = new Array(arr.length); let s = 0; for (let i = 0; i < arr.length; i++) { s += arr[i]; if (i >= n) s -= arr[i - n]; out[i] = i >= n - 1 ? s / n : NaN; } return out; }
  function stdev(arr, n, mean) { const out = new Array(arr.length); for (let i = 0; i < arr.length; i++) { if (i < n - 1) { out[i] = NaN; continue; } let s = 0; for (let j = i - n + 1; j <= i; j++) s += (arr[j] - mean[i]) ** 2; out[i] = Math.sqrt(s / n); } return out; }
  function rsi(c, n = 14) { const out = new Array(c.length).fill(NaN); let g = 0, l = 0;
    for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], up = Math.max(0, d), dn = Math.max(0, -d);
      if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
      else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
    return out; }
  function atr(bars, n = 14) { const out = new Array(bars.length).fill(NaN); let a = 0;
    for (let i = 0; i < bars.length; i++) { const b = bars[i], tr = i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l;
      if (i < n) { a += tr; if (i === n - 1) { a /= n; out[i] = a; } } else { a = (a * (n - 1) + tr) / n; out[i] = a; } }
    return out; }

  // Wszystkie wskaźniki dla każdej świecy. Wartości −1…+1: dodatnie = za kupnem, ujemne = za sprzedażą.
  function series(bars) {
    const n = bars.length, c = bars.map(b => b.c);
    const e12 = ema(c, 12), e26 = ema(c, 26), macd = e12.map((v, i) => v - e26[i]), sig = ema(macd, 9);
    const e20 = ema(c, 20), e50 = ema(c, 50), r = rsi(c, 14), a14 = atr(bars, 14), a5 = atr(bars, 5), a20 = atr(bars, 20);
    const m20 = sma(c, 20), s20 = stdev(c, 20, m20);
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      if (i < 60 || !(a14[i] > 0)) { out[i] = null; continue; }
      const A = a14[i], z = s20[i] > 0 ? (c[i] - m20[i]) / s20[i] : 0, ratio = a20[i] > 0 ? a5[i] / a20[i] : 1;
      const ind = {
        RSI: clamp((50 - r[i]) / 30, -1, 1),                              // wykupienie → za sprzedażą, wyprzedanie → za kupnem
        MACD: Math.tanh((macd[i] - sig[i]) / (0.2 * A)),                  // histogram MACD względem ATR
        Momentum: Math.tanh((c[i] - c[i - 10]) / (2 * A)),                // zmiana ceny z 10 świec względem ATR
        'Z-score': Math.tanh(-z / 2),                                     // odchylenie od średniej 20 (powrót do średniej)
        'Zmienność ATR': Math.tanh(Math.max(0, ratio - 0.9) * 3) * Math.sign(c[i] - c[i - 3]), // rosnąca zmienność wzmacnia bieżący ruch
        Trend: Math.tanh((e20[i] - e50[i]) / A)                          // EMA20 vs EMA50 na tym samym interwale
      };
      let s = 0; for (const k of INDICATORS) s += ind[k] * CFG.weights[k];
      out[i] = { ind, score: clamp(s * CFG.gain, -1, 1), atr: A, ema20: e20[i], ema50: e50[i], rsi: r[i] };
    }
    return out;
  }
  // ocena ostatniej świecy (live) — liczy na ostatnich ~400 świecach
  function evaluate(bars) { const b = bars.length > 400 ? bars.slice(-400) : bars, s = series(b); return s[s.length - 1] || null; }

  // Filtr trendu H4: EMA20 vs EMA50 na zamkniętych świecach H4. true = wzrost, false = spadek, null = za mało danych.
  function trendH4(h4bars, now) {
    const closed = now == null ? h4bars : h4bars.filter(b => b.t + TF_MIN.H4 * 60e3 <= now);
    if (closed.length < 60) return null;
    const c = closed.map(b => b.c), e20 = ema(c, 20), e50 = ema(c, 50), i = c.length - 1;
    return { up: e20[i] > e50[i], e20: e20[i], e50: e50[i], t: closed[i].t };
  }
  // Okresy EMA (szybka, wolna) według interwału — tabela użytkownika 15.12.2026, bez innych wariantów:
  // M5/M15 9/21, M30 12/26, H1–W1 20/50, MN1 12/24 (M1 nie było w tabeli — jak M5). Używa sieć decyzyjna (i wykres, shared/charttf.js).
  const EMA_TF = { M1: [9, 21], M5: [9, 21], M15: [9, 21], M30: [12, 26], H1: [20, 50], H4: [20, 50], H12: [20, 50], D1: [20, 50], W1: [20, 50], MN1: [12, 24] };
  const emaFor = tf => (EMA_TF[tf] || EMA_TF.M15).slice();
  // trend EMA szybka vs wolna na ostatniej świecy (−1 spadek … +1 wzrost, względem ATR14), okresy według interwału
  function trendEma(bars, tf) {
    const b = bars.length > 400 ? bars.slice(-400) : bars, [f, s] = emaFor(tf); if (b.length < s + 10) return null;
    const c = b.map(x => x.c), i = c.length - 1, ef = ema(c, f)[i], es = ema(c, s)[i], A = atr(b, 14)[i];
    if (!(A > 0)) return null;
    return { v: Math.tanh((ef - es) / A), fast: f, slow: s, ef, es };
  }
  // czy kierunek przechodzi filtr H4 (obie strony równorzędne)
  const passH4 = (side, tr) => tr == null ? false : side === 'BUY' ? tr.up === true : tr.up === false;

  // SL/TP od ceny wejścia (BUY: ask, SELL: bid); dystanse w cenie
  function levels(side, entry, atrVal) {
    const sl = CFG.slAtr * atrVal, tp = sl * CFG.rr, d = side === 'BUY' ? 1 : -1;
    return { slDist: sl, tpDist: tp, sl: entry - d * sl, tp: entry + d * tp };
  }
  const confidence = score => clamp(Math.abs(score) * CFG.confK, 0, 0.99);
  const topReasons = (ind, n = 3) => INDICATORS.map(k => ({ name: k, value: ind[k] * CFG.weights[k] })).sort((x, y) => Math.abs(y.value) - Math.abs(x.value)).slice(0, n);

  // Próg opłacalności: trafność, przy której średni wynik = 0. win/loss w pipsach netto (po kosztach).
  const breakeven = (winPips, lossPips) => lossPips / (winPips + lossPips);
  // 95% przedział Wilsona dla trafności
  function wilson(k, n, z = 1.96) { if (!n) return [0, 1]; const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - m) / d, (c + m) / d]; }
  const MIN_TRADES = 30;
  function edgeVerdict(s, be) {
    if (s.n < MIN_TRADES) return { k: 'wait', text: `za mało danych: ${s.n} z min. ${MIN_TRADES} rozliczonych` };
    if (s.lo > be) return { k: 'up', text: 'trafność powyżej progu opłacalności: przewaga prawdopodobna (to nadal nie gwarancja zysku)' };
    if (s.hi < be) return { k: 'down', text: 'trafność poniżej progu opłacalności: brak przewagi' };
    return { k: 'mid', text: 'jeszcze nie wiadomo: przedział niepewności obejmuje próg' };
  }

  // Przeliczenie kwoty w walucie kwotowanej na walutę konta (potrzebne do wielkości pozycji).
  // mids: {'EUR/USD':1.08,...}. Zwraca null, gdy brakuje kursu.
  function usdPer(ccy, mids) {
    if (ccy === 'USD') return 1;
    const direct = mids[ccy + '/USD']; if (direct) return direct;            // EUR, GBP, AUD, XAU
    const inv = mids['USD/' + ccy]; if (inv) return 1 / inv;                 // JPY, CHF, CAD
    return null;
  }
  function convert(amount, from, to, mids) { if (from === to) return amount; const a = usdPer(from, mids), b = usdPer(to, mids); return a && b ? amount * a / b : null; }

  const FX = { PAIRS, EXTRA, GROUPS, BY, pair, isExtra, extrasFrom, quoteOf, symKey, brokerNames, CFG, INDICATORS, TF_MIN, COMMISSION_RATE, MIN_TRADES, clamp, round, toPips, fromPips, commissionPips,
    ema, sma, rsi, atr, series, evaluate, trendH4, EMA_TF, emaFor, trendEma, passH4, levels, confidence, topReasons, breakeven, wilson, edgeVerdict, usdPer, convert };
  if (typeof module !== 'undefined' && module.exports) module.exports = FX; else root.FX = FX;
})(typeof window !== 'undefined' ? window : globalThis);
