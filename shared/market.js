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
      out.push({ t, ccy, title: String(e.title || '').slice(0, 80), impact: 'High', key: KEY_WORDS.test(e.title || ''), src });
    }
    return out.sort((a, b) => a.t - b.t);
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

  const MARKET = { NY, tzOffset, local, at, isOpen, nextOpen, nextClose, SESSIONS, sessionOpen, activeSessions, sessionSpans, normalizeFeed, nfpRule, mutedBy, ccysOf,
    FEED_URL: 'https://nfs.faireconomy.media/ff_calendar_thisweek.json' };
  if (typeof module !== 'undefined' && module.exports) module.exports = MARKET; else root.MARKET = MARKET;
})(typeof window !== 'undefined' ? window : globalThis);
