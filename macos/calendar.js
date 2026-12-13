// Kalendarz danych makro: publiczny tygodniowy kalendarz Forex Factory (JSON), odświeżany co godzinę i zapisywany na dysku,
// żeby wyciszanie działało też chwilę bez internetu. Bierzemy tylko wydarzenia o dużym wpływie (High).
// Gdy kalendarz jest niedostępny, zostaje przybliżony termin NFP z reguły (pierwszy piątek miesiąca, 8:30 NY).
'use strict';
const fs = require('fs'), path = require('path');
const MARKET = require('./shared/market.js');

function createCalendar({ dir, fetchImpl = (...a) => fetch(...a), onChange = () => {}, now = () => Date.now(), log = () => {} }) {
  const file = path.join(dir, 'kalendarz.json');
  let cache = { events: [], updated: 0, error: null };
  try { cache = { ...cache, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const C = {
    get() {
      const t = now(), ev = cache.events.filter(e => e.t > t - 14 * 86400e3);
      const rule = MARKET.nfpRule(t - 7 * 86400e3, t + 40 * 86400e3).filter(r => !ev.some(e => e.ccy === 'USD' && Math.abs(e.t - r.t) < 3 * 86400e3 && e.key));
      const fresh = cache.updated && t - cache.updated < 8 * 86400e3;
      return { events: [...(fresh ? ev : []), ...rule].sort((a, b) => a.t - b.t), src: fresh ? 'Forex Factory (tydzień)' + (cache.error ? ' · ostatnie odświeżenie nieudane' : '') : 'reguła NFP (kalendarz niedostępny)', updated: fresh ? cache.updated : 0 };
    },
    async refresh() {
      try {
        const r = await fetchImpl(MARKET.FEED_URL, { headers: { 'User-Agent': 'SignalGridFX', Accept: 'application/json' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const ev = MARKET.normalizeFeed(await r.json(), 'Forex Factory');
        if (!ev.length) throw new Error('pusty kalendarz');
        const keep = cache.events.filter(e => e.t < ev[0].t - 3600e3 && e.t > now() - 30 * 86400e3);
        cache = { events: [...keep, ...ev], updated: now(), error: null };
      } catch (e) { cache.error = e.message; log('kalendarz', e.message); }
      try { fs.writeFileSync(file, JSON.stringify(cache)); } catch {}
      onChange(C.get());
      return C.get();
    },
    start() { C.refresh(); return setInterval(() => C.refresh(), 3600e3); }
  };
  return C;
}
module.exports = { createCalendar };
