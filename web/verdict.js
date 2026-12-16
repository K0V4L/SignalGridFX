/* ===== AGENCI I WERDYKTY 0–100 =====
   Co sekundę siedmiu agentów ocenia każdą parę na danych, które aplikacja już ma (wskaźniki, świece, spread, kalendarz):
     Impuls (MACD, momentum), Rewersja (Z-score, RSI), Zmienność (ATR: czy ruch nabiera siły),
     Poziomy (CPR z poprzedniego dnia na M5: P, BC/TC, R1, S1).
     Tarcza (ryzyko: spread względem ATR; dane makro i zamknięty rynek nie wchodzą do werdyktu),
     Okresy EMA w sieci według interwału (tabela użytkownika, FX.emaFor): trend M15 = EMA9/21, trend H4 = EMA20/50.
     Werdykt nie liczy trendu M15 ani trendu H4 (decyzja użytkownika 15.12.2026); sygnały i filtr H4 bez zmian.
     Przewaga (Monte Carlo: szansa dojścia do TP = 3R przed SL = 1R), Router (składa werdykt).
   Werdykt: ALERT ≥ 70 · OBSERWUJ 45–69 · POMIŃ < 45 · BLOKADA, gdy Tarcza < 30.
   WEJŚCIE Z SIECI (decyzja użytkownika 15.12.2026): gdy para wchodzi w ALERT (albo w ALERCIE zmienia kierunek), powstaje
   sygnał wejścia 'net-signal' → handel składa zlecenie RYNKOWE (SL/TP wg profilu aktywnej strategii, niżej).
   Siła sygnału = werdykt. V.strengths() podaje werdykt i kierunek każdej pary — handel porównuje nim otwarte pozycje.
   Sygnały strategii (reguła progu na zamkniętej świecy) liczą się dalej, ale domyślnie nie otwierają pozycji.
   PROFILE SIECI (prośba użytkownika 15.12.2026): sieć przełącza się razem z wybraną strategią (ręcznie albo z harmonogramu):
     Scalping M1 (specyfikacja użytkownika 16.12.2026, zastępuje Scalping M5 i M5 v2) → model dwuetapowy na zamkniętej świecy M1 (STRAT.sxState):
       bramki 0/1 (główna para, spread ≤ 0,2 pips, ATR(14) ≥ 1,2 pips, bez danych makro ±5 min; bez limitu godzin) ×
       macierz M1: struktura Price Action 35, kontekst VWAP+EMA21/200 25, wolumen+BB 20, momentum Stochastic(5,3,3) 20.
       Wejście na zamknięciu świecy od 70 pkt (połowa ryzyka), A+ od 85 (pełne); SL pod świecą sygnalną (min. 1,2 × ATR i 2,5 pips, maks. 5), TP lokalny szczyt (min. 1,5R).
       Wyjście: macierz STRAT.sxExit w handlu (macos/trader.js, zdarzenie 'sx-manage' z core.js).
     London breakout → wejście Zakres nocy (00–07 Londyn) zamiast wskaźników M5; wejście tylko 07:00–10:00 Londynu, gdy cena jest
       poza zakresem w kierunku werdyktu, najwyżej raz dziennie na parę; SL w środku zakresu (min. 1 × ATR M15), wyjście o 16:00 Londynu, koszt ≤ 15% SL.
     Swing H4 → wskaźniki M15 Z trendem (EMA9/21 M15) i trend H4 jako wejście; wejście tylko zgodnie z trendem H4 (jak filtr strategii),
       SL 1,5 × ATR(14) M15, bez wyjścia po czasie, ta sama para najwcześniej po 60 min; bez wejść 17:00–18:00 NY (rolowanie, szerokie spready).
     Price Action (prośba użytkownika 16.12.2026) → zamiast wskaźników macierz scoringowa (STRAT.paState): struktura H4 30, strefa S/R 25,
       formacja H1 20, konfluencja 15 (geometria albo EMA20/50 H4 + ATR), R:R do przeszkody 10. ALERT od 70 pkt bez weta i przy lokalizacji ≥ 40;
       setup A+ (≥ 85) pełne ryzyko, B (70–84) połowa (sig.riskMult). Wejście jak zlecenie Stop: cena przekracza poziom aktywacji formacji
       (objęcie: zaraz po zamknięciu świecy), bez danych makro w ciągu 60 min. SL za formacją + 0,5 × ATR(H1), TP u brokera = drugi poziom H4,
       pierwszy poziom H4 → częściowe zamknięcie w handlu (macos/trader.js), potem trailing po strukturze H1 i wyjście na formacji przeciwnej (zdarzenie 'pa-manage').
     Daytrading (prośba użytkownika 16.12.2026; macierz to moje założenia) → bramki × macierz na zamkniętej świecy M15 (STRAT.dtState):
       bramki: okno sesji Londyn 07:00–11:00 / Nowy Jork 09:30–12:30 (czas lokalny), spread + prowizja ≤ 15% SL, bez danych makro 30 min przed i 15 min po,
       najwyżej 5 wejść dziennie i 2 na parę; macierz: kierunek dnia H1+H4 25, setup 35 (wybicie zakresu otwarcia, cofnięcie do EMA20 z HH/HL,
       impet, powrót do VWAP), wolumen 15, momentum RSI+MACD 15, sesja 10. 70–84 połowa ryzyka, A+ ≥ 85 pełne; weto pod prąd H1/H4 i przy R:R < 1:1,5.
       SL 1–2,5 × ATR M15, TP 3R albo przeszkoda; 1,5R → 50% + stop na wejście; macierz wyjścia w handlu (zdarzenie 'dt-manage'); wyjście najpóźniej po 6 h i o 16:55 NY.
     London: R:R 1:2; Swing: 1:3. Otwarte pozycje przy przełączeniu zostają z własnym SL/TP/wyjściem.
   Wejście: para wchodzi w ALERT (albo w ALERCIE zmienia kierunek) → wejście „uzbrojone”; zlecenie powstaje, gdy warunki profilu
   (okno czasu, trend H4, cooldown) są spełnione, dopóki para jest w ALERCIE. */
const VERD = (() => {
  const CFG_PA = STRAT.CFG.pa;
  const AG = [
    { id: 'trend', name: 'Impuls', role: 'MACD i momentum' },
    { id: 'rewersja', name: 'Rewersja', role: 'odchylenie od średniej (Z-score, RSI)' },
    { id: 'zmiennosc', name: 'Zmienność', role: 'ATR: czy ruch nabiera siły' },
    { id: 'poziomy', name: 'Poziomy', role: 'CPR: linia centralna P, R1 i S1 z poprzedniego dnia' },
    { id: 'tarcza', name: 'Tarcza', role: 'ryzyko: spread względem ATR' },
    { id: 'przewaga', name: 'Przewaga', role: 'szansa TP (3R) przed SL (1R) z Monte Carlo' },
    { id: 'router', name: 'Router', role: 'składa oceny w werdykt' }
  ];
  const NET = { slAtr: 1.2, rr: 3, holdMin: 60, maxCostShare: 0.2, cooldownMin: 5 };
  const ROLE0 = AG.map(g => g.role), NAME0 = AG.map(g => g.name);
  // profile sieci zgodne ze strategiami. ag: wagi wejść w agentach; base: udział oceny wskaźników M15; ex: wagi wejść dodatkowych w ocenie
  const NAMES = { MACD: 'MACD', Momentum: 'Momentum', Trend: `Trend M15 (EMA${FX.emaFor('M15').join('/')})`, 'Trend H4': `Trend H4 (EMA${FX.emaFor('H4').join('/')})`, 'Z-score': 'Z-score', RSI: 'RSI', 'Zmienność ATR': 'Zmienność ATR', CPR: 'CPR (pivot)', 'Zakres nocy': 'Zakres nocy 00–07',
    Stochastic: 'Stochastic(5,3,3) M1', 'Struktura H4': 'Struktura H4', 'Strefa S/R': 'Strefa S/R', 'Formacja H1': 'Formacja H1', Fibonacci: 'Fibonacci 50–61,8%', 'Linia trendu': 'Linia trendu H4', 'Poziom okrągły': 'Poziom okrągły', 'EMA20/50 H4': 'EMA20/50 H4', 'ATR': 'ATR (świeca sygnalna)', 'R:R': 'R:R do przeszkody',
    Kontekst: 'Kontekst VWAP + EMA21/200', 'Struktura PA': 'Struktura PA (M1)', 'BB+wolumen': 'Bollinger + wolumen tickowy', Bramki: 'Bramki (spread, ATR, sesja, makro)',
    'Kierunek dnia': 'Kierunek dnia H1 + H4 (EMA20/50)', Setup: 'Setup (wybicie, cofnięcie, impet, powrót)', Wolumen: 'Wolumen tickowy M15', 'Momentum DT': 'RSI(14) + MACD M15', Sesja: 'Okno sesji (Londyn / Nowy Jork)', 'Bramki DT': 'Bramki (sesja, koszty, makro, limit dzienny)' };
  const PROF = {
    london: { id: 'london', name: 'London breakout', trend: false, base: 0.6, ex: { 'Zakres nocy': 0.4 },
      inputs: ['MACD', 'Momentum', 'Zakres nocy', 'Z-score', 'RSI', 'Zmienność ATR'],
      ag: { trend: { MACD: 0.3, Momentum: 0.3, 'Zakres nocy': 0.4 }, rewersja: { 'Z-score': 0.55, RSI: 0.45 }, zmiennosc: { 'Zmienność ATR': 1 }, poziomy: { 'Zakres nocy': 1 } },
      roles: { trend: 'MACD, momentum i wybicie z zakresu nocy', rewersja: 'odchylenie od średniej (Z-score, RSI)', poziomy: 'zakres nocy 00–07 Londynu: cena nad szczytem / pod dołkiem' },
      net: { rr: STRAT.CFG.london.rr, minSlAtr: 1, maxCostShare: 0.15 },
      desc: 'tylko 07:00–10:00 Londynu, cena poza zakresem nocy, raz dziennie na parę; SL w środku zakresu, TP 2 × SL, wyjście 16:00 Londynu' },
    swing: { id: 'swing', name: 'Swing H4', trend: true, base: 0.8, ex: { 'Trend H4': 0.2 },
      inputs: ['MACD', 'Momentum', 'Trend', 'Trend H4', 'Z-score', 'RSI', 'Zmienność ATR', 'CPR'],
      ag: { trend: { MACD: 0.25, Momentum: 0.25, Trend: 0.25, 'Trend H4': 0.25 }, rewersja: { 'Z-score': 0.55, RSI: 0.45 }, zmiennosc: { 'Zmienność ATR': 1 }, poziomy: { CPR: 1 } },
      roles: { trend: 'MACD, momentum, trend M15 i trend H4', rewersja: 'odchylenie od średniej (Z-score, RSI)' },
      net: { slAtr: FX.CFG.slAtr, rr: 3, cooldownMin: 60, maxCostShare: null },
      desc: 'tylko zgodnie z trendem H4; SL 1,5 × ATR(14) M15, TP 3 × SL, bez wyjścia po czasie' }
  };
  // Price Action (prośba użytkownika 16.12.2026): macierz scoringowa zamiast wskaźników (STRAT.paState, shared/strategies.js).
  // Agenci = kategorie macierzy (ocena agenta = % maksimum kategorii), Router = suma punktów 0–100.
  PROF.pa = { id: 'pa', name: 'Price Action', trend: false, base: 0, ex: {},
    inputs: ['Struktura H4', 'Strefa S/R', 'Formacja H1', 'Fibonacci', 'Linia trendu', 'Poziom okrągły', 'EMA20/50 H4', 'ATR', 'R:R'],
    ag: { trend: { 'Struktura H4': 1 }, poziomy: { 'Strefa S/R': 1 }, rewersja: { 'Formacja H1': 1 }, zmiennosc: { Fibonacci: 1, 'Linia trendu': 1, 'Poziom okrągły': 1, 'EMA20/50 H4': 1, ATR: 1 }, przewaga: { 'R:R': 1 } },
    names: { trend: 'Struktura', poziomy: 'Strefa S/R', rewersja: 'Formacja', zmiennosc: 'Konfluencja', przewaga: 'R:R' },
    roles: { trend: 'struktura rynku H4 (HH/HL, LH/LL, konsolidacja): 30 pkt', poziomy: 'strefa wsparcia/oporu H4 albo lokalna H1: 25 pkt', rewersja: 'formacja świecowa na zamkniętej świecy H1: 20 pkt',
      zmiennosc: 'Fibonacci, linia trendu, poziom okrągły albo EMA20/50 + ATR: 15 pkt', przewaga: 'R:R do najbliższej przeszkody H4: 10 pkt', router: 'suma punktów: A+ ≥ 85 pełne ryzyko, B 70–84 połowa ryzyka' },
    net: { maxCostShare: 0.15, calMin: 60 },
    desc: 'macierz 30/25/20/15/10, wejście od 70 pkt (B: połowa ryzyka, A+ od 85: pełne), weto pod prąd H4 i przy R:R < 1:1,5; bez wejść 60 min przed danymi makro; częściowe zamknięcie 50% na pierwszym poziomie H4, potem trailing po strukturze H1' };
  // Scalping M1 (specyfikacja użytkownika 16.12.2026): bramki × macierz M1 35/25/20/20. Agenci = kategorie macierzy, Router = wynik 0–100.
  const SXK = STRAT.SX;
  PROF.sx = { id: 'sx', name: 'Scalping M1', trend: false, base: 0, ex: {},
    inputs: ['Kontekst', 'Struktura PA', 'Stochastic', 'BB+wolumen', 'Bramki', 'R:R'],
    ag: { trend: { Kontekst: 1 }, poziomy: { 'Struktura PA': 1 }, rewersja: { Stochastic: 1 }, zmiennosc: { 'BB+wolumen': 1 }, tarcza: { Bramki: 1 }, przewaga: { 'R:R': 1 } },
    names: { trend: 'Kontekst', poziomy: 'Struktura', rewersja: 'Momentum', zmiennosc: 'Zmienność', tarcza: 'Bramki', przewaga: 'R:R' },
    roles: { trend: 'VWAP + EMA21/200 (M1): kierunek i nachylenie (25 pkt)', poziomy: 'Price Action: odbicie od wsparcia/EMA21 z objęciem lub pin barem (35 pkt)', rewersja: 'Stochastic(5,3,3): wyjście ze strefy 20/80 i przecięcie (20 pkt)',
      zmiennosc: 'wolumen tickowy + Bollinger squeeze (20 pkt)', tarcza: 'bramki 0/1: główna para, spread ≤ 0,2 pips, ATR ≥ 1,2 pips, dane makro ±5 min', przewaga: 'R:R do lokalnego szczytu/dołka (min. 1:1,5)',
      router: 'wynik = bramki × suma: 70–84 wejście z połową ryzyka, A+ ≥ 85 pełne ryzyko' },
    net: { maxCostShare: SXK.maxCostShare, freshSec: 30 },
    desc: 'bramki × macierz 35/25/20/20 na zamkniętej świecy M1, wejście od 70 pkt (połowa ryzyka), A+ od 85; SL pod świecą sygnalną (1,2 × ATR, 2,5–5 pips), TP lokalny szczyt (min. 1,5R); wyjście z macierzy: ≥ 75 całość, 50–74 połowa + stop na wejście' };
  // Daytrading (prośba użytkownika 16.12.2026): bramki × macierz M15 25/35/15/15/10 (STRAT.dtState). Agenci = kategorie macierzy, Router = wynik 0–100.
  const DTK = STRAT.DT;
  PROF.dt = { id: 'dt', name: 'Daytrading', trend: false, base: 0, ex: {}, matrix: true,
    inputs: ['Kierunek dnia', 'Setup', 'Wolumen', 'Momentum DT', 'Sesja', 'Bramki DT', 'R:R'],
    ag: { trend: { 'Kierunek dnia': 1 }, poziomy: { Setup: 1 }, zmiennosc: { Wolumen: 1 }, rewersja: { 'Momentum DT': 1 }, przewaga: { Sesja: 1, 'R:R': 1 }, tarcza: { 'Bramki DT': 1 } },
    names: { trend: 'Kierunek dnia', poziomy: 'Setup', zmiennosc: 'Wolumen', rewersja: 'Momentum', przewaga: 'Sesja i R:R', tarcza: 'Bramki' },
    roles: { trend: 'kierunek dnia: EMA20/50 na H1 i H4 (25 pkt)', poziomy: 'setup M15: wybicie zakresu otwarcia, cofnięcie do EMA20 (HH/HL), impet albo powrót do VWAP (35 pkt)',
      zmiennosc: 'wolumen tickowy świecy sygnalnej względem średniej z 20 (15 pkt)', rewersja: 'RSI(14) i histogram MACD(12,26,9) na M15 (15 pkt)',
      przewaga: 'pierwsze 2 h okna sesji (10 pkt) i R:R do przeszkody (weto < 1:1,5)', tarcza: 'bramki 0/1: okno sesji, koszty ≤ 15% SL, dane makro (30 min przed), limit 5 wejść dziennie / 2 na parę',
      router: 'wynik = bramki × suma: 70–84 wejście z połową ryzyka, A+ ≥ 85 pełne ryzyko' },
    net: { maxCostShare: DTK.maxCostShare, freshSec: DTK.freshSec, calMin: DTK.calMin },
    desc: 'bramki × macierz 25/35/15/15/10 na zamkniętej świecy M15 w oknach Londyn 07–11 i Nowy Jork 09:30–12:30, wejście od 70 pkt (połowa ryzyka), A+ od 85; SL 1–2,5 × ATR, TP 3R albo przeszkoda, 1,5R → 50% + stop na wejście; wyjście z macierzy, najpóźniej po 6 h i o 16:55 czasu Nowego Jorku (bez pozycji na noc)' };
  PROF.pa.matrix = true;
  const PROF_OF = { grid: 'swing', london: 'london', sx: 'sx', scalp: 'sx', scalp2: 'sx', pa: 'pa', dt: 'dt' };
  let prof = PROF.sx;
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
  // CPR z poprzedniego dnia (M5) dla profilu Swing H4 (−1 … +1 względem P, R1, S1)
  const CP = {};
  function cprInput(S, a) {
    const bars = S.tf === 'M5' ? a.bars : a.m5, last = bars && bars[bars.length - 1]; if (!last) return { v: 0, txt: 'brak świec M5' };
    let c = CP[a.sym]; if (!c || c.t !== last.t) c = CP[a.sym] = { t: last.t, L: STRAT.cprNow(bars.slice(-700)) };
    const L = c.L, px = a.mid || a.bid; if (!L) return { v: 0, txt: 'brak poprzedniego dnia' };
    return { v: Math.tanh((px - L.p) / Math.max(1e-12, px >= L.p ? L.r1 - L.p : L.p - L.s1)),
      txt: px > L.r1 ? 'nad R1: wybicie' : px > L.tc ? 'nad P, cel R1' : px >= L.bc ? 'w zakresie CPR' : px >= L.s1 ? 'pod P, cel S1' : 'pod S1: wybicie' };
  }
  // ===== profil Scalping M1: bramki × macierz =====
  const SXC = {};
  function sxInputs(S, a) {
    const bars = S.tf === 'M1' ? a.bars : a.m1, last = bars && bars[bars.length - 1]; if (!last) return null;
    let c = SXC[a.sym]; if (!c || c.t !== last.t || c.n !== bars.length) c = SXC[a.sym] = { t: last.t, n: bars.length, z: STRAT.sxState(bars, { sym: a.sym }) };
    return c.z;
  }
  function evalSx(S, a, o) {
    const Z = sxInputs(S, a), s = Z && Z.s, now = Date.now(), pip = a.cost.pip || a.pip, live = S.mode === 'live';
    const dir = s ? s.d : (o.dir || 1), G = s ? [...s.gates] : ['czekam na historię M1'];
    if (!(a.spread <= SXK.maxSpread + 1e-9)) G.push(`spread ${String((+a.spread || 0).toFixed(2)).replace('.', ',')} pips > ${String(SXK.maxSpread).replace('.', ',')}`);
    const mu = live ? MARKET.mutedBy(a.sym, now, S.events, SXK.newsMin, SXK.newsMin) : null; if (mu) G.push(`dane makro ±5 min: ${mu.title}`);
    const P0 = s ? s.pts : { ctx: 0, str: 0, mom: 0, vol: 0 }, gOk = !G.length, veto = s ? s.veto : [], raw = s ? s.raw : 0, v = gOk && s && s.total > 0 ? s.total : 0;
    const X = { Kontekst: P0.ctx / SXK.W.ctx, 'Struktura PA': P0.str / SXK.W.str, Stochastic: P0.mom / SXK.W.mom, 'BB+wolumen': P0.vol / SXK.W.vol, Bramki: gOk ? 1 : -1, 'R:R': s ? (s.rr >= SXK.minRr && !veto.some(x => x.startsWith('R:R')) ? 1 : -1) : 0 };
    const XT = s ? { Kontekst: s.txt.ctx, 'Struktura PA': s.txt.str, Stochastic: s.txt.mom, 'BB+wolumen': s.txt.vol, Bramki: gOk ? 'wszystkie bramki otwarte' : G.join('; '), 'R:R': `1:${Z.r1(s.rr)} (${s.tpTxt})` } : { Bramki: G.join('; ') };
    const parts = {}; for (const g in PROF.sx.ag) { parts[g] = {}; for (const k in PROF.sx.ag[g]) parts[g][k] = X[k] || 0; }
    const ag = { trend: Math.round(P0.ctx / SXK.W.ctx * 100), poziomy: Math.round(P0.str / SXK.W.str * 100), rewersja: Math.round(P0.mom / SXK.W.mom * 100), zmiennosc: Math.round(P0.vol / SXK.W.vol * 100), tarcza: gOk ? 100 : 0, przewaga: X['R:R'] > 0 ? 100 : 0, router: v };
    const prevDec = o.decision;
    o.verdict = v; o.dir = dir; o.agents = ag; o.parts = parts; o.sx = Z; o.probs = { tp: 0, sl: 0, none: 1 };
    o.inputs = { sprR: 0, score: a.score, vscore: dir * v / 100, x: X, xTxt: XT, vwapVol: false, prof: 'sx' };
    o.decision = gOk && s && !veto.length && v >= SXK.entry ? 'ALERT' : gOk && s && !veto.length && v >= 45 ? 'OBSERWUJ' : 'POMIŃ';
    o.grade = o.decision === 'ALERT' ? (v >= SXK.aplus ? 'A+' : 'B') : null;
    o.hist.push(v); if (o.hist.length > 120) o.hist.shift();
    let why = s ? `${dir > 0 ? 'KUP' : 'SPRZEDAJ'}: kontekst ${P0.ctx}, struktura ${P0.str}, momentum ${P0.mom}, zmienność ${P0.vol} = ${raw} pkt` : 'brak oceny (historia M5)';
    if (!gOk) why += ` · bramka zamknięta (${G.join('; ')}) → 0%`;
    else if (veto.length) why += ` · WETO: ${veto.join('; ')}`;
    else if (o.grade) why += ` · setup ${o.grade} (${o.grade === 'A+' ? 'pełne ryzyko' : 'połowa ryzyka'})`;
    o.reason = why;
    // wejście raz na świecę: na jej zamknięciu (najwyżej freshSec s po zamknięciu, żeby nie gonić starego sygnału)
    const fresh = Z && now - (Z.t + Z.dur) <= PROF.sx.net.freshSec * 1e3;
    if (o.decision === 'ALERT' && (fresh || S.mode === 'sim') && o.sxDone !== Z.t && netEntry(S, a, o)) o.sxDone = Z.t;
    if (prevDec !== o.decision && (o.decision === 'ALERT' || prevDec === 'ALERT')) push(S, { sym: a.sym, kind: o.decision, v, dir, text: `${o.decision} ${v} · ${dir > 0 ? 'KUP' : 'SPRZEDAJ'} · ${why}` });
    return o;
  }
  const to100 = v => Math.round(clamp(50 + 50 * v, 0, 100));
  // Monte Carlo w jednostkach R (R = odległość SL). Zmienność na horyzont ~ 24 świece: σ_H ≈ ATR·√24 / (1,5·ATR) ≈ 3,3 R
  function mc(mu) { let tp = 0, sl = 0; const sig = Math.sqrt(24) / FX.CFG.slAtr, dt = 1 / STEPS, sq = Math.sqrt(dt) * sig;
    for (let p = 0; p < PATHS; p++) { let x = 0; for (let k = 0; k < STEPS; k++) { x += mu * dt + gauss() * sq; if (x >= TPR) { tp++; break; } if (x <= -SLR) { sl++; break; } } }
    return { tp: tp / PATHS, sl: sl / PATHS, none: (PATHS - tp - sl) / PATHS }; }
  // ===== profil Price Action: macierz scoringowa =====
  const PAC = {};
  function paInputs(a) {
    const last = a.bars[a.bars.length - 1]; if (!last) return null;
    let c = PAC[a.sym]; const h4n = (a.h4 || []).length, h4t = h4n ? a.h4[h4n - 1].t : 0;
    if (!c || c.t !== last.t || c.h4t !== h4t) c = PAC[a.sym] = { t: last.t, h4t, st: STRAT.paState(a.bars, 'M15', { h4: a.h4 }) };
    return c.st;
  }
  function evalPA(S, a, o) {
    const Z = paInputs(a), B = Z && Z.best, sc = B ? B.score : null, now = Date.now();
    const pip = a.cost.pip || a.pip, atrPips = a.atr / pip, sprR = atrPips > 0 ? a.spread / atrPips : 0;
    const dir = B ? B.d : Z && Z.trend !== 'range' ? (Z.trend === 'up' ? 1 : -1) : (o.dir || 1);
    const P0 = sc ? sc.pts : { struct: Z ? (Z.trend === 'range' ? 15 : 30) : 0, level: 0, trig: 0, konf: 0, rr: 0 };
    const vetoS = sc && sc.veto.some(v => v.startsWith('pod prąd')), vetoR = sc && sc.veto.some(v => v.startsWith('R:R') || v.startsWith('brak miejsca')), vetoA = sc && !sc.atrOk;
    const X = {}, XT = {}, g = sc ? sc.geo : [], f = (pts, max) => pts / max;
    X['Struktura H4'] = vetoS ? -1 : f(P0.struct, 30); XT['Struktura H4'] = sc ? sc.txt.struct : Z ? (Z.trend === 'up' ? 'trend wzrostowy H4' : Z.trend === 'down' ? 'trend spadkowy H4' : 'konsolidacja H4') : 'brak danych H4';
    X['Strefa S/R'] = f(P0.level, 25); XT['Strefa S/R'] = sc ? sc.txt.level : 'czekam na formację';
    X['Formacja H1'] = f(P0.trig, 20); XT['Formacja H1'] = B ? `${sc.txt.trig}${B.trigger != null ? ` · aktywacja ${Z.px(B.trigger)}` : ''}` : 'brak formacji na ostatnich 4 świecach H1';
    const geoOn = sc && sc.pts.konf === 15 && g.length;
    X.Fibonacci = geoOn && g.some(x => x.startsWith('Fibonacci')) ? 1 : 0; XT.Fibonacci = X.Fibonacci ? 'strefa w zniesieniu 50–61,8%' : '—';
    X['Linia trendu'] = geoOn && g.includes('linia trendu H4') ? 1 : 0; XT['Linia trendu'] = X['Linia trendu'] ? 'strefa na linii trendu H4' : '—';
    X['Poziom okrągły'] = geoOn && g.some(x => x.startsWith('poziom okrągły')) ? 1 : 0; XT['Poziom okrągły'] = X['Poziom okrągły'] ? g.find(x => x.startsWith('poziom okrągły')) : '—';
    X['EMA20/50 H4'] = !geoOn && sc && sc.ema.length ? 0.67 : 0; XT['EMA20/50 H4'] = sc && sc.ema.length ? `${sc.ema.join(' i ')} przy strefie${geoOn ? ' (liczy się geometria)' : ''}` : '—';
    X.ATR = vetoA ? -1 : !geoOn && sc && sc.atrOk ? 0.33 : 0; XT.ATR = sc ? (sc.atrOk ? 'świeca sygnalna ≤ 2,5×ATR' : 'świeca sygnalna > 2,5×ATR: weto') : '—';
    X['R:R'] = vetoR ? -1 : f(P0.rr, 10); XT['R:R'] = sc ? sc.txt.rr : '—';
    const parts = { trend: { 'Struktura H4': X['Struktura H4'] }, poziomy: { 'Strefa S/R': X['Strefa S/R'] }, rewersja: { 'Formacja H1': X['Formacja H1'] },
      zmiennosc: { Fibonacci: X.Fibonacci, 'Linia trendu': X['Linia trendu'], 'Poziom okrągły': X['Poziom okrągły'], 'EMA20/50 H4': X['EMA20/50 H4'], ATR: X.ATR }, przewaga: { 'R:R': X['R:R'] } };
    const ag = { trend: Math.round(P0.struct / 30 * 100), poziomy: Math.round(P0.level / 25 * 100), rewersja: Math.round(P0.trig / 20 * 100), zmiennosc: Math.round(P0.konf / 15 * 100), przewaga: Math.round(P0.rr / 10 * 100) };
    const pSpr = clamp((sprR - 0.03) / 0.2, 0, 1) * 0.35; ag.tarcza = Math.round(clamp(100 - pSpr * 100, 0, 100)); parts.tarcza = { Spread: -pSpr };
    const v = sc ? sc.total : P0.struct + P0.level; ag.router = v;
    const prevDec = o.decision, prevDir = o.dir;
    o.verdict = v; o.dir = dir; o.agents = ag; o.parts = parts; o.pa = Z; o.probs = { tp: 0, sl: 0, none: 1 };
    o.inputs = { sprR, score: a.score, vscore: dir * v / 100, x: X, xTxt: XT, vwapVol: false, prof: 'pa' };
    const veto = sc ? sc.veto : [], loc = sc ? sc.loc : P0.struct + P0.level;
    o.decision = ag.tarcza < 30 ? 'BLOKADA' : sc && !veto.length && loc >= STRAT.NETPA.minLoc && v >= 70 ? 'ALERT' : v >= 45 && !veto.length && loc >= STRAT.NETPA.minLoc ? 'OBSERWUJ' : 'POMIŃ';
    o.grade = o.decision === 'ALERT' ? sc.grade : null;
    o.hist.push(v); if (o.hist.length > 120) o.hist.shift();
    let why = B ? `${B.name} ${dir > 0 ? 'KUP' : 'SPRZEDAJ'}: struktura ${P0.struct}, strefa ${P0.level}, formacja ${P0.trig}, konfluencja ${P0.konf}, R:R ${P0.rr} = ${v} pkt` : `brak formacji PA (lokalizacja ${v} pkt)`;
    if (veto.length) why += ` · WETO: ${veto.join('; ')}`;
    else if (sc && loc < STRAT.NETPA.minLoc) why += ` · lokalizacja ${loc} < ${STRAT.NETPA.minLoc} pkt: para pominięta`;
    else if (o.grade) why += ` · setup ${o.grade} (${o.grade === 'A+' ? 'pełne ryzyko' : 'połowa ryzyka'})`;
    o.reason = why;
    if (o.decision === 'ALERT' && B && o.paDone !== B.key && netEntry(S, a, o)) o.paDone = B.key;
    if (prevDec !== o.decision && (o.decision === 'ALERT' || prevDec === 'ALERT' || o.decision === 'BLOKADA')) push(S, { sym: a.sym, kind: o.decision, v, dir, text: `${o.decision} ${v} · ${dir > 0 ? 'KUP' : 'SPRZEDAJ'} · ${why}` });
    if (Z && Z.opp.t && (Z.opp.exitBuy || Z.opp.exitSell) && o.paOppT !== Z.opp.t) { o.paOppT = Z.opp.t; S.emit('pa-manage', { sym: a.sym, t: Date.now(), oppT: Z.opp.t, exitBuy: Z.opp.exitBuy, exitSell: Z.opp.exitSell, struct: Z.struct }); }
    if (Z && (o.paStructT !== Z.t)) { o.paStructT = Z.t; S.emit('pa-manage', { sym: a.sym, t: Date.now(), struct: Z.struct, h1trend: Z.h1trend }); }
    return o;
  }
  // ===== profil Daytrading: bramki × macierz M15 =====
  const DTC = {}, DTD = { day: null, n: 0, per: {} }; // DTD: wejścia sieci w bieżącym dniu handlowym (limit 5 dziennie, 2 na parę)
  function dtDay(now) { const d = STRAT.tradingDay(now); if (DTD.day !== d) { DTD.day = d; DTD.n = 0; DTD.per = {}; } return DTD; }
  function dtInputs(a) {
    const last = a.bars[a.bars.length - 1]; if (!last) return null;
    let c = DTC[a.sym]; const h4n = (a.h4 || []).length, h4t = h4n ? a.h4[h4n - 1].t : 0;
    if (!c || c.t !== last.t || c.h4t !== h4t) c = DTC[a.sym] = { t: last.t, h4t, z: STRAT.dtState(a.bars, { sym: a.sym, h4: a.h4 }) };
    return c.z;
  }
  function evalDt(S, a, o) {
    const Z = dtInputs(a), s = Z && Z.s, now = Date.now(), pip = a.cost.pip || a.pip, live = S.mode === 'live', D = dtDay(now);
    const dir = s ? s.d : (o.dir || 1), G = s ? [...s.gates] : ['czekam na historię M15'];
    if (s && s.slDist > 0) { const cost = a.spread + FX.commissionPips(a.sym, a.bid || 1, a.cost), slP = s.slDist / pip; if (cost > DTK.maxCostShare * slP) G.push(`koszty ${String(cost.toFixed(1)).replace('.', ',')} pips > 15% SL`); }
    const mu = live ? MARKET.mutedBy(a.sym, now, S.events, DTK.calMin, FX.CFG.muteAfterMin) : null; if (mu) G.push(`dane makro: ${mu.title}`);
    if (D.n >= DTK.maxDay) G.push(`limit ${DTK.maxDay} wejść dzisiaj`); else if ((D.per[a.sym] || 0) >= DTK.maxPairDay) G.push(`limit ${DTK.maxPairDay} wejść na parę dzisiaj`);
    const P0 = s ? s.pts : { dir: 0, setup: 0, vol: 0, mom: 0, ses: 0 }, gOk = !G.length, veto = s ? s.veto : [], raw = s ? s.raw : 0, v = gOk && s && s.total > 0 ? s.total : 0;
    const rrOk = s && s.setup && !veto.some(x => x.startsWith('R:R'));
    const X = { 'Kierunek dnia': veto.some(x => x.startsWith('pod prąd')) ? -1 : P0.dir / DTK.W.dir, Setup: P0.setup / DTK.W.setup, Wolumen: P0.vol / DTK.W.vol, 'Momentum DT': P0.mom / DTK.W.mom, Sesja: P0.ses / DTK.W.ses, 'Bramki DT': gOk ? 1 : -1, 'R:R': s && s.setup ? (rrOk ? 1 : -1) : 0 };
    const XT = s ? { 'Kierunek dnia': s.txt.dir, Setup: s.txt.setup, Wolumen: s.txt.vol, 'Momentum DT': s.txt.mom, Sesja: s.txt.ses, 'Bramki DT': gOk ? 'wszystkie bramki otwarte' : G.join('; '), 'R:R': s.setup ? `1:${Z.r1(s.rr)} (${s.tpTxt})` : '—' } : { 'Bramki DT': G.join('; ') };
    const parts = {}; for (const g in PROF.dt.ag) { parts[g] = {}; for (const k in PROF.dt.ag[g]) parts[g][k] = X[k] || 0; }
    const ag = { trend: Math.round(P0.dir / DTK.W.dir * 100), poziomy: Math.round(P0.setup / DTK.W.setup * 100), zmiennosc: Math.round(P0.vol / DTK.W.vol * 100), rewersja: Math.round(P0.mom / DTK.W.mom * 100),
      przewaga: rrOk ? Math.round(P0.ses / DTK.W.ses * 100) : 0, tarcza: gOk ? 100 : 0, router: v };
    const prevDec = o.decision;
    o.verdict = v; o.dir = dir; o.agents = ag; o.parts = parts; o.dt = Z; o.probs = { tp: 0, sl: 0, none: 1 };
    o.inputs = { sprR: 0, score: a.score, vscore: dir * v / 100, x: X, xTxt: XT, vwapVol: false, prof: 'dt' };
    o.decision = gOk && s && s.setup && !veto.length && v >= DTK.entry ? 'ALERT' : gOk && s && !veto.length && v >= 45 ? 'OBSERWUJ' : 'POMIŃ';
    o.grade = o.decision === 'ALERT' ? (v >= DTK.aplus ? 'A+' : 'B') : null;
    o.hist.push(v); if (o.hist.length > 120) o.hist.shift();
    let why = s ? `${dir > 0 ? 'KUP' : 'SPRZEDAJ'}: kierunek ${P0.dir}, setup ${P0.setup}, wolumen ${P0.vol}, momentum ${P0.mom}, sesja ${P0.ses} = ${raw} pkt` : 'brak oceny (historia M15)';
    if (s && s.setup) why += ` · ${s.setup.name}`;
    if (!gOk) why += ` · bramka zamknięta (${G.join('; ')}) → 0%`;
    else if (veto.length) why += ` · WETO: ${veto.join('; ')}`;
    else if (o.grade) why += ` · setup ${o.grade} (${o.grade === 'A+' ? 'pełne ryzyko' : 'połowa ryzyka'})`;
    o.reason = why;
    // wejście raz na świecę, tuż po jej zamknięciu (najwyżej freshSec s), żeby nie gonić starego sygnału
    const fresh = Z && now - (Z.t + Z.dur) <= PROF.dt.net.freshSec * 1e3;
    if (o.decision === 'ALERT' && (fresh || S.mode === 'sim') && o.dtDone !== Z.t && netEntry(S, a, o)) { o.dtDone = Z.t; D.n++; D.per[a.sym] = (D.per[a.sym] || 0) + 1; }
    if (prevDec !== o.decision && (o.decision === 'ALERT' || prevDec === 'ALERT')) push(S, { sym: a.sym, kind: o.decision, v, dir, text: `${o.decision} ${v} · ${dir > 0 ? 'KUP' : 'SPRZEDAJ'} · ${why}` });
    return o;
  }
  // instrumenty dodatkowe (inne pary, surowce, indeksy) tylko w profilach Swing H4 i Price Action (prośba użytkownika 16.12.2026)
  const EXTRA_PROF = ['swing', 'pa'];
  V.extraOk = () => EXTRA_PROF.includes(prof.id);
  function evalAsset(S, a) {
    if (a.extra && !EXTRA_PROF.includes(prof.id)) { const o = st(a.sym);
      o.verdict = 0; o.decision = 'POMIŃ'; o.agents = Object.fromEntries(AG.map(g => [g.id, 0]).concat([['router', 0]])); o.parts = {}; o.offProfile = true; o.probs = { tp: 0, sl: 0, none: 1 }; o.armed = false; o.grade = null;
      o.inputs = { sprR: 0, score: a.score, vscore: 0, x: {}, xTxt: {}, vwapVol: false, prof: prof.id };
      o.reason = `${a.sym}: instrument dodatkowy — tylko w strategiach Swing H4 i Price Action`; return o; }
    st(a.sym).offProfile = false;
    if (prof.id === 'pa') return evalPA(S, a, st(a.sym));
    if (prof.id === 'sx') return evalSx(S, a, st(a.sym));
    if (prof.id === 'dt') return evalDt(S, a, st(a.sym));
    const o = st(a.sym), P = prof, I = P.trend ? { ...a.ind, Trend: m15Trend(a) } : a.ind, now = Date.now();
    const X = {}, XT = {};
    if (P.inputs.includes('CPR')) { const C = cprInput(S, a); X.CPR = C.v; XT.CPR = C.txt; }
    if (P.id === 'london') { const L = londonInputs(a, now); X['Zakres nocy'] = L ? L.v : 0; XT['Zakres nocy'] = L ? L.txt : 'brak świec'; o.range = L ? L.R : null; }
    if (P.id === 'swing') { const H = h4Input(a); X['Trend H4'] = H.v; XT['Trend H4'] = H.txt; }
    const val = k => FX.INDICATORS.includes(k) ? (I[k] || 0) : (X[k] || 0);
    // ocena profilu: wskaźniki M15 (Swing H4 z trendem M15) + wejścia dodatkowe
    const exOn = true, vs = vscore(I, P.trend), scP = {};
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
    o.inputs = { sprR, score: a.score, vscore: sc, x: X, xTxt: XT, vwapVol: false, prof: P.id };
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
  // manual = kliknięcie w Kwotowaniach: te same SL/TP profilu, bez warunków czasu i aktywacji (decyzję podejmuje użytkownik)
  function gate(S, a, o, now, entry, manual = false) {
    const P = prof, N = P.net;
    if (P.id === 'pa') {
      const B = o.pa && o.pa.best; if (!B || B.d !== o.dir) return null; const sc = B.score, d = B.d;
      if (manual) { const slDist = d * (entry - B.sl), tpDist = d * (sc.tp2 - entry); if (!(slDist > 0) || !(tpDist > 0)) return null;
        return { atr: B.a1, slDist, tpDist, exp: null, cd: 0, riskMult: sc.total >= 85 ? 1 : 0.5,
          pa: { key: B.key, pattern: B.type, name: B.name, grade: sc.total >= 85 ? 'A+' : sc.total >= 70 ? 'B' : 'ręcznie', score: sc.total, tp1: sc.tp1, tp2: sc.tp2, partial: STRAT.NETPA.partial, patternT: B.patternT } }; }
      if (S.mode === 'live' && MARKET.mutedBy(a.sym, now, S.events, N.calMin, FX.CFG.muteAfterMin)) return null;   // dane makro w ciągu 60 min
      if (B.trigger == null) { if (!B.fresh) return null; }                                               // objęcie: tylko tuż po zamknięciu świecy
      else { const x = d * (entry - B.trigger); if (x < 0) return null; if (x > CFG_PA.chaseSl * d * (B.trigger - B.sl)) return null; } // aktywacja jak zlecenie Stop, bez gonienia ceny
      const slDist = d * (entry - B.sl), tpDist = d * (sc.tp2 - entry); if (!(slDist > 0) || !(tpDist > 0) || d * (sc.tp1 - entry) < 1.5 * slDist) return null;
      return { atr: B.a1, slDist, tpDist, exp: null, cd: 0, riskMult: sc.total >= 85 ? 1 : 0.5,
        pa: { key: B.key, pattern: B.type, name: B.name, grade: sc.total >= 85 ? 'A+' : 'B', score: sc.total, tp1: sc.tp1, tp2: sc.tp2, partial: STRAT.NETPA.partial, patternT: B.patternT } };
    }
    if (P.id === 'sx') {
      const Z = o.sx, s = Z && Z.s; if (!s || s.d !== o.dir || !(s.atr > 0)) return null;
      const d = s.d, c = Z.exit.c, slPx = c - d * s.slDist, tpPx = c + d * s.tpDist;
      const slDist = Math.max(d * (entry - slPx), SXK.minSlAtr * s.atr), tpDist = d * (tpPx - entry);
      if (!(tpDist > 0)) return null;
      if (!manual && tpDist < SXK.minRr * slDist) return null;                       // cena odjechała: za mało miejsca do celu
      const grade = o.verdict >= SXK.aplus ? 'A+' : o.verdict >= SXK.entry ? 'B' : 'ręcznie';
      return { atr: s.atr, slDist, tpDist, exp: now + SXK.holdMin * 60e3, cd: 0, sx: true, grade, riskMult: grade === 'A+' ? 1 : SXK.riskB };
    }
    if (P.id === 'dt') {
      const Z = o.dt, s = Z && Z.s; if (!s || !s.setup || s.d !== o.dir || !(s.atr > 0)) return null;
      const d = s.d, c = Z.exit.c, slPx = c - d * s.slDist, tpPx = c + d * s.tpDist;
      const slDist = Math.max(d * (entry - slPx), DTK.minSlAtr * s.atr), tpDist = d * (tpPx - entry);
      if (!(tpDist > 0)) return null;
      if (!manual && tpDist < DTK.minRr * slDist) return null;                       // cena odjechała: za mało miejsca do celu
      const grade = o.verdict >= DTK.aplus ? 'A+' : o.verdict >= DTK.entry ? 'B' : 'ręcznie', tp1R = s.tp1 != null && tpDist >= DTK.tp1Min * slDist ? DTK.tp1R : null;
      const exp = Math.min(now + DTK.holdMin * 60e3, STRAT.dtCutoff(now));
      return { atr: s.atr, slDist, tpDist, exp, cd: 0, riskMult: grade === 'A+' ? 1 : DTK.riskB,
        dt: { grade, score: o.verdict, setup: s.setup.id, name: s.setup.name, tp1R, mr: !!s.setup.mr } };
    }
    if (P.id === 'london') {
      const R = o.range; if (!R || !R.ok) return null;
      if (manual) return { atr: R.atr, slDist: Math.max(Math.abs(entry - R.mid), N.minSlAtr * R.atr), exp: S.mode === 'sim' || now >= R.exitT ? now + 60 * 60e3 : R.exitT, cd: 0 };
      if (!(R.window || S.mode === 'sim')) return null;
      const out = o.dir > 0 ? a.bid > R.h : a.bid < R.l; if (!out) return null;
      const day = R.y * 10000 + R.m * 100 + R.d; if (o.lonDay === day) return null;   // najwyżej raz dziennie na parę
      return { atr: R.atr, slDist: Math.max(Math.abs(entry - R.mid), N.minSlAtr * R.atr), exp: S.mode === 'sim' ? now + 60 * 60e3 : R.exitT, cd: 0, lonDay: day };
    }
    // Swing H4
    if (manual) return a.atr > 0 ? { atr: a.atr, slDist: N.slAtr * a.atr, exp: null, cd: 0 } : null;
    if (!(a.atr > 0) || !FX.passH4(o.dir > 0 ? 'BUY' : 'SELL', a.trend)) return null;           // tylko zgodnie z trendem H4
    const ny = MARKET.local('America/New_York', now); if (ny.min >= 17 * 60 && ny.min < 18 * 60) return null; // rolowanie: szerokie spready
    return { atr: a.atr, slDist: N.slAtr * a.atr, exp: null, cd: N.cooldownMin };
  }
  function netEntry(S, a, o, manual = false) {
    if (!(a.bid > 0)) return null;
    const now = Date.now(), L = o.lastEntry, P = prof, N = P.net, side = o.dir > 0 ? 'BUY' : 'SELL', d = o.dir > 0 ? 1 : -1, entry = side === 'BUY' ? a.ask : a.bid;
    const cd = N.cooldownMin || 0;
    if (!manual && cd && L && L.dir === o.dir && now - L.ts < cd * 60e3) return null;
    const G = gate(S, a, o, now, entry, manual); if (!G) return null;
    const atr = G.atr, slDist = G.slDist, tpDist = G.tpDist != null ? G.tpDist : N.rr * slDist;
    if (P.id === 'london' && (![entry, atr, slDist, tpDist].every(Number.isFinite) || !(entry > 0 && atr > 0 && slDist > 0 && tpDist > 0))) return null;
    const pip = a.cost.pip || a.pip, comm = FX.commissionPips(a.sym, entry, a.cost), slPips = slDist / pip, cost = a.spread + comm;
    const sig = { id: ++nid, src: 'net', strat: 'net', stratName: 'Sieć decyzyjna · ' + P.name, profile: P.id, sym: a.sym, side, price: entry, bid: a.bid, ask: a.ask, spread: a.spread,
      conf: o.verdict / 100, verdict: o.verdict, decision: o.decision, score: o.inputs ? o.inputs.vscore : 0, atr, sl: entry - d * slDist, tp: entry + d * tpDist,
      slPips, tpPips: tpDist / pip, comm, exp: G.exp, costShare: slPips > 0 ? cost / slPips : null, costly: N.maxCostShare != null && cost > N.maxCostShare * slPips,
      trendH4: a.trend ? a.trend.up : null, passH4: P.id === 'swing' ? FX.passH4(side, a.trend) : true, muted: a.muted ? a.muted.title : null, closed: S.mode === 'live' && !a.open, live: S.mode === 'live', ts: now, time: new Date(now), reasons: [],
      ...(G.sx ? { sx: true, grade: G.grade, riskMult: G.riskMult, stratName: `Sieć decyzyjna · Scalping M1 ${G.grade}`, reasons: [o.reason] } : {}),
      ...(G.dt ? { riskMult: G.riskMult, dt: G.dt, stratName: `Sieć decyzyjna · Daytrading ${G.dt.grade}`, reasons: [o.reason] } : {}),
      ...(G.pa ? { riskMult: G.riskMult, pa: G.pa, stratName: `Sieć decyzyjna · Price Action ${G.pa.grade}`, reasons: [o.reason] } : {}) };
    if (manual) { sig.src = 'manual'; sig.stratName = 'Ręcznie (Kwotowania) · ' + sig.stratName.replace('Sieć decyzyjna · ', ''); return sig; }
    if (G.lonDay != null) o.lonDay = G.lonDay;
    o.lastEntry = { ts: now, dir: o.dir };
    S.emit('net-signal', sig);
    return sig;
  }
  // przełączenie profilu sieci razem ze strategią; werdykty liczone od nowa (ALERT po przełączeniu = nowe wejście wg nowego profilu)
  function setProfile(stratId) {
    const P = PROF[PROF_OF[stratId] || 'sx']; if (P === prof) return false;
    prof = P; AG.forEach((g, i) => { g.role = P.roles[g.id] || ROLE0[i]; g.name = (P.names && P.names[g.id]) || NAME0[i]; });
    for (const k in V.by) { const o = V.by[k]; o.decision = 'POMIŃ'; o.armed = false; o.hist = []; }
    for (const k in LR) delete LR[k]; for (const k in PAC) delete PAC[k]; for (const k in SXC) delete SXC[k]; for (const k in DTC) delete DTC[k];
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
  // zlecenie z kliknięcia w Kwotowaniach: kierunek i SL/TP wg werdyktu i profilu aktywnej strategii
  V.manual = sym => {
    const a = SIM.asset(sym), o = V.by[sym]; if (!a || !o || !o.agents) return { error: `${sym}: sieć jeszcze nie oceniła tej pary` };
    if (o.decision !== 'ALERT' && o.decision !== 'OBSERWUJ') return { error: `${sym}: werdykt ${o.decision} ${o.verdict} — brak kierunku do zlecenia` };
    const sig = netEntry(SIM, a, o, true);
    if (!sig) return { error: prof.id === 'pa' ? `${sym}: brak aktualnej formacji Price Action w kierunku werdyktu albo cena już za SL` : prof.id === 'sx' ? `${sym}: brak oceny scalpingu w kierunku werdyktu albo cena za daleko od świecy sygnalnej` : prof.id === 'dt' ? `${sym}: brak setupu Daytradingu w kierunku werdyktu albo cena za daleko od świecy sygnalnej` : prof.id === 'london' ? `${sym}: brak poprawnego zakresu nocy` : `${sym}: brak danych do SL/TP (ATR)` };
    return { sig };
  };
  // panel „Handel” na belce (prośba użytkownika 16.12.2026): domyślne SL/TP dla dowolnego kierunku wg profilu aktywnej strategii
  // (te same wzory co V.manual, ale kierunek wybiera użytkownik); gdy profil nie da poziomów (PA bez formacji, London bez zakresu) → 1,5 × ATR M15, TP 3 × SL
  V.levels = (sym, side) => {
    const a = SIM.asset(sym), o = V.by[sym]; if (!a || !(a.bid > 0)) return null;
    const d = side === 'BUY' ? 1 : -1, entry = d > 0 ? a.ask : a.bid, pip = a.cost.pip || a.pip;
    let G = null; try { G = o && o.agents ? gate(SIM, a, { ...o, dir: d }, Date.now(), entry, true) : null; } catch { G = null; }
    if (G && G.slDist > 0) return { slPips: G.slDist / pip, tpPips: (G.tpDist != null ? G.tpDist : prof.net.rr * G.slDist) / pip, atr: G.atr, from: prof.name };
    if (!(a.atr > 0)) return null;
    return { slPips: FX.CFG.slAtr * a.atr / pip, tpPips: 3 * FX.CFG.slAtr * a.atr / pip, atr: a.atr, from: `${String(FX.CFG.slAtr).replace('.', ',')} × ATR M15` };
  };
  // zlecenie z panelu „Handel”: kierunek, SL i TP w pipsach od użytkownika; bez wyjścia po czasie; wielkość liczy trader z ryzyka w ustawieniach
  V.ticket = ({ sym, side, slPips, tpPips }) => {
    const a = SIM.asset(sym); if (!a || !(a.bid > 0)) return { error: `${sym}: brak kwotowań` };
    if (side !== 'BUY' && side !== 'SELL') return { error: 'wybierz KUP albo SPRZEDAJ' };
    if (!(slPips > 0) || !(tpPips > 0)) return { error: 'SL i TP muszą być większe od zera' };
    const d = side === 'BUY' ? 1 : -1, entry = d > 0 ? a.ask : a.bid, pip = a.cost.pip || a.pip, comm = FX.commissionPips(a.sym, entry, a.cost), cost = a.spread + comm;
    const o = V.by[sym] || {}, L = V.levels(sym, side), now = Date.now();
    const sig = { id: ++nid, src: 'manual', via: 'ticket', strat: 'manual', profile: 'manual', stratName: 'Ręcznie (panel Handel)', sym: a.sym, side, price: entry, bid: a.bid, ask: a.ask, spread: a.spread,
      conf: o.verdict != null ? o.verdict / 100 : 0, verdict: o.verdict != null ? o.verdict : null, decision: o.decision || null, score: 0, atr: L ? L.atr : a.atr,
      sl: entry - d * slPips * pip, tp: entry + d * tpPips * pip, slPips, tpPips, comm, exp: null, costShare: cost / slPips, costly: false,
      trendH4: a.trend ? a.trend.up : null, passH4: true, muted: a.muted ? a.muted.title : null, closed: SIM.mode === 'live' && !a.open, live: SIM.mode === 'live', ts: now, time: new Date(now), reasons: [] };
    return { sig };
  };
  V.NET = NET;
  V.strengths = () => { const m = {}; for (const k in V.by) m[k] = { v: V.by[k].verdict, dir: V.by[k].dir, dec: V.by[k].decision }; return m; };
  function push(S, e) { e.time = new Date(); V.log.unshift(e); if (V.log.length > 150) V.log.pop(); S.emit('vlog', e); }
  V.list = () => Object.values(V.by).filter(o => !o.offProfile && SIM.asset(o.sym)).sort((x, y) => y.verdict - x.verdict); // bez instrumentów dodatkowych poza Swing H4 / PA
  SIM.on('strategy', id => setProfile(id));
  setProfile(SIM.strategy);
  SIM.on('tick', S => { if (S.t - V.lastT < 1 && V.lastT >= 0) return; V.lastT = S.t; for (const a of S.assets) evalAsset(S, a); S.emit('verdict', V); });
  SIM.on('signal', s => push(SIM, { sym: s.sym, kind: 'SYGNAŁ', v: (V.by[s.sym] || {}).verdict, dir: s.side === 'BUY' ? 1 : -1,
    text: `${s.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} @ ${s.price.toFixed(FX.pair(s.sym).digits)} · SL ${s.slPips.toFixed(1)} / TP ${s.tpPips.toFixed(1)} pips${s.muted ? ' · wyciszony: ' + s.muted : ''}${s.passH4 ? '' : ' · przeciw H4'}` }));
  return V;
})();
