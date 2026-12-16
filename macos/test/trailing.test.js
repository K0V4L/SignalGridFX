// Trailing stop: reguła (break-even po 1 × SL, potem 1,5 × ATR za ceną), backtest, dziennik próbnych transakcji i handel (zmiana SL u brokera).
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const TRAIL = require('../shared/trailing.js');
const BT = require('../shared/backtest.js');
globalThis.FX = require('../shared/fx.js');
const { JOURNAL: J } = require('../../web/journal.js');
const { createTrader } = require('../trader');
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);

test('reguła: break-even po 1 × SL, potem 1,5 × ATR za ceną, nigdy wstecz (KUP i SPRZEDAJ)', () => {
  const c = TRAIL.cfg();
  assert.deepStrictEqual(c, { on: true, beR: 1, atrK: 1.5 });
  // KUP z 1.1000, SL 15 pips (1.0985), ATR 10 pips
  const T = TRAIL.init({ side: 'BUY', entry: 1.1, sl: 1.0985, atr: 0.001 });
  assert.strictEqual(TRAIL.update(T, 1.1014, c), false); near(T.stop, 1.0985); assert.strictEqual(T.be, false);
  assert.strictEqual(TRAIL.update(T, 1.1015, c), true); assert.strictEqual(T.be, true);
  near(T.stop, 1.1);                                   // 1.1015 − 0.0015 = 1.1000 = wejście
  TRAIL.update(T, 1.1040, c); near(T.stop, 1.1025);    // 1.1040 − 1,5 × 0.0010
  assert.strictEqual(TRAIL.update(T, 1.1010, c), false); near(T.stop, 1.1025, 1e-12); // cena wraca: stop stoi
  assert.ok(TRAIL.hit(T, 1.1025)); assert.ok(!TRAIL.hit(T, 1.1026)); assert.strictEqual(TRAIL.result(T), 'TS');
  // SPRZEDAJ
  const S = TRAIL.init({ side: 'SELL', entry: 150, sl: 150.3, atr: 0.2 });
  TRAIL.update(S, 149.71, c); assert.strictEqual(S.be, false);
  TRAIL.update(S, 149.7, c); near(S.stop, 150); TRAIL.update(S, 149.2, c); near(S.stop, 149.5); TRAIL.update(S, 149.6, c); near(S.stop, 149.5);
  assert.ok(TRAIL.hit(S, 149.5));
  // limity parametrów
  assert.deepStrictEqual(TRAIL.cfg({ on: 0, beR: 99, atrK: 0 }), { on: false, beR: 5, atrK: 0.5 });
});

test('backtest: wariant z trailingiem na tych samych sygnałach; stop przesuwany dopiero po świecy', () => {
  // dane syntetyczne: sprawdzamy niezmienniki wyników z trailingiem
  const to = Date.UTC(2026, 10, 30), from = to - 120 * 86400e3;
  const bars = BT.synthBars('EUR/USD', 'M15', from, to, 7), h4 = BT.synthBars('EUR/USD', 'H4', from - 80 * 86400e3, to, 7);
  const r = BT.run({ sym: 'EUR/USD', tf: 'M15', bars, h4, from: from + 20 * 86400e3 });
  for (const k of BT.VARS) assert.ok(r[k] && Array.isArray(r.trades[k]), k);
  assert.ok(r.AT.ts > 0, 'są wyjścia na przesuniętym stopie');
  for (const t of r.trades.AT) {
    const d = t.side === 'BUY' ? 1 : -1;
    assert.ok((t.stop - t.sl) * d >= -1e-12, 'stop nigdy poniżej początkowego SL');
    if (t.res === 'TS') { assert.ok((t.exit - t.entry) * d >= -1e-12, 'wyjście TS nie gorsze niż wejście'); assert.ok(t.be); }
    if (t.res === 'SL') assert.ok(!t.be);
  }
  // pierwszy sygnał jest wspólny dla A i AT (te same reguły wejścia)
  assert.strictEqual(r.trades.A[0].t, r.trades.AT[0].t); assert.strictEqual(r.trades.A[0].entry, r.trades.AT[0].entry);
  // wyłączony trailing → brak wierszy z trailingiem w raportach
  const off = BT.run({ sym: 'EUR/USD', tf: 'M15', bars, h4, trail: { on: false } });
  assert.strictEqual(off.AT.all, 0); assert.deepStrictEqual(BT.varsOf(off), ['A', 'B']);
  assert.match(BT.summaryCsv([r], 'x'), /bez filtra \+ trailing/); assert.doesNotMatch(BT.summaryCsv([off], 'x'), /trailing,/);
  assert.match(BT.readme([r], { real: false }), /trailing/);
});

test('backtest: ostrożna kolejność w świecy (szczyt nie przesuwa stopu tej samej świecy)', () => {
  // w świecy najpierw sprawdzany jest stop z poprzednich świec, a dopiero potem stop przesuwa się o szczyt tej świecy
  const T = TRAIL.init({ side: 'BUY', entry: 1.1, sl: 1.0985, atr: 0.001 }), c = TRAIL.cfg();
  // świeca 1: h 1.1030, l 1.0990 → stop z poprzednich (1.0985) nietknięty, po świecy stop = 1.1030 − 0.0015 = 1.1015
  assert.ok(!TRAIL.hit(T, 1.099)); TRAIL.update(T, 1.103, c); near(T.stop, 1.1015);
  // świeca 2: l 1.1010 → wyjście na 1.1015 (TS)
  assert.ok(TRAIL.hit(T, 1.101));
});

const mem = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const jsig = (o = {}) => ({ sym: 'EUR/USD', side: 'BUY', price: 1.10002, bid: 1.1, ask: 1.10002, spread: 0.2, comm: 0.66, conf: 0.7, score: 0.5, atr: 0.001, live: true,
  sl: 1.09852, tp: 1.10452, slPips: 15, tpPips: 45, trendH4: true, passH4: true, muted: null, closed: false, tf: 'M15', ...o });

test('dziennik: równoległy wynik z trailingiem na tych samych sygnałach', () => {
  J.store = mem(); J.load(); J.clear(); J.trail = { ...TRAIL.DEF }; const now = Date.now();
  const e = J.record(jsig(), { now }); assert.ok(e.ts); assert.deepStrictEqual(e.tcfg, { beR: 1, atrK: 1.5 });
  J.mark('EUR/USD', 1.10152, 1.10154, now + 1000); assert.ok(e.ts.be); near(e.ts.stop, 1.10002, 1e-9);  // +15 pips → break-even
  J.mark('EUR/USD', 1.1040, 1.10402, now + 2000); near(e.ts.stop, 1.1025, 1e-9);
  J.mark('EUR/USD', 1.1025, 1.10252, now + 3000); assert.strictEqual(e.ts.st, 'TS'); assert.strictEqual(e.st, 'open', 'bez trailingu pozycja dalej otwarta');
  near(e.ts.pips, (1.1025 - 1.10002) / 0.0001 - 0.66, 1e-6);
  J.mark('EUR/USD', 1.0985, 1.09852, now + 4000); assert.strictEqual(e.st, 'SL');
  const a = J.stats('inA', 'grid'), t = J.stats('inA', 'grid', true);
  assert.strictEqual(a.sl, 1); assert.strictEqual(t.ts, 1); assert.ok(t.sum > 0 && a.sum < 0);
  assert.match(J.csv(), /trailing_wynik/);
  // rozliczenie po przerwie ze świec M1 (ostrożnie: stop przesuwany po świecy)
  const g = J.record(jsig({ sym: 'GBP/USD', price: 1.25, bid: 1.25, ask: 1.25002, sl: 1.2485, tp: 1.2545 }), { now });
  J.applyBars(g, [{ t: now, o: 1.25, h: 1.2530, l: 1.2490, c: 1.2520 }, { t: now + 60e3, o: 1.252, h: 1.2522, l: 1.2510, c: 1.2512 }]);
  assert.strictEqual(g.ts.st, 'TS'); near(g.ts.exitPx, 1.2515, 1e-9); assert.strictEqual(g.st, 'open');
  // trailing wyłączony → wpis bez wersji z trailingiem
  J.trail = { on: false, beR: 1, atrK: 1.5 }; const h = J.record(jsig({ sym: 'AUD/USD' }), { now }); assert.strictEqual(h.ts, undefined);
});

const NOW = Date.UTC(2026, 11, 15, 14, 0);
function stub() {
  const ls = {}; let t = NOW;
  const B = { account: { id: 1, login: 9, isLive: false }, ccy: 'USD', balance: 10000, positions: [], amends: [], orders: [],
    symbols: { 'EUR/USD': { id: 1, digits: 5, pip: 0.0001, minVolume: 100000, stepVolume: 100000, maxVolume: 1e10 } }, bySymId: { 1: 'EUR/USD' },
    quotes: { 'EUR/USD': { bid: 1.1, ask: 1.10002 } }, on(e, f) { (ls[e] = ls[e] || []).push(f); }, emit(e, d) { (ls[e] || []).forEach(f => f(d)); },
    connected: () => true, mids: () => ({ 'EUR/USD': 1.10001 }), reconcile: async () => B.positions,
    placeMarket: async x => { const price = 1.10002, p = { id: 77, sym: x.sym, side: x.side, units: x.units, price, sl: +(price - x.slDist).toFixed(5), tp: +(price + x.tpDist).toFixed(5), label: x.label }; B.positions.push(p); return p; },
    amendSLTP: async (id, sl, tp) => { if (B.fail) throw new Error('TRADING_BAD_STOPS'); B.amends.push([id, sl, tp]); },
    closePosition: async () => {}, clock: { get: () => t, add: ms => { t += ms; } } };
  return B;
}
const tick = async (B, T, bid) => { B.quotes['EUR/USD'] = { bid, ask: +(bid + 0.00002).toFixed(5) }; B.emit('tick', { sym: 'EUR/USD', bid, ask: bid + 0.00002 }); await new Promise(r => setImmediate(r)); };

test('handel: SL u brokera przesuwany przez AmendPositionSLTP (z TP), tylko w stronę zysku, najwyżej co 5 s', async () => {
  const B = stub(), T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-tr-')), broker: B, now: () => B.clock.get(), confirm: async () => true });
  T.setSettings({ enabled: true });
  const r = await T.onSignal({ id: 1, src: 'net', sym: 'EUR/USD', side: 'BUY', price: 1.10002, conf: 0.7, sl: 1.09852, tp: 1.10452, atr: 0.001, live: true, passH4: true, trendH4: true });
  assert.ok(r.ok); assert.ok(T._st().trail[77]);
  await tick(B, T, 1.1010); assert.strictEqual(B.amends.length, 0, 'zysk < 1 × SL');
  await tick(B, T, 1.10152); assert.deepStrictEqual(B.amends[0], [77, 1.10002, 1.10452], 'break-even z niezmienionym TP');
  assert.ok(T.status().history.some(h => h.kind === 'trailing'));
  B.clock.add(1000); await tick(B, T, 1.1030); assert.strictEqual(B.amends.length, 1, 'odstęp 5 s');
  B.clock.add(5000); await tick(B, T, 1.1031); assert.deepStrictEqual(B.amends[1], [77, 1.1016, 1.10452]);
  B.clock.add(6000); await tick(B, T, 1.1020); assert.strictEqual(B.amends.length, 2, 'cena wraca: stop się nie cofa');
  // wyłączenie: SL zostaje, bez nowych zmian
  T.setSettings({ trailOn: false }); B.clock.add(6000); await tick(B, T, 1.1100); assert.strictEqual(B.amends.length, 2);
  T.setSettings({ trailOn: true, trailAtr: 9 }); assert.strictEqual(T.status().settings.trailAtr, 5);
  // błąd brokera: wpis w historii, SL bez zmian, ponowienie po 30 s
  B.fail = true; B.clock.add(6000); await tick(B, T, 1.1200); assert.ok(T.status().history.some(h => h.kind === 'błąd' && /przesunąć stopu/.test(h.text)));
  B.fail = false; B.clock.add(10000); await tick(B, T, 1.1200); assert.strictEqual(B.amends.length, 2, 'po błędzie czeka 30 s');
  B.clock.add(25000); await tick(B, T, 1.1200); assert.strictEqual(B.amends.length, 3);
  // pozycja zamknięta → stan trailingu sprzątany
  B.positions = []; await T.expire(); assert.deepStrictEqual(T._st().trail, {});
});

test('wykres: ręczne przesunięcie SL wyłącza trailing tej pozycji, TP z wykresu go nie rusza', async () => {
  const B = stub(), T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-tr-')), broker: B, now: () => B.clock.get(), confirm: async () => true });
  T.setSettings({ enabled: true });
  await T.onSignal({ id: 1, src: 'net', sym: 'EUR/USD', side: 'BUY', price: 1.10002, conf: 0.7, sl: 1.09852, tp: 1.10452, atr: 0.001, live: true, passH4: true, trendH4: true });
  assert.ok(T.trailActive(77));
  // TP z wykresu: SL bez zmian, trailing dalej działa
  let r = await T.amendManual(77, 1.09852, 1.106); assert.deepStrictEqual(r, { ok: true, paused: false });
  assert.deepStrictEqual(B.amends.at(-1), [77, 1.09852, 1.106]); assert.ok(T.trailActive(77));
  // SL z wykresu (luźniej niż trailing by chciał): trailing wyłączony, kolejne ticki nie cofają ustawienia
  r = await T.amendManual(77, 1.0975, 1.106); assert.deepStrictEqual(r, { ok: true, paused: true });
  assert.ok(!T.trailActive(77)); const n = B.amends.length;
  B.clock.add(6000); await tick(B, T, 1.1040); B.clock.add(6000); await tick(B, T, 1.1050);
  assert.strictEqual(B.amends.length, n, 'trailing nie wysyła nowych SL');
  assert.ok(T.status().history.some(h => h.kind === 'ręcznie' && /Trailing stop tej pozycji wyłączony/.test(h.text)));
  assert.strictEqual(T.status().positions[0].trail.manual, true);
  // pozycja otwarta ręcznie (bez etykiety aplikacji) też da się zmienić
  B.positions.push({ id: 88, sym: 'EUR/USD', side: 'SELL', units: 1000, price: 1.1, sl: 1.102, tp: null, label: '' });
  r = await T.amendManual(88, 1.1015, null); assert.ok(r.ok); assert.deepStrictEqual(B.amends.at(-1), [88, 1.1015, undefined]);
  await assert.rejects(T.amendManual(99, 1, 2), /już nie ma/);
});
