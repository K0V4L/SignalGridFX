/* ===== RYNEK: godziny handlu, sesje Azja / Londyn / Nowy Jork, kalendarz danych makro i wyciszanie sygnałów =====
   Forex działa od niedzieli 17:00 do piątku 17:00 czasu nowojorskiego (w Polsce zwykle niedziela 23:00 → piątek 23:00).
   Złoto (XAU/USD) ma dodatkowo codzienną przerwę 17:00–18:00 czasu nowojorskiego.
   Sesje liczone w lokalnym czasie danego miasta, więc same uwzględniają zmiany czasu letniego/zimowego.
   Kalendarz: wydarzenia o dużym wpływie (NFP, CPI, decyzje banków centralnych). Sygnały pary są wyciszane
   od 15 min przed do 15 min po wydarzeniu dla waluty, która jest w parze (XAU/USD: USD).
*/
(function (root) {
  const fmtCache = {};
  // przesunięcie strefy czasowej (min) w danej chwili
  // wynik zapamiętywany na pełną godzinę UTC (zmiany czasu w tych strefach wypadają o pełnej godzinie UTC) — backtest liczy to setki tysięcy razy
  const offCache = new Map();
  function tzOffset(tz, t) {
    const key = tz + Math.floor(t / 3600e3), hit = offCache.get(key); if (hit !== undefined) return hit;
    const v = tzOffsetRaw(tz, t); if (offCache.size > 200000) offCache.clear(); offCache.set(key, v); return v;
  }
  function tzOffsetRaw(tz, t) {
    const f = fmtCache[tz] || (fmtCache[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    const p = {}; for (const x of f.formatToParts(new Date(t))) p[x.type] = x.value;
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return Math.round((asUtc - Math.floor(t / 1000) * 1000) / 60000);
  }
  // lokalne części daty w strefie
  function local(tz, t) { const o = tzOffset(tz, t), d = new Date(t + o * 60000); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes(), off: o }; }
  // znacznik czasu UTC dla lokalnej daty/godziny w strefie
  function at(tz, y, m, d, hh, mm) { let t = Date.UTC(y, m, d, hh, mm); for (let i = 0; i < 2; i++) t = Date.UTC(y, m, d, hh, mm) - tzOffset(tz, t) * 60000; return t; }

  const NY = 'America/New_York';
  // Metale, surowce i indeksy (CFD) mają codzienną przerwę 17:00–18:00 NY — założenie dla instrumentów dodatkowych (16.12.2026).
  // Indeksy europejskie i azjatyckie mają u brokera dłuższe przerwy; wtedy po prostu nie przychodzą ceny ani świece, a zlecenie odrzuci broker.
  const NON_FX = /^(XAU|XAG|XTI|XBR|XNG)\/|^[A-Z]{2,3}\d{2,3}$|^USTEC$/;
  const DAILY_BREAK = sym => NON_FX.test(String(sym));
  // Czy rynek jest otwarty dla pary w chwili t
  function isOpen(sym, t) {
    const L = local(NY, t);
    if (L.dow === 6) return false;                            // sobota
    if (L.dow === 5 && L.min >= 17 * 60) return false;        // piątek od 17:00 NY
    if (L.dow === 0 && L.min < 17 * 60) return false;         // niedziela do 17:00 NY
    if (DAILY_BREAK(sym) && L.min >= 17 * 60 && L.min < 18 * 60) return false; // codzienna przerwa złota, srebra, ropy, gazu i indeksów
    return true;
  }
  // najbliższe otwarcie rynku (dla tekstu „otwarcie za …”)
  function nextOpen(t) { let x = Math.ceil(t / 60000) * 60000; for (let i = 0; i < 4 * 24 * 60 && !isOpen('EUR/USD', x); i += 15) x += 15 * 60000; return x; }
  function nextClose(t) { let x = Math.ceil(t / 60000) * 60000; for (let i = 0; i < 7 * 24 * 4 && isOpen('EUR/USD', x); i++) x += 15 * 60000; return x; }

  const SESSIONS = [
    { id: 'azja', name: 'Azja (Tokio)', tz: 'Asia/Tokyo', from: 9 * 60, to: 18 * 60, color: '#ff9ecb' },
    { id: 'londyn', name: 'Londyn', tz: 'Europe/London', from: 8 * 60, to: 17 * 60, color: '#4cc9f0' },
    { id: 'nowyjork', name: 'Nowy Jork', tz: 'America/New_York', from: 8 * 60, to: 17 * 60, color: '#37e2a6' }
  ];
  function sessionOpen(s, t) { if (!isOpen('EUR/USD', t)) return false; const L = local(s.tz, t); return L.dow >= 1 && L.dow <= 5 && L.min >= s.from && L.min < s.to; }
  const activeSessions = t => SESSIONS.filter(s => sessionOpen(s, t));
  // „między sesjami”: rynek otwarty, ale żadna z sesji (Tokio, Londyn, Nowy Jork) nie trwa — ok. 23:00–01:00 Warszawa zimą (latem do 02:00).
  // Prośba użytkownika 17.12.2026: w tym czasie automat nie otwiera nowych pozycji (macos/trader.js).
  const betweenSessions = t => isOpen('EUR/USD', t) && !activeSessions(t).length;
  // przedziały sesji (UTC ms) w oknie [t0, t1] — do rysowania osi czasu
  function sessionSpans(s, t0, t1) {
    const out = []; for (let d = t0 - 86400e3; d < t1 + 86400e3; d += 86400e3) {
      const L = local(s.tz, d); if (L.dow === 0 || L.dow === 6) continue;
      const a = at(s.tz, L.y, L.m, L.d, Math.floor(s.from / 60), s.from % 60), b = at(s.tz, L.y, L.m, L.d, Math.floor(s.to / 60), s.to % 60);
      if (b > t0 && a < t1 && !out.some(x => x[0] === a)) out.push([a, b]);
    }
    return out;
  }

  // ===== kalendarz makro =====
  // Wydarzenie: {t (ms UTC), ccy:'USD', title, impact:'High', src}
  const KEY_WORDS = /non-farm|nonfarm|nfp|\bcpi\b|consumer price|interest rate|rate decision|rate statement|monetary policy|fomc|cash rate|official bank rate|main refinancing|overnight rate|boj policy|policy rate/i;
  // Ważne: wpływ „High” i tytuł z listy (NFP, CPI, decyzje stóp). Inne wydarzenia o dużym wpływie też wyciszają, ale bez etykiety.
  function normalizeFeed(arr, src = 'kalendarz') {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const e of arr) {
      if (!e || String(e.impact || '').toLowerCase() !== 'high') continue;
      const t = Date.parse(e.date); if (!isFinite(t)) continue;
      const ccy = String(e.country || e.currency || '').toUpperCase(); if (!/^[A-Z]{3}$/.test(ccy)) continue;
      const v = x => (x == null || String(x).trim() === '' ? undefined : String(x).trim().slice(0, 16));
      const o = { t, ccy, title: String(e.title || '').slice(0, 80), impact: 'High', key: KEY_WORDS.test(e.title || ''), src };
      if (v(e.forecast)) o.forecast = v(e.forecast); if (v(e.previous)) o.previous = v(e.previous); if (v(e.actual)) o.actual = v(e.actual);
      out.push(o);
    }
    return out.sort((a, b) => a.t - b.t);
  }
  // ===== ogłoszone wyniki =====
  // Forex Factory JSON podaje tylko prognozę i poprzednią wartość. Wynik („actual”) bierzemy z publicznego kalendarza
  // TradingView (bez klucza, nieoficjalny adres — może się zmienić; wtedy po prostu nie ma wyniku, wyciszanie działa dalej).
  const ACTUALS_URL = (from, to) => 'https://economic-calendar.tradingview.com/events?from=' + new Date(from).toISOString() + '&to=' + new Date(to).toISOString() +
    '&countries=US,EU,DE,FR,IT,GB,JP,CA,AU,NZ,CH,CN';
  const TV_CCY = { US: 'USD', EU: 'EUR', DE: 'EUR', FR: 'EUR', IT: 'EUR', ES: 'EUR', GB: 'GBP', UK: 'GBP', JP: 'JPY', CA: 'CAD', AU: 'AUD', NZ: 'NZD', CH: 'CHF', CN: 'CNY' };
  function fmtNum(x, unit, scale) {
    if (x == null || x === '') return undefined;
    if (typeof x === 'string') return x.trim().slice(0, 16) || undefined;
    if (!isFinite(x)) return undefined;
    const n = Math.abs(x) >= 100 ? +x.toFixed(1) : +x.toFixed(Math.abs(x) >= 10 ? 2 : 3);
    return (String(n) + (scale || '') + (unit || '')).slice(0, 16);
  }
  function normalizeActuals(json) {
    const arr = Array.isArray(json) ? json : json && Array.isArray(json.result) ? json.result : [];
    const out = [];
    for (const e of arr) {
      if (!e) continue;
      const t = Date.parse(e.date); if (!isFinite(t)) continue;
      const ccy = String(e.currency || TV_CCY[String(e.country || '').toUpperCase()] || '').toUpperCase(); if (!/^[A-Z]{3}$/.test(ccy)) continue;
      const actual = fmtNum(e.actual, e.unit, e.scale); if (actual === undefined) continue;
      out.push({ t, ccy, title: String(e.title || e.indicator || ''), actual, forecast: fmtNum(e.forecast, e.unit, e.scale), previous: fmtNum(e.previous, e.unit, e.scale) });
    }
    return out;
  }
  // Dopasowanie wyniku do wydarzenia: ta sama waluta, czas ±5 min, potem najwięcej wspólnych słów w nazwie.
  const SYN = [[/non[- ]?farm (employment change|payrolls?)|\bnfp\b/g, 'nonfarm payrolls'], [/\bcpi\b/g, 'consumer price index'], [/\bppi\b/g, 'producer price index'],
    [/\bgdp\b/g, 'gross domestic product'], [/\bpmi\b/g, 'purchasing managers index'], [/\bm\/m\b|\bmom\b/g, 'mom'], [/\by\/y\b|\byoy\b/g, 'yoy'],
    [/\bq\/q\b|\bqoq\b/g, 'qoq'], [/cash rate|official bank rate|main refinancing rate|overnight rate|federal funds rate|policy rate|interest rate decision|rate decision/g, 'interest rate'],
    [/unemployment claims|jobless claims/g, 'jobless claims'], [/employment change/g, 'employment change'], [/average (hourly )?earnings/g, 'average earnings']];
  const STOP = /^(the|of|and|s|a|rate|index|change|prelim|flash|final|sa|nsa)$/;
  function words(title) {
    let s = String(title || '').toLowerCase(); for (const [re, to] of SYN) s = s.replace(re, ' ' + to + ' ');
    return new Set(s.replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !STOP.test(w)));
  }
  function matchScore(a, b) {
    const A = words(a), B = words(b); let n = 0; for (const w of A) if (B.has(w)) n++;
    const per = ['mom', 'yoy', 'qoq'], pa = per.filter(w => A.has(w)), pb = per.filter(w => B.has(w));
    if (pa.length && pb.length && !pa.some(w => pb.includes(w))) return 0; // m/m ≠ r/r
    return n;
  }
  function mergeActuals(events, actuals) {
    let n = 0;
    for (const e of events || []) {
      if (e.actual !== undefined) continue;
      const near = (actuals || []).filter(a => a.ccy === e.ccy && Math.abs(a.t - e.t) <= 5 * 60e3);
      let best = null, bs = 0;
      for (const a of near) { const s = matchScore(e.title, a.title); if (s > bs) { bs = s; best = a; } }
      if (!best) continue;
      e.actual = best.actual; if (e.forecast === undefined && best.forecast !== undefined) e.forecast = best.forecast; if (e.previous === undefined && best.previous !== undefined) e.previous = best.previous;
      n++;
    }
    return n;
  }
  // Porównanie wyniku z prognozą: 1 powyżej, -1 poniżej, 0 równo, null gdy nie da się porównać (to NIE ocena „dobrze/źle” — zależy od wskaźnika).
  function vsForecast(e) {
    const num = s => { const m = String(s == null ? '' : s).replace(',', '.').match(/-?\d+(\.\d+)?/); if (!m) return NaN; const k = /[kK]/.test(s) ? 1e3 : /M/.test(s) ? 1e6 : /B/.test(s) ? 1e9 : /T/.test(s) ? 1e12 : 1; return +m[0] * k; };
    const a = num(e && e.actual), f = num(e && e.forecast);
    if (!isFinite(a) || !isFinite(f)) return null;
    return Math.abs(a - f) < 1e-9 ? 0 : a > f ? 1 : -1;
  }
  // Zapasowa reguła, gdy kalendarz jest niedostępny (np. backtest na starszej historii): NFP — pierwszy piątek miesiąca, 8:30 NY.
  // To przybliżenie: w niektórych miesiącach publikacja wypada w innym terminie.
  function nfpRule(t0, t1) {
    const out = []; const d0 = new Date(t0 - 40 * 86400e3);
    for (let y = d0.getUTCFullYear(), m = d0.getUTCMonth(); Date.UTC(y, m, 1) < t1 + 40 * 86400e3; m++) {
      if (m > 11) { m = 0; y++; }
      let d = 1; while (new Date(Date.UTC(y, m, d, 12)).getUTCDay() !== 5) d++;
      if (m === 0 && d <= 2) d += 7; // 1–2 stycznia: publikacja zwykle tydzień później
      const t = at(NY, y, m, d, 8, 30); if (t >= t0 && t <= t1) out.push({ t, ccy: 'USD', title: 'Non-Farm Payrolls (NFP) · termin z reguły', impact: 'High', key: true, src: 'reguła' });
    }
    return out;
  }
  // waluty, których dane makro wyciszają instrument: para walutowa → obie waluty; metal/surowiec → waluta kwotowania; indeks → waluta indeksu
  const INDEX_CCY = { US500: 'USD', US30: 'USD', USTEC: 'USD', DE40: 'EUR', UK100: 'GBP', JP225: 'JPY' };
  const ccysOf = sym => { const [a, b] = String(sym).split('/'); if (!b) return [INDEX_CCY[a] || 'USD']; return [a, b].filter(c => !/^X(AU|AG|TI|BR|NG)$/.test(c)); };
  // Czy sygnał pary jest wyciszony w chwili t. Zwraca wydarzenie albo null.
  function mutedBy(sym, t, events, before = 15, after = 15) {
    const cs = ccysOf(sym);
    for (const e of events || []) if (cs.includes(e.ccy) && t >= e.t - before * 60e3 && t <= e.t + after * 60e3) return e;
    return null;
  }

  const MARKET = { NY, tzOffset, local, at, isOpen, nextOpen, nextClose, SESSIONS, sessionOpen, activeSessions, betweenSessions, sessionSpans, normalizeFeed, nfpRule, mutedBy, ccysOf,
    normalizeActuals, mergeActuals, matchScore, vsForecast, ACTUALS_URL,
    FEED_URL: 'https://nfs.faireconomy.media/ff_calendar_thisweek.json' };
  if (typeof module !== 'undefined' && module.exports) module.exports = MARKET; else root.MARKET = MARKET;
})(typeof window !== 'undefined' ? window : globalThis);
