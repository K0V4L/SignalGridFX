'use strict';
const test = require('node:test'), assert = require('node:assert');
// Daytrading w handlu (atrapa brokera): połowa ryzyka dla B, TP1 1,5R → 50% + stop na wejście, macierz wyjścia na M15, odcięcie 16:55 NY, bez trailingu ATR
const fs = require('fs'), os = require('os'), path = require('path');
const { createTrader } = require('../trader');
const NOW = Date.UTC(2026, 11, 16, 8, 16), M15 = 15 * 60e3;
function stub() {
  const ls = {}; let t = NOW;
  const B = { account: { id: 1, login: 9, isLive: false }, ccy: 'USD', balance: 10000, positions: [], amends: [], closes: [],
    symbols: { 'EUR/USD': { id: 1, digits: 5, pip: 0.0001, minVolume: 1000, stepVolume: 1000, maxVolume: 1e10 } }, bySymId: { 1: 'EUR/USD' },
    quotes: { 'EUR/USD': { bid: 1.1, ask: 1.10002 } }, on(e, f) { (ls[e] = ls[e] || []).push(f); }, emit(e, d) { (ls[e] || []).forEach(f => f(d)); },
    connected: () => true, mids: () => ({ 'EUR/USD': 1.10001 }), reconcile: async () => B.positions,
    placeMarket: async x => { const price = 1.10002, p = { id: 7, sym: x.sym, side: x.side, units: x.units, price, sl: +(price - x.slDist).toFixed(5), tp: +(price + x.tpDist).toFixed(5), label: x.label }; B.positions.push(p); return p; },
    amendSLTP: async (id, sl, tp) => { B.amends.push([id, sl, tp]); },
    closePosition: async (id, units) => { B.closes.push([id, units]); const p = B.positions.find(x => x.id === id); if (p) { p.units -= units; if (p.units <= 0) B.positions = B.positions.filter(x => x !== p); } },
    clock: { get: () => t, add: ms => { t += ms; } } };
  return B;
}
const dtSig = (o = {}) => ({ id: 1, src: 'net', profile: 'dt', verdict: 78, riskMult: 0.5, dt: { grade: 'B', score: 78, setup: 'brk', name: 'wybicie', tp1R: 1.5, mr: false },
  sym: 'EUR/USD', side: 'BUY', price: 1.10002, conf: 0.78, sl: 1.09902, tp: 1.10302, atr: 0.0008, live: true, passH4: true, trendH4: true, exp: NOW + 6 * 3600e3, ...o });
const mk = B => { const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-')), broker: B, now: () => B.clock.get(), confirm: async () => true }); T.setSettings({ enabled: true }); return T; };
const bar = (k, o = {}) => ({ t: Math.floor(NOW / M15) * M15 + k * M15, dur: M15, o: 1.1001, h: 1.1004, l: 1.0999, c: 1.1003, e20: 1.0998, e50: 1.0990, rsi: 60, rsiPrev: 58, revBuy: null, revSell: null, ...o });

test('daytrading: B = połowa ryzyka, A+ pełne; bez trailingu ATR; wyjście najpóźniej 16:55 NY (21:55 UTC zimą)', async () => {
  const B = stub(), T = mk(B);
  assert.ok(Math.abs(T.size(dtSig()).riskAmt - 50) < 1); assert.ok(Math.abs(T.size(dtSig({ riskMult: 1 })).riskAmt - 100) < 1);
  const r = await T.onSignal(dtSig({ exp: NOW + 20 * 3600e3 })); assert.ok(r.ok, JSON.stringify(r));
  assert.ok(T._st().dt[7]); assert.strictEqual(T._st().trail[7], undefined); assert.strictEqual(T._st().dt[7].tp1, 1.10152);
  assert.strictEqual(T._st().expiry[7], Date.UTC(2026, 11, 16, 21, 55)); assert.strictEqual(T._st().nyCut[7], true);
});

test('daytrading: TP1 (1,5R) → zamknięcie 50% i stop na wejście, tylko raz', async () => {
  const B = stub(), T = mk(B); await T.onSignal(dtSig()); const u = B.positions[0].units;
  B.emit('tick', { sym: 'EUR/USD', bid: 1.1010, ask: 1.10102 }); await new Promise(r => setImmediate(r)); assert.strictEqual(B.closes.length, 0);
  B.emit('tick', { sym: 'EUR/USD', bid: 1.10155, ask: 1.10157 }); await new Promise(r => setTimeout(r, 5));
  assert.deepStrictEqual(B.closes, [[7, u / 2]]); assert.deepStrictEqual(B.amends, [[7, 1.10002, 1.10302]]);
  B.emit('tick', { sym: 'EUR/USD', bid: 1.1017, ask: 1.10172 }); await new Promise(r => setTimeout(r, 5)); assert.strictEqual(B.closes.length, 1);
});

test('daytrading: macierz wyjścia na M15 — EMA50 + formacja odwrotu = 100 → całość; świeca sprzed wejścia pomijana', async () => {
  const B = stub(), T = mk(B); await T.onSignal(dtSig()); const u = B.positions[0].units;
  await T.dtManage({ sym: 'EUR/USD', e: bar(-2, { c: 1.098, revBuy: 'objęcie spadkowe' }) }); assert.strictEqual(B.closes.length, 0);
  await T.dtManage({ sym: 'EUR/USD', e: bar(1) }); assert.strictEqual(B.closes.length, 0);
  await T.dtManage({ sym: 'EUR/USD', e: bar(2, { c: 1.0985, revBuy: 'objęcie spadkowe' }) }); assert.deepStrictEqual(B.closes, [[7, u]]);
  assert.ok(T.status().history.some(h => h.kind === 'wyjście' && /daytrading/.test(h.text)));
});

test('daytrading: EMA20 30 + brak ruchu 25 = 55 → połowa + stop na wejście', async () => {
  const B = stub(), T = mk(B); await T.onSignal(dtSig()); const u = B.positions[0].units;
  await T.dtManage({ sym: 'EUR/USD', e: bar(0, { h: 1.1009 }) });
  for (let k = 1; k <= 7; k++) await T.dtManage({ sym: 'EUR/USD', e: bar(k) });
  assert.strictEqual(B.closes.length, 0);
  await T.dtManage({ sym: 'EUR/USD', e: bar(8, { c: 1.0995 }) }); assert.deepStrictEqual(B.closes, [[7, u / 2]]); assert.deepStrictEqual(B.amends, [[7, 1.10002, 1.10302]]);
});

test('daytrading: 16:55–17:00 NY nowych pozycji nie otwiera', async () => {
  const B = stub(); B.clock.add(Date.UTC(2026, 11, 16, 21, 56) - NOW); const T = mk(B);
  const r = await T.onSignal(dtSig({ exp: B.clock.get() + 3600e3 })); assert.ok(r.skip && /daytrading/.test(r.skip), JSON.stringify(r));
});
