/* ===== INTERWAŁY WYKRESU: tylko do wyświetlania (sygnały i strategie liczą się dalej na swoich interwałach) =====
   base: interwał świec pobieranych z cTradera; n: ile świec bazowych składa się na jedną świecę wykresu.
   cTrader nie ma 3h ani 3D, więc 3h składamy z 3 świec H1, a 3D z 3 świec D1; 4h jest natywne.
   Świeca: {t (ms, otwarcie), o, h, l, c} — ceny bid.
   ema: okresy szybkiej i wolnej EMA rysowanych na wykresie, dobrane do interwału wg tabeli użytkownika
   (5m/15m 9/21, 30m 12/26, 1h–1W 20/50, 1M 12/24). 1m nie było w tabeli — przyjęte jak 5m (9/21).
*/
(function (root) {
  const H = 3600e3, D = 86400e3;
  const LIST = [
    { id: '1m', label: '1m', name: '1 min', base: 'M1', n: 1, ms: 60e3, ema: [9, 21] },
    { id: '5m', label: '5m', name: '5 min', base: 'M5', n: 1, ms: 5 * 60e3, ema: [9, 21] },
    { id: '15m', label: '15m', name: '15 min', base: 'M15', n: 1, ms: 15 * 60e3, ema: [9, 21] },
    { id: '30m', label: '30m', name: '30 min', base: 'M30', n: 1, ms: 30 * 60e3, ema: [12, 26] },
    { id: '1h', label: '1h', name: '1 godz.', base: 'H1', n: 1, ms: H, ema: [20, 50] },
    { id: '3h', label: '3h', name: '3 godz.', base: 'H1', n: 3, ms: 3 * H, ema: [20, 50] },
    { id: '4h', label: '4h', name: '4 godz.', base: 'H4', n: 1, ms: 4 * H, ema: [20, 50] },
    { id: '12h', label: '12h', name: '12 godz.', base: 'H12', n: 1, ms: 12 * H, ema: [20, 50] },
    { id: '1D', label: '1D', name: '1 dzień', base: 'D1', n: 1, ms: D, ema: [20, 50] },
    { id: '3D', label: '3D', name: '3 dni', base: 'D1', n: 3, ms: 3 * D, ema: [20, 50] },
    { id: '1W', label: '1W', name: '1 tydzień', base: 'W1', n: 1, ms: 7 * D, ema: [20, 50] },
    { id: '1M', label: '1M', name: '1 miesiąc', base: 'MN1', n: 1, ms: 30 * D, ema: [12, 24] } // ms miesiąca tylko orientacyjnie
  ];
  const BY = {}; for (const x of LIST) BY[x.id] = x;
  const BASE_MS = { M1: 60e3, M5: 5 * 60e3, M15: 15 * 60e3, M30: 30 * 60e3, H1: H, H4: 4 * H, H12: 12 * H, D1: D, W1: 7 * D, MN1: 30 * D };
  const DEFAULT = '15m', EARLIEST = Date.UTC(2000, 0, 1);

  // początek następnej świecy po świecy otwartej w t (miesiąc: kalendarzowo w UTC)
  function nextStart(id, t) {
    const x = BY[id]; if (!x) return t;
    if (x.base === 'MN1') { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()); }
    return t + x.ms;
  }
  // skleja świece bazowe w świece wykresu; kubełki liczone od przesunięcia pierwszej świecy w dobie (np. D1 brokera o 22:00 UTC)
  function aggregate(id, bars) {
    const x = BY[id]; if (!x || x.n === 1 || !bars || !bars.length) return (bars || []).slice();
    const bms = BASE_MS[x.base], off = ((bars[0].t % bms) + bms) % bms, out = [];
    let cur = null, key = null;
    for (const b of bars) {
      const k = Math.floor((b.t - off) / x.ms);
      if (k !== key) { if (cur) out.push(cur); key = k; cur = { t: k * x.ms + off, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 }; }
      else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v || 0; }
    }
    if (cur) out.push(cur);
    return out;
  }
  // dopisuje cenę bid z chwili t do ostatniej świecy albo otwiera nową (gdy t jest już za jej końcem)
  function applyTick(id, bars, bid, t) {
    if (!bars.length || !(bid > 0)) return bars;
    const last = bars[bars.length - 1];
    if (t < last.t) return bars;
    let end = nextStart(id, last.t);
    if (t < end) { last.h = Math.max(last.h, bid); last.l = Math.min(last.l, bid); last.c = bid; return bars; }
    let s = end; while (true) { const e2 = nextStart(id, s); if (t < e2) break; s = e2; }
    bars.push({ t: s, o: bid, h: bid, l: bid, c: bid, v: 0 });
    return bars;
  }
  // ile świec bazowych i jaki zakres czasu pobrać, żeby mieć `count` świec wykresu (z zapasem na weekendy)
  function range(id, count, now) {
    const x = BY[id]; const span = x.ms * count * (x.ms < BASE_MS.W1 ? 1.6 : 1.1) + 3 * x.ms;
    return { base: x.base, from: Math.max(EARLIEST, now - span), to: now }; // starszej historii brokerzy FX i tak nie mają
  }

  const emaFor = id => (BY[id] || BY[DEFAULT]).ema.slice();
  const CHART_TF = { LIST, emaFor, BY, DEFAULT, BASE_MS, aggregate, applyTick, nextStart, range };
  if (typeof module !== 'undefined' && module.exports) module.exports = CHART_TF; else root.CHART_TF = CHART_TF;
})(typeof window !== 'undefined' ? window : globalThis);
