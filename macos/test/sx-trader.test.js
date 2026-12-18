'use strict';
const test = require('node:test'), assert = require('node:assert');
// Scalping M5 w handlu: połowa ryzyka dla 70–84 pkt, macierz wyjścia na zamkniętej świecy M5 (≥ 75 całość, 50–74 połowa + stop na wejście), bez trailingu ATR
const fs = require('fs'), os = require('os'), path = require('path');
const { createTrader } = require('../trader');
const NOW = Date.UTC(2026, 11, 16, 13, 30), M5 = 5 * 60e3;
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
const sxSig = (o = {}) => ({ id: 1, src: 'net', profile: 'sx', sx: true, grade: 'A+', verdict: 88, riskMult: 1, sym: 'EUR/USD', side: 'BUY', price: 1.10002, conf: 0.75,
  sl: 1.09952, tp: 1.10092, atr: 0.0005, live: true, passH4: true, trendH4: true, exp: NOW + 60 * 60e3, ...o });
const mk = B => { const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-sx-')), broker: B, now: () => B.clock.get(), confirm: async () => true }); T.setSettings({ enabled: true }); return T; };
const bar = (k, o = {}) => ({ t: Math.floor(NOW / M5) * M5 + k * M5, o: 1.1001, h: 1.1003, l: 1.0999, c: 1.1002, e21: 1.0998, vwap: 1.0995, atr: 0.0005, wickBuy: false, wickSell: false, stBuy: false, stSell: false, ...o });

test('scalping: 70–84 pkt = połowa ryzyka, bez trailingu ATR', async () => {
  const B = stub(), T = mk(B);
  assert.ok(Math.abs(T.size(sxSig({ riskMult: 0.5 })).riskAmt - 50) < 1); assert.ok(Math.abs(T.size(sxSig({ riskMult: 1 })).riskAmt - 100) < 1);
  const r = await T.onSignal(sxSig()); assert.ok(r.ok, JSON.stringify(r)); assert.ok(T._st().sx[7]); assert.strictEqual(T._st().trail[7], undefined);
});

test('scalping: zamknięcie świecy pod EMA21 → zamknięcie całości', async () => {
  const B = stub(), T = mk(B); await T.onSignal(sxSig()); const u = B.positions[0].units;
  await T.sxManage({ sym: 'EUR/USD', e: bar(0) }); assert.strictEqual(B.closes.length, 0);
  await T.sxManage({ sym: 'EUR/USD', e: bar(1, { c: 1.0997 }) }); assert.deepStrictEqual(B.closes, [[7, u]]);
  assert.ok(T.status().history.some(h => h.kind === 'wyjście' && /100%/.test(h.text)));
});

test('scalping: knot 45 + brak ruchu 25 = 70 → połowa i stop na wejście (raz); potem knot + Stochastic 75 → reszta', async () => {
  const B = stub(), T = mk(B); await T.onSignal(sxSig()); const u = B.positions[0].units;
  await T.sxManage({ sym: 'EUR/USD', e: bar(0, { h: 1.1006 }) });
  for (let k = 1; k <= 4; k++) await T.sxManage({ sym: 'EUR/USD', e: bar(k) });
  assert.strictEqual(B.closes.length, 0, 'sam brak ruchu (25) nic nie robi');
  await T.sxManage({ sym: 'EUR/USD', e: bar(4) }); assert.strictEqual(B.closes.length, 0, 'ta sama świeca drugi raz się nie liczy');
  await T.sxManage({ sym: 'EUR/USD', e: bar(5, { wickBuy: true }) });
  assert.deepStrictEqual(B.closes, [[7, u / 2]]); assert.deepStrictEqual(B.amends, [[7, 1.10002, 1.10092]]);
  await T.sxManage({ sym: 'EUR/USD', e: bar(6, { wickBuy: true }) }); assert.strictEqual(B.closes.length, 1, 'połowa tylko raz');
  await T.sxManage({ sym: 'EUR/USD', e: bar(7, { wickBuy: true, stBuy: true }) }); assert.deepStrictEqual(B.closes[1], [7, u / 2]); assert.strictEqual(B.positions.length, 0);
});

test('scalping: świeca sprzed wejścia i inna para są pomijane', async () => {
  const B = stub(), T = mk(B); await T.onSignal(sxSig());
  await T.sxManage({ sym: 'EUR/USD', e: bar(-2, { c: 1.09 }) }); await T.sxManage({ sym: 'GBP/USD', e: bar(1, { c: 1.09 }) }); assert.strictEqual(B.closes.length, 0);
});
