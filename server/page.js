// Logika strony bez okna: te same pliki co w aplikacji (shared/*.js, web/core.js, verdict.js, journal.js), uruchomione w osobnym
// kontekście vm. Panele, układ i nagłówek (layout.js, ticket.js, panels/*.js, app.js) są pominięte, bo tylko rysują.
// Most window.fx podaje proces serwera (server/core.js) — to samo, co w aplikacji robi preload-main.js.
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..');
// kolejność jak w web/build.sh (bez layout.js i ticket.js)
const FILES = ['shared/fx.js', 'shared/market.js', 'shared/strategies.js', 'shared/schedule.js', 'shared/trailing.js', 'shared/sltp.js', 'shared/backtest.js', 'shared/charttf.js',
  'web/core.js', 'web/verdict.js', 'web/journal.js'];

// localStorage strony zapisany w pliku (dziennik sygnałów, wybrana strategia, harmonogram)
function fileStorage(file) {
  let data = {}; try { data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  let t = null;
  const flush = () => { t = null; try { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 }); fs.renameSync(tmp, file); } catch {} };
  const later = () => { if (!t) t = setTimeout(flush, 2000); };
  return {
    getItem: k => Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null,
    setItem: (k, v) => { data[k] = String(v); later(); },
    removeItem: k => { delete data[k]; later(); },
    flush: () => { clearTimeout(t); flush(); }
  };
}

// Odpowiednik części app.js, która łączy stronę z aplikacją (bez rysowania). Pola sygnału muszą być takie same jak w app.js
// (sprawdza to test server/test/headless.test.js).
const SHIM = `
;(() => {
  const fx = window.fx; let started = false;
  fx.onEvent(m => {
    if (!m) return;
    if (m.type === 'wallet') { SIM.W = m.data; SIM.emit('wallet', m.data); return; }
    if (m.type === 'sigres') return SIM.emit('sigres', m);
    if (m.type === 'trail') { if (typeof JOURNAL !== 'undefined') JOURNAL.trail = m.data; return; }
    if (m.type === 'trade' || m.type === 'orders' || m.type === 'update' || m.type === 'backtest') return;
    SIM.onFx(m);
    if ((m.type === 'bars' || m.type === 'status') && !started && SIM.conn.state === 'live') maybeLive();
  });
  fx.cmd('strategy', { id: SIM.strategy });
  SIM.on('strategy', id => fx.cmd('strategy', { id, by: SIM.strategyBy }));
  SIM.on('schedule', () => fx.cmd('schedule', { on: SIM.sched.on }));
  SIM.on('signal', s => fx.signal({ id: s.id, strat: s.strat, stratName: s.stratName, exp: s.exp, costly: s.costly, costShare: s.costShare, sym: s.sym, side: s.side, price: s.price, bid: s.bid, ask: s.ask, conf: s.conf, score: s.score, sl: s.sl, tp: s.tp, slPips: s.slPips, tpPips: s.tpPips,
      atr: s.atr, pa: s.pa, dt: s.dt, riskMult: s.riskMult, trendH4: s.trendH4, passH4: s.passH4, muted: s.muted, closed: s.closed, live: s.live, ts: s.ts, decision: VERD.by[s.sym] ? VERD.by[s.sym].decision : null, verdict: VERD.by[s.sym] && VERD.by[s.sym].dir === (s.side === 'BUY' ? 1 : -1) ? VERD.by[s.sym].verdict : VERD.by[s.sym] ? Math.min(50, 100 - VERD.by[s.sym].verdict) : null, reasons: s.reasons.map(r => r.name), strengths: VERD.strengths() }));
  SIM.on('net-signal', s => fx.signal({ ...s, time: undefined, strengths: VERD.strengths() }));
  SIM.on('pa-manage', m => { if (SIM.mode === 'live') fx.cmd('pa-manage', m); });
  SIM.on('sx-manage', m => { if (SIM.mode === 'live') fx.cmd('sx-manage', m); });
  SIM.on('dt-manage', m => { if (SIM.mode === 'live') fx.cmd('dt-manage', m); });
  function maybeLive() {
    if (started || !SIM.assets.every(a => a.extra || (a.bars.length > 60 && a.h4.length > 0))) return;
    started = true; SIM.startLive(); fx.cmd('live', { strategy: SIM.strategy });
  }
  SIM.schedTick();
  fx.cmd('hello').then(st => { if (st) SIM.onFx({ type: 'status', ...st }); });
  window.SG_STRATEGY = (id, by) => SIM.setStrategy(id, by);
  window.SG_SCHEDULE = on => SIM.setSchedule(on);
  window.SG_STATE = () => ({ mode: SIM.mode, strategy: SIM.strategy, schedule: SIM.sched.on, next: SIM.sched.slot && SIM.sched.slot.next ? { id: SIM.sched.slot.next.id, t: SIM.sched.slot.next.t } : null,
    stats: { ...SIM.stats }, assets: SIM.assets.map(a => ({ sym: a.sym, bid: a.bid, ask: a.ask, spread: a.spread, open: a.open, muted: a.muted ? a.muted.title : null, verdict: VERD.by[a.sym] ? VERD.by[a.sym].verdict : null, decision: VERD.by[a.sym] ? VERD.by[a.sym].decision : null, dir: VERD.by[a.sym] ? VERD.by[a.sym].dir : 0 })),
    journal: { n: JOURNAL.data && JOURNAL.data.entries ? JOURNAL.data.entries.length : 0 } });
})();
`;

// bridge: { cmd(name, args) → Promise, signal(sig), history(sym, tf, from, to) → Promise }
// Zwraca { emit(m) — zdarzenie do strony, call(js) — wywołanie w stronie, storage }
function loadPage({ dir, extras = [], bridge, log = () => {} }) {
  const storage = fileStorage(path.join(dir, 'strona.json'));
  const handlers = [];
  const clone = x => x == null ? x : JSON.parse(JSON.stringify(x)); // jak IPC: kopia danych, bez wspólnych obiektów
  const ctx = {
    console: { log: (...a) => log('[strona]', ...a), info: (...a) => log('[strona]', ...a), warn: (...a) => log('[strona] uwaga:', ...a), error: (...a) => log('[strona] błąd:', ...a) },
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, performance,
    localStorage: storage,
    location: { search: extras.length ? '?x=' + encodeURIComponent(extras.join(',')) : '', hash: '#ctrader' },
    fx: {
      onEvent: fn => { handlers.push(fn); },
      cmd: (name, args) => Promise.resolve().then(() => bridge.cmd(String(name), clone(args))).then(clone),
      signal: sig => { Promise.resolve().then(() => bridge.signal(clone(sig))).catch(e => log('sygnał', e.message)); },
      history: (sym, tf, from, to) => Promise.resolve().then(() => bridge.history(String(sym), String(tf), Number(from), Number(to))).then(clone)
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx, { name: 'Signal Grid FX (strona)' });
  const src = FILES.map(f => `// ===== ${f} =====\n` + fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n') + SHIM;
  vm.runInContext(src, ctx, { filename: 'strona.js' });
  return {
    emit: m => { const c = clone(m); for (const f of handlers) { try { f(c); } catch (e) { log('strona', e.message); } } },
    call: (fn, ...args) => { const f = ctx[fn]; return typeof f === 'function' ? clone(f(...args.map(clone))) : null; },
    storage
  };
}

module.exports = { loadPage, SHIM, FILES };
