'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const FX = require('../../shared/fx'), STRAT = require('../../shared/strategies'), MARKET = require('../../shared/market');
const source = name => fs.readFileSync(path.join(__dirname, '../../web', name), 'utf8');

test('London: nieudane wejście można ponowić, sukces blokuje kolejne, cel to 2R', () => {
  const listeners = {}, emitted = [];
  const range = { ok: true, atr: 0.001, mid: 1.1, h: 1.101, l: 1.099, w: 0.002, window: true, y: 2026, m: 12, d: 16, exitT: Date.now() + 3600000 };
  const a = { sym: 'EUR/USD', bid: 1.105, ask: NaN, mid: 1.105, atr: 0.001, pip: 0.0001, cost: { pip: 0.0001 },
    bars: [{ t: 1 }], spread: 0.1, score: 1, ind: Object.fromEntries(FX.INDICATORS.map(k => [k, 1])) };
  const S = { strategy: 'london', mode: 'sim', tf: 'M15', t: 1, assets: [a], events: [],
    asset: () => a, on(e, f) { (listeners[e] ||= []).push(f); },
    emit(e, value) { if (e === 'net-signal') emitted.push(value); for (const f of listeners[e] || []) f(value); } };
  const ctx = vm.createContext({ FX, STRAT: { ...STRAT, londonRange: () => range }, MARKET, SIM: S, clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)), gauss: () => 0 });
  const V = vm.runInContext(source('verdict.js') + '\nVERD', ctx);
  S.emit('tick', S);
  assert.equal(V.by[a.sym].decision, 'ALERT');
  assert.equal(V.by[a.sym].lonDay, undefined);
  assert.equal(emitted.length, 0);
  a.ask = 1.1051;
  const manual = V.manual(a.sym);
  assert.ok(manual.sig);
  assert.ok(Math.abs((manual.sig.tp - manual.sig.price) / (manual.sig.price - manual.sig.sl) - 2) < 1e-10);
  assert.equal(V.by[a.sym].lonDay, undefined);
  S.t++; S.emit('tick', S);
  assert.equal(emitted.length, 1);
  assert.ok(Math.abs((emitted[0].tp - emitted[0].price) / (emitted[0].price - emitted[0].sl) - 2) < 1e-10);
  assert.equal(V.by[a.sym].lonDay, 20261216);
  V.by[a.sym].armed = true; S.t++; S.emit('tick', S);
  assert.equal(emitted.length, 1);
  range.d++; S.t++; S.emit('tick', S);
  assert.equal(emitted.length, 2);
  assert.equal(V.by[a.sym].lonDay, 20261217);
});

test('ślad pokazuje macierz PA i jej weto zamiast oceny Swing', () => {
  const nodes = { '.now': {}, '.chips': { addEventListener() {} }, '.st': {} };
  let panel;
  const a = { sym: 'EUR/USD', color: '#fff' };
  const o = { inputs: { prof: 'pa' }, verdict: 75, decision: 'POMIŃ', grade: null,
    pa: { best: { name: 'Pin Bar', score: { pts: { struct: 30, level: 25, trig: 20, konf: 0, rr: 0 }, veto: ['R:R za małe'] } } } };
  const UI = { focus: a.sym, css() {}, esc: x => x, onFocus() {} };
  const SIM = { strategy: 'pa', strategyBy: '', asset: () => a, on() {} };
  const ctx = vm.createContext({ UI, SIM, FX, STRAT, VERD: { by: { [a.sym]: o } },
    Panels: { register(_, p) { panel = p; } }, document: { createElement: () => ({ querySelector: s => nodes[s] }) },
    clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)) });
  vm.runInContext(source('panels/trace.js'), ctx);
  panel.init({ appendChild() {} });
  assert.match(nodes['.now'].innerHTML, /macierz PA.*struktura.*30.*strefa.*25/);
  assert.match(nodes['.now'].innerHTML, /Pin Bar/);
  assert.match(nodes['.now'].innerHTML, /R:R za małe/);
  assert.doesNotMatch(nodes['.now'].innerHTML, /do progu/);
  o.inputs.prof = 'swing'; panel.frame(2000);
  assert.match(nodes['.now'].innerHTML, /czekam na ocenę macierzy Price Action/);
  o.inputs.prof = 'pa'; o.pa.best = null; o.verdict = 30; panel.frame(4000);
  assert.match(nodes['.now'].innerHTML, /formacja <b>brak/);
});

test('ślad Daytradingu pokazuje zgodność H1/H4, bez ogólnego filtra H4', () => {
  const nodes = { '.now': {}, '.chips': { addEventListener() {} }, '.st': {} }; let panel;
  const a = { sym: 'EUR/USD', color: '#fff', cost: { pip: 0.0001 }, pip: 0.0001, bars: [], h4: [] };
  const UI = { focus: a.sym, css() {}, esc: x => x, onFocus() {} };
  const SIM = { strategy: 'dt', tf: 'M15', asset: () => a, on() {} };
  const ctx = vm.createContext({ UI, SIM, FX, STRAT: { ...STRAT, dtState: () => null }, VERD: { by: {} },
    Panels: { register(_, p) { panel = p; } }, document: { createElement: () => ({ querySelector: s => nodes[s] }) },
    clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)) });
  vm.runInContext(source('panels/trace.js'), ctx); panel.init({ appendChild() {} });
  assert.match(nodes['.now'].innerHTML, /zgodność H1 i H4 w macierzy/);
  assert.doesNotMatch(nodes['.now'].innerHTML, /bez filtra H4/);
});

test('sieć Daytradingu nie zużywa lokalnego limitu na same alerty', () => {
  const listeners = {}, signals = [];
  const s = { d: 1, gates: [], veto: [], pts: { dir: 25, setup: 35, vol: 15, mom: 15, ses: 10 },
    txt: { dir: 'zgodny', setup: 'wybicie', vol: 'ok', mom: 'ok', ses: 'ok' }, setup: { id: 'brk', name: 'wybicie' },
    raw: 100, total: 100, atr: 0.001, slDist: 0.001, tpDist: 0.003, tp1: 0.0015, rr: 3, tpTxt: '3R' };
  const a = { sym: 'EUR/USD', bid: 1.1, ask: 1.10002, pip: 0.0001, cost: { pip: 0.0001 }, spread: 0.1, bars: [{ t: 1 }], h4: [], score: 1 };
  const S = { strategy: 'dt', mode: 'sim', tf: 'M15', t: 1, assets: [a], events: [], asset: () => a,
    on(e, f) { (listeners[e] ||= []).push(f); }, emit(e, value) { if (e === 'net-signal') signals.push(value); for (const f of listeners[e] || []) f(value); } };
  const ctx = vm.createContext({ FX, MARKET, SIM: S, STRAT: { ...STRAT, dtState: bars => ({ t: bars.at(-1).t, dur: 900000, s, exit: { c: 1.1 }, r1: x => x.toFixed(1) }) },
    clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)), gauss: () => 0 });
  vm.runInContext(source('verdict.js') + '\nVERD', ctx);
  for (let i = 0; i < 6; i++) { a.bars[0].t++; S.t++; S.emit('tick', S); }
  assert.equal(signals.length, 6);
  S.mode = 'live'; a.open = true; a.bars[0].t = Date.now() - 900000; S.events = [{ ccy: 'USD', title: 'CPI', t: Date.now() + 25 * 60000 }];
  S.t++; S.emit('tick', S); assert.equal(signals.length, 6);
  S.events[0].t = Date.now() + 31 * 60000; S.t++; S.emit('tick', S); assert.equal(signals.length, 7);
});

test('sygnał strategii Daytradingu w rendererze wycisza dane 25 minut przed publikacją', () => {
  const now = Date.now(), events = [{ ccy: 'USD', title: 'CPI', t: now + 25 * 60000 }], signals = [];
  const fakeFx = { ...FX, evaluate: () => null, trendH4: () => null };
  const fakeStrat = { ...STRAT, forTf: () => [STRAT.get('dt')], dtState: () => null,
    evaluateLast: () => ({ side: 'BUY', score: 0.8, atr: 0.001, slDist: 0.001, tpDist: 0.003, exp: now + 3600000, dt: { grade: 'B', tp1R: 1.5 }, riskMult: 0.5, reasons: [] }) };
  const ctx = vm.createContext({ FX: fakeFx, STRAT: fakeStrat, MARKET, SCHED: require('../../shared/schedule'), window: { fx: {} },
    location: { search: '' }, URLSearchParams, localStorage: { getItem: () => null, setItem() {} }, console });
  const S = vm.runInContext(source('core.js') + '\nSIM', ctx);
  S.mode = 'live'; S.strategy = 'dt'; S.events = events; S.on('signal', s => signals.push(s));
  const a = S.asset('EUR/USD'); a.bid = 1.1; a.ask = 1.10002; a.spread = 0.2;
  const bar = t => ({ t, o: 1.1, h: 1.101, l: 1.099, c: 1.1 });
  S.onFx({ type: 'bars', sym: a.sym, tf: 'M15', bars: [bar(now - 901000)] });
  S.onFx({ type: 'bars', sym: a.sym, tf: 'M15', bars: [bar(now - 900000)] });
  assert.equal(signals.length, 1); assert.match(signals[0].muted, /CPI/);
});

test('most aplikacji przekazuje metadane zarządzania i ryzyka sygnału strategii Daytradingu', () => {
  const listeners = {}, sent = [], elements = {};
  const elem = id => elements[id] ||= { style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, setAttribute() {} };
  const SIM = { strategy: 'dt', mode: 'live', sched: { on: false }, signals: [], conn: {}, assets: [],
    on(e, f) { (listeners[e] ||= []).push(f); }, schedTick() {} };
  const fx = { onEvent() {}, cmd: () => Promise.resolve(null), signal: s => sent.push(s) };
  const ctx = vm.createContext({ SIM, STRAT, FX, MARKET, window: { fx }, document: { getElementById: elem },
    UI: { esc: String, hhmm: () => '' }, VERD: { by: {}, strengths: () => ({}) }, Layout: { init() {} }, Panels: { start() {} },
    localStorage: { getItem: () => null }, location: { hash: '#ctrader' }, addEventListener() {},
    innerWidth: 1000, requestAnimationFrame() {}, setInterval() {}, setTimeout() {}, clearTimeout() {}, console });
  vm.runInContext(source('app.js'), ctx);
  const dt = { grade: 'B', tp1R: 1.5 };
  const sig = { id: 1, strat: 'dt', sym: 'EUR/USD', side: 'BUY', price: 1.1, reasons: [], dt, riskMult: 0.5 };
  for (const f of listeners.signal) f(sig);
  assert.equal(sent.length, 1); assert.equal(sent[0].dt, dt); assert.equal(sent[0].riskMult, 0.5);
});
