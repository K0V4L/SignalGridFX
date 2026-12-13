// Dziennik sygnałów (web/journal.js): próbne transakcje KUP i SPRZEDAJ w pipsach, warianty, rozliczenie, CSV.
'use strict';
const test = require('node:test'), assert = require('node:assert');
globalThis.FX = require('../shared/fx.js');
const { JOURNAL: J } = require('../../web/journal.js');
const mem = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const sig = (o = {}) => ({ sym: 'EUR/USD', side: 'BUY', price: 1.10002, bid: 1.1, ask: 1.10002, spread: 0.2, comm: 0.66, conf: 0.7, score: 0.5, atr: 0.001, live: true,
  sl: 1.09852, tp: 1.10452, slPips: 15, tpPips: 45, trendH4: true, passH4: true, muted: null, closed: false, tf: 'M15', ...o });

test('zapis tylko prawdziwych, niewyciszonych sygnałów; jedna otwarta pozycja na parę i wariant', () => {
  J.store = mem(); J.load(); J.clear();
  assert.strictEqual(J.record(sig({ live: false })), null, 'symulacja');
  assert.strictEqual(J.record(sig({ muted: 'NFP (USD)' })), null, 'wyciszony');
  assert.strictEqual(J.record(sig({ closed: true })), null, 'zamknięty rynek');
  const e = J.record(sig()); assert.ok(e.inA && e.inB);
  assert.strictEqual(J.record(sig()), null, 'para ma już otwartą pozycję w obu wariantach');
  const s2 = J.record(sig({ sym: 'GBP/USD', side: 'SELL', price: 1.25, bid: 1.25, ask: 1.25003, sl: 1.2515, tp: 1.2455, passH4: false, trendH4: true }));
  assert.ok(s2.inA && !s2.inB, 'SPRZEDAJ przeciw H4 tylko w wariancie bez filtra');
});

test('rozliczenie: KUP na bid, SPRZEDAJ na ask, wynik w pipsach netto', () => {
  J.store = mem(); J.load(); J.clear(); const now = Date.now();
  const b = J.record(sig(), { now }), s = J.record(sig({ sym: 'USD/JPY', side: 'SELL', price: 150.0, bid: 150.0, ask: 150.003, sl: 150.3, tp: 149.1, comm: 0.9, slPips: 30, tpPips: 90 }), { now });
  J.mark('EUR/USD', 1.1045, 1.10452, now + 1000); assert.strictEqual(b.st, 'open', 'bid jeszcze pod TP');
  J.mark('EUR/USD', 1.10452, 1.10454, now + 2000); assert.strictEqual(b.st, 'TP'); assert.ok(Math.abs(b.pips - (45 - 0.66)) < 0.01);
  J.mark('USD/JPY', 150.297, 150.300, now + 3000); assert.strictEqual(s.st, 'SL', 'ask dotknął SL'); assert.ok(Math.abs(s.pips - (-30 - 0.9)) < 0.01);
  const A = J.stats('inA'); assert.strictEqual(A.n, 2); assert.strictEqual(A.tp, 1); assert.strictEqual(J.verdict(A).k, 'wait');
  assert.ok(A.be > 0.2 && A.be < 0.5);
});

test('ocena przewagi po 30 rozliczonych i CSV', () => {
  J.store = mem(); J.load(); J.clear(); let t = Date.now();
  for (let i = 0; i < 40; i++) { const e = J.record(sig(), { now: t }); J.mark('EUR/USD', i % 2 ? 1.1046 : 1.0985, 1.1047, t + 1000); assert.notStrictEqual(e.st, 'open'); t += 5000; }
  const A = J.stats('inA'); assert.strictEqual(A.n, 40); assert.strictEqual(A.tp, 20); assert.strictEqual(J.verdict(A).k, 'up', 'trafność 50% przy progu ok. 26%');
  const csv = J.csv().trim().split('\n'); assert.strictEqual(csv.length, 41); assert.ok(csv[0].includes('wynik_pips_netto')); assert.ok(csv[1].includes('KUP'));
});

test('po przerwie: rozliczenie ze świec M1 (SL przed TP w tej samej świecy)', async () => {
  J.store = mem(); J.load(); J.clear(); const t0 = Date.now() - 3600e3;
  const e = J.record(sig(), { now: t0 });
  const bars = [{ t: t0 + 60e3, o: 1.1, h: 1.1003, l: 1.0999, c: 1.1001 }, { t: t0 + 120e3, o: 1.1, h: 1.1050, l: 1.0980, c: 1.1 }];
  await J.catchUp(async () => bars, Date.now());
  assert.strictEqual(e.st, 'SL'); assert.strictEqual(e.exitT, t0 + 180e3);
});
