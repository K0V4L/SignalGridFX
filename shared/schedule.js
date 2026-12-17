/* ===== HARMONOGRAM STRATEGII: automatyczne przełączanie wg pory dnia =====
   Prośba użytkownika (15.12.2026):
     07:55 czasu Londynu → London breakout (tuż przed otwarciem sesji londyńskiej 08:00, okno wybicia 08:00–11:00;
       prośba użytkownika 17.12.2026: start razem z sesją Londynu, wcześniej 06:55 i okno 07–10),
     11:05 czasu Londynu → Scalping M1 (od 16.12.2026 nowy scalping),
     17:00 czasu Nowego Jorku (zamknięcie sesji NY, koniec dnia handlowego FX) → Swing H4.
   Godziny liczone w lokalnym czasie miasta, więc same uwzględniają czas letni/zimowy (w Polsce zwykle 8:55, 12:05 i 23:00).
   Przełączenia 07:55 i 11:05 tylko w dni robocze Londynu; zamknięcie NY tylko od poniedziałku do piątku czasu NY.
   Od piątkowego zamknięcia do poniedziałku 07:55 działa więc Swing H4.
   Ręczny wybór strategii przy włączonym harmonogramie obowiązuje do najbliższego przełączenia.
   Otwarte pozycje przy przełączeniu zostają z własnym SL, TP i wyjściem po czasie (nic nie jest zamykane).
   Wyjątek: pozycje ze scalpingu (Scalping M1 i sieć w profilu scalpingu) zamykane są o 16:55 czasu Nowego Jorku,
   5 min przed zamknięciem sesji NY; od 16:55 do 17:00 NY scalping nie otwiera nowych pozycji. Tak samo pozycje Daytradingu (bez pozycji na noc).
   Daytrading i Price Action nie są w harmonogramie — wybiera się je ręcznie. */
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const MARKET = isNode ? require('./market.js') : root.MARKET;
  const LON = 'Europe/London', NY = 'America/New_York';

  const STEPS = [
    { id: 'london', tz: LON, h: 7, m: 55, label: '07:55 Londyn' },
    { id: 'sx', tz: LON, h: 11, m: 5, label: '11:05 Londyn' },
    { id: 'grid', tz: NY, h: 17, m: 0, label: 'zamknięcie NY (17:00 Nowy Jork)' }
  ];

  // przełączenia (ms UTC) z dni wokół chwili t, posortowane
  function events(t) {
    const out = [];
    for (let k = -4; k <= 4; k++) {
      for (const s of STEPS) {
        const L = MARKET.local(s.tz, t + k * 86400e3);
        if (L.dow === 0 || L.dow === 6) continue;                 // tylko dni robocze w strefie przełączenia
        const at = MARKET.at(s.tz, L.y, L.m, L.d, s.h, s.m);
        if (!out.some(e => e.t === at)) out.push({ t: at, id: s.id, step: s });
      }
    }
    return out.sort((a, b) => a.t - b.t);
  }
  // aktywny przedział harmonogramu w chwili t: { id, from (ostatnie przełączenie), next: { id, t } }
  function slotAt(t) {
    const ev = events(t); let cur = null, nxt = null;
    for (const e of ev) { if (e.t <= t) cur = e; else { nxt = e; break; } }
    return { id: cur.id, from: cur.t, step: cur.step, next: nxt ? { id: nxt.id, t: nxt.t, step: nxt.step } : null };
  }

  // Scalping: wszystkie pozycje zamykane 5 min przed zamknięciem sesji NY (prośba użytkownika 15.12.2026) — 16:55 czasu Nowego Jorku.
  const SCALP_CUT = { h: 16, m: 55 }, NY_CLOSE = 17 * 60;
  // najbliższe odcięcie scalpingu (ms UTC) od chwili t; między 16:55 a 17:00 NY = to bieżące (już minione)
  function scalpCutoff(t) {
    const L = MARKET.local(NY, t), c = MARKET.at(NY, L.y, L.m, L.d, SCALP_CUT.h, SCALP_CUT.m);
    if (L.min < NY_CLOSE) return c;
    const N = MARKET.local(NY, t + 86400e3); return MARKET.at(NY, N.y, N.m, N.d, SCALP_CUT.h, SCALP_CUT.m);
  }
  const inScalpCutoff = t => { const L = MARKET.local(NY, t); return L.min >= SCALP_CUT.h * 60 + SCALP_CUT.m && L.min < NY_CLOSE; };
  const isScalp = sig => !!sig && (sig.profile === 'sx' || sig.profile === 'scalp' || sig.strat === 'sx' || sig.strat === 'scalp' || sig.strat === 'scalp2');

  // Daytrading (16.12.2026): też bez pozycji na noc — ta sama godzina odcięcia 16:55 NY i ta sama przerwa w nowych wejściach do 17:00
  const isDay = sig => !!sig && (sig.profile === 'dt' || sig.strat === 'dt');
  const isIntraday = sig => isScalp(sig) || isDay(sig);
  const SCHED = { STEPS, slotAt, events, scalpCutoff, inScalpCutoff, isScalp, isDay, isIntraday };
  if (isNode) module.exports = SCHED; else root.SCHED = SCHED;
})(typeof window !== 'undefined' ? window : globalThis);
