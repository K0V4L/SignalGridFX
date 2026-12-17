// Kalendarz danych makro: publiczny tygodniowy kalendarz Forex Factory (JSON), odświeżany co godzinę i zapisywany na dysku,
// żeby wyciszanie działało też chwilę bez internetu. Bierzemy tylko wydarzenia o dużym wpływie (High).
// Gdy kalendarz jest niedostępny, zostaje przybliżony termin NFP z reguły (pierwszy piątek miesiąca, 8:30 NY).
// Ogłoszone wyniki (FF JSON ich nie ma) dociągamy z publicznego kalendarza TradingView: co 2 min, gdy jakieś wydarzenie
// z ostatnich 3 h nie ma jeszcze wyniku, i przy każdym godzinnym odświeżeniu. Brak wyniku niczego nie blokuje.
'use strict';
const fs = require('fs'), path = require('path');
const MARKET = require('./shared/market.js');

function createCalendar({ dir, fetchImpl = (...a) => fetch(...a), onChange = () => {}, now = () => Date.now(), log = () => {} }) {
  const file = path.join(dir, 'kalendarz.json');
  let cache = { events: [], actuals: [], updated: 0, error: null, actualsAt: 0 };
  try { cache = { ...cache, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const timers = [], save = () => { try { fs.writeFileSync(file, JSON.stringify(cache)); } catch {} };
  const C = {
    get() {
      const t = now(), ev = cache.events.filter(e => e.t > t - 14 * 86400e3).map(e => ({ ...e }));
      MARKET.mergeActuals(ev, cache.actuals || []);
      const rule = MARKET.nfpRule(t - 7 * 86400e3, t + 40 * 86400e3).filter(r => !ev.some(e => e.ccy === 'USD' && Math.abs(e.t - r.t) < 3 * 86400e3 && e.key));
      const fresh = cache.updated && t - cache.updated < 8 * 86400e3;
      return { events: [...(fresh ? ev : []), ...rule].sort((a, b) => a.t - b.t), src: fresh ? 'Forex Factory (tydzień)' + (cache.error ? ' · ostatnie odświeżenie nieudane' : '') + (cache.actualsAt && !cache.actualsError ? ' · wyniki: TradingView' : cache.actualsError ? ' · wyniki chwilowo niedostępne' : '') : 'reguła NFP (kalendarz niedostępny)', updated: fresh ? cache.updated : 0 };
    },
    async refresh() {
      try {
        const r = await fetchImpl(MARKET.FEED_URL, { headers: { 'User-Agent': 'SignalGridFX', Accept: 'application/json' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const ev = MARKET.normalizeFeed(await r.json(), 'Forex Factory');
        if (!ev.length) throw new Error('pusty kalendarz');
        const keep = cache.events.filter(e => e.t < ev[0].t - 3600e3 && e.t > now() - 30 * 86400e3);
        cache = { ...cache, events: [...keep, ...ev], updated: now(), error: null };
      } catch (e) { cache.error = e.message; log('kalendarz', e.message); }
      await C.refreshActuals(8 * 86400e3, false);
      save();
      onChange(C.get());
      return C.get();
    },
    // Dociąga ogłoszone wyniki z okresu [teraz − back, teraz + 1 h]. Zwraca true, gdy pojawiło się coś nowego.
    async refreshActuals(back = 2 * 86400e3, emit = true) {
      const t = now();
      try {
        const r = await fetchImpl(MARKET.ACTUALS_URL(t - back, t + 3600e3), { headers: { 'User-Agent': 'SignalGridFX', Accept: 'application/json', Origin: 'https://www.tradingview.com', Referer: 'https://www.tradingview.com/' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const got = MARKET.normalizeActuals(await r.json());
        const key = a => a.ccy + '|' + a.t + '|' + a.title;
        const old = new Map((cache.actuals || []).filter(a => a.t > t - 30 * 86400e3).map(a => [key(a), a]));
        let fresh = 0; for (const a of got) { const k = key(a), o = old.get(k); if (!o || o.actual !== a.actual) fresh++; old.set(k, a); }
        cache.actuals = [...old.values()]; cache.actualsAt = t; cache.actualsError = null;
        if (fresh && emit) { save(); onChange(C.get()); }
        return fresh > 0;
      } catch (e) { cache.actualsError = e.message; log('kalendarz (wyniki)', e.message); return false; }
    },
    // Czy jest wydarzenie z ostatnich 3 h bez wyniku (wtedy pytamy częściej).
    waiting() { const t = now(); return C.get().events.some(e => e.src !== 'reguła' && e.t <= t && e.t > t - 3 * 3600e3 && e.actual === undefined); },
    start() {
      C.refresh();
      const a = setInterval(() => C.refresh(), 3600e3), b = setInterval(() => { if (C.waiting()) C.refreshActuals(); }, 120e3);
      timers.push(a, b); return a;
    },
    stop() { timers.splice(0).forEach(clearInterval); }
  };
  return C;
}
module.exports = { createCalendar };
