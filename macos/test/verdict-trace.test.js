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
