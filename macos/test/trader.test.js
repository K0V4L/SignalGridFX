// Handel: kolejność demo → potwierdzanie → automat, limity ryzyka, dźwigni, pozycji i dziennej straty, SL/TP u brokera, STOP.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createTrader } = require('../trader');

// czas: poniedziałek 15 grudnia 2026, 14:00 UTC (rynek otwarty)
const NOW = Date.UTC(2026, 11, 15, 14, 0);
function stubBroker(o = {}) {
  const ls = {};
  const B = {
    account: o.account || { id: 111, login: 9001, isLive: false }, ccy: 'USD', balance: o.balance || 10000, moneyDigits: 2, positions: [], orders: [], amends: [], closes: [],
    symbols: { 'EUR/USD': { id: 1, digits: 5, pip: 0.0001, minVolume: 100000, stepVolume: 100000, maxVolume: 1e10 }, 'USD/JPY': { id: 3, digits: 3, pip: 0.01, minVolume: 100000, stepVolume: 100000, maxVolume: 1e10 }, 'GBP/USD': { id: 2, digits: 5, pip: 0.0001, minVolume: 100000, stepVolume: 100000 }, 'AUD/USD': { id: 5, digits: 5, pip: 0.0001, minVolume: 100000, stepVolume: 100000 } },
    bySymId: { 1: 'EUR/USD', 3: 'USD/JPY', 2: 'GBP/USD', 5: 'AUD/USD' },
    quotes: { 'EUR/USD': { bid: 1.1, ask: 1.10002 }, 'USD/JPY': { bid: 150, ask: 150.002 }, 'GBP/USD': { bid: 1.25, ask: 1.25002 }, 'AUD/USD': { bid: 0.66, ask: 0.66002 } },
    on(e, f) { (ls[e] = ls[e] || []).push(f); }, emit(e, d) { (ls[e] || []).forEach(f => f(d)); },
    connected: () => true, mids() { const m = {}; for (const s in B.quotes) m[s] = (B.quotes[s].bid + B.quotes[s].ask) / 2; return m; },
    reconcile: async () => B.positions,
    placeMarket: async x => { B.orders.push(x); if (o.reject) throw new Error('Brak środków'); const price = B.quotes[x.sym][x.side === 'BUY' ? 'ask' : 'bid'], d = x.side === 'BUY' ? 1 : -1;
      const p = { id: 500 + B.orders.length, sym: x.sym, side: x.side, units: x.units, price, sl: o.noSLTP ? null : price - d * x.slDist, tp: o.noSLTP ? null : price + d * x.tpDist, label: x.label }; B.positions.push(p); return p; },
    amendSLTP: async (id, sl, tp) => { if (o.failAmend) throw new Error('Złe poziomy'); B.amends.push([id, sl, tp]); },
    closePosition: async (id, units) => { B.closes.push([id, units]); B.positions = B.positions.filter(p => p.id !== id); }
  };
  return B;
}
const sig = (o = {}) => ({ id: 1, sym: 'EUR/USD', side: 'BUY', price: 1.10002, bid: 1.1, ask: 1.10002, conf: 0.7, sl: 1.09852, tp: 1.10452, slPips: 15, tpPips: 45, live: true, passH4: true, trendH4: true, muted: null, closed: false, ...o });
const mk = (B, extra = {}) => createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-t-')), broker: B, now: () => NOW, confirm: async () => true, ...extra });

test('domyślnie wyłączony; po włączeniu tylko tryb z potwierdzeniem', async () => {
  const B = stubBroker(), T = mk(B);
  assert.strictEqual(T.status().settings.enabled, false);
  assert.deepStrictEqual(await T.onSignal(sig()), { skip: 'handel wyłączony' }); assert.strictEqual(B.orders.length, 0);
  assert.ok(T.setSettings({ enabled: true }).ok); assert.strictEqual(T.status().settings.exec, 'confirm');
  assert.ok(T.setSettings({ exec: 'auto' }).ok, 'na demo automat od razu');
});

test('demo: suwak „Handel automatyczny” włącza automat jednym krokiem; live nadal wymaga 5 potwierdzeń', async () => {
  const B = stubBroker(); let asked = 0; const T = mk(B, { confirm: async () => { asked++; return true; } });
  const r = T.setSettings({ enabled: true, exec: 'auto' });
  assert.ok(r.ok); assert.strictEqual(r.settings.exec, 'auto'); assert.strictEqual(T.status().gates.autoFree, true);
  assert.ok((await T.onSignal(sig())).ok); assert.strictEqual(asked, 0, 'bez okienka'); assert.strictEqual(B.orders.length, 1);
  const L = stubBroker({ account: { id: 222, login: 7001, isLive: true } }), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-t-'));
  fs.writeFileSync(path.join(dir, 'handel.json'), JSON.stringify({ counters: { demoClosed: 10, confirmed: { 222: 4 } } }));
  const T2 = createTrader({ dir, broker: L, now: () => NOW, confirm: async () => true });
  assert.match(T2.setSettings({ enabled: true, exec: 'auto' }).error, /5 potwierdzonych/); assert.strictEqual(T2.status().settings.exec, 'confirm');
});

test('wielkość pozycji z ryzyka % i odległości SL; dźwignia najwyżej 1:10', () => {
  const B = stubBroker(), T = mk(B);
  // 0,5% z 10 000 USD = 50 USD; SL 15 pips = 0,0015 → 33 333 jedn. → krok 1000 → 33 000
  const z = T.size(sig()); assert.strictEqual(z.units, 33000); assert.ok(Math.abs(z.riskAmt - 49.5) < 1e-6);
  // USD/JPY, konto USD: 1 jedn. ceny = 1 JPY = 1/150 USD; SL 30 pips = 0,30 JPY → 50 / (0,30/150) = 25 000
  assert.strictEqual(T.size(sig({ sym: 'USD/JPY', price: 150.002, sl: 149.702 })).units, 25000);
  // bardzo bliski SL → limit dźwigni 10 × 10 000 = 100 000 USD wartości
  T.setSettings({ riskPct: 2 });
  const big = T.size(sig({ sl: 1.09992 })); assert.ok(big.capped); assert.ok(big.notional <= 100000 + 1e-6, String(big.notional)); assert.ok(big.lev <= 10 + 1e-9);
  // ryzyko przycinane do 2%, dźwignia do 10
  T.setSettings({ riskPct: 9, maxLeverage: 50, maxOpen: 9 }); const s = T.status().settings; assert.deepStrictEqual([s.riskPct, s.maxLeverage, s.maxOpen], [2, 10, 3]);
});

test('zlecenie z potwierdzeniem: SL/TP u brokera, pominięcia z powodem', async () => {
  const B = stubBroker(); let asked = 0; const T = mk(B, { confirm: async () => { asked++; return true; } });
  T.setSettings({ enabled: true });
  assert.ok((await T.onSignal(sig({ live: false }))).skip.includes('symulacji'));
  assert.ok((await T.onSignal(sig({ muted: 'NFP (USD)' }))).skip.includes('wyciszony'));
  assert.ok((await T.onSignal(sig({ passH4: false, trendH4: false }))).skip.includes('H4'));
  assert.ok((await T.onSignal(sig({ conf: 0.4 }))).skip.includes('pewność'));
  assert.ok((await T.onSignal(sig({ price: 1.1006 }))).skip.includes('uciekła'));
  const r = await T.onSignal(sig()); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(asked, 1);
  const o = B.orders[0]; assert.ok(Math.abs(o.slDist - 0.0015) < 1e-12 && Math.abs(o.tpDist - 0.0045) < 1e-12); assert.strictEqual(o.label, 'SGFX');
  assert.ok((await T.onSignal(sig())).skip.includes('otwartą pozycję'));
  assert.strictEqual(T.status().gates.confirmedHere, 1);
});

test('maks. 3 pozycje i odmowa w weekend', async () => {
  const B = stubBroker(), T = mk(B); T.setSettings({ enabled: true });
  for (const s of ['EUR/USD', 'USD/JPY', 'GBP/USD']) { const q = B.quotes[s]; assert.ok((await T.onSignal(sig({ sym: s, price: q.ask, sl: q.ask - 15 * B.symbols[s].pip, tp: q.ask + 45 * B.symbols[s].pip }))).ok, s); }
  const q = B.quotes['AUD/USD']; assert.ok((await T.onSignal(sig({ sym: 'AUD/USD', price: q.ask, sl: q.ask - 0.0015, tp: q.ask + 0.0045 }))).skip.includes('3/3'));
  const W = mk(stubBroker(), { now: () => Date.UTC(2026, 11, 12, 12) }); W.setSettings({ enabled: true });
  assert.ok((await W.onSignal(sig())).skip.includes('zamknięty'));
});

test('brak SL/TP po wykonaniu: dopisanie, a gdy się nie uda — zamknięcie pozycji', async () => {
  const B = stubBroker({ noSLTP: true }), T = mk(B); T.setSettings({ enabled: true });
  assert.ok((await T.onSignal(sig())).ok); assert.strictEqual(B.amends.length, 1); assert.strictEqual(B.amends[0][1], 1.09852);
  const C = stubBroker({ noSLTP: true, failAmend: true }), U = mk(C); U.setSettings({ enabled: true });
  assert.strictEqual((await U.onSignal(sig())).error, 'brak SL/TP'); assert.strictEqual(C.closes.length, 1);
});

test('kolejność: live dopiero po 10 zamkniętych na demo, automat po 5 potwierdzonych', async () => {
  const B = stubBroker(), T = mk(B);
  const close = id => B.emit('execution', { position: { positionId: id, positionStatus: 2, tradeData: { symbolId: 1, label: 'SGFX' } }, deal: { closePositionDetail: { grossProfit: 1000, swap: 0, commission: -60, moneyDigits: 2 } } });
  for (let i = 0; i < 10; i++) close(i);
  assert.strictEqual(T.status().gates.demoClosed, 10); assert.ok(Math.abs(T.status().day.realized - 94) < 1e-9);
  const L = stubBroker({ account: { id: 222, login: 7001, isLive: true } }), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-t-'));
  let T2 = createTrader({ dir, broker: L, now: () => NOW, confirm: async () => true });
  assert.match(T2.setSettings({ enabled: true }).error, /10 zamkniętych/);
  fs.writeFileSync(path.join(dir, 'handel.json'), JSON.stringify({ counters: { demoClosed: 10, confirmed: { 222: 5 } } }));
  T2 = createTrader({ dir, broker: L, now: () => NOW, confirm: async () => true });
  assert.ok(T2.setSettings({ enabled: true }).ok); assert.ok(T2.setSettings({ exec: 'auto' }).ok);
  assert.strictEqual(createTrader({ dir, broker: L, now: () => NOW }).status().settings.enabled, false, 'po restarcie handel wyłączony');
});

test('dzienna strata: blokada do północy', async () => {
  const B = stubBroker(), T = mk(B); T.setSettings({ enabled: true, dailyLossPct: 1 });
  B.emit('execution', { position: { positionId: 1, positionStatus: 2, tradeData: { symbolId: 1, label: 'SGFX' } }, deal: { closePositionDetail: { grossProfit: -10500, swap: 0, commission: 0, moneyDigits: 2 } } });
  assert.strictEqual(T.status().day.halted, true);
  assert.ok((await T.onSignal(sig())).skip.includes('dzienny limit'));
});

test('STOP: wyłącza handel i opcjonalnie zamyka tylko pozycje aplikacji', async () => {
  const B = stubBroker(), T = mk(B); T.setSettings({ enabled: true });
  await T.onSignal(sig()); B.positions.push({ id: 999, sym: 'EUR/USD', side: 'BUY', units: 1000, price: 1.1, label: 'ręczna' });
  await T.kill({ close: true });
  assert.strictEqual(T.status().settings.enabled, false); assert.deepStrictEqual(B.closes.map(c => c[0]), [501]); assert.ok(B.positions.some(p => p.id === 999));
  assert.deepStrictEqual(await T.onSignal(sig()), { skip: 'handel wyłączony' });
});

test('portfel: saldo, kapitał z wynikiem otwartych pozycji (z prowizją i swapem), depozyt, pozycje ręczne', () => {
  const B = stubBroker(), T = mk(B);
  B.positions = [
    { id: 1, sym: 'EUR/USD', symbolId: 1, side: 'BUY', units: 10000, price: 1.099, sl: 1.098, tp: 1.102, label: 'SGFX', usedMargin: 220, swap: -0.5, commission: -0.66 },
    { id: 2, sym: null, symbolId: 77, side: 'SELL', units: 1000, price: 2000, sl: null, tp: null, label: '', usedMargin: 100, swap: 0, commission: 0 }
  ];
  const w = T.wallet();
  assert.strictEqual(w.connected, true); assert.strictEqual(w.balance, 10000);
  // EUR/USD: (1,1 − 1,099) × 10 000 = 10 USD, minus swap 0,5 i prowizja 0,66
  assert.ok(Math.abs(w.positions[0].pnl - 8.84) < 1e-9); assert.strictEqual(w.positions[0].app, true);
  assert.strictEqual(w.positions[1].pnl, null); assert.strictEqual(w.positions[1].app, false); assert.strictEqual(w.missing, 1);
  assert.ok(Math.abs(w.equity - 10008.84) < 1e-9); assert.strictEqual(w.margin, 320); assert.ok(Math.abs(w.free - 9688.84) < 1e-9);
  B.connected = () => false; assert.deepStrictEqual(T.wallet(), { connected: false });
});

test('portfel: wynik transakcji aplikacji dziś i od początku, osobno dla konta; taśma zamkniętych', async () => {
  const B = stubBroker(), T = mk(B);
  const close = (id, g, side = 1) => B.emit('execution', { position: { positionId: id, positionStatus: 2, price: 1.1, tradeData: { symbolId: 1, label: 'SGFX', tradeSide: side, volume: 1000000 } },
    deal: { executionPrice: side === 1 ? 1.1012 : 1.0988, closePositionDetail: { grossProfit: g, swap: 0, commission: -60, moneyDigits: 2, entryPrice: 1.1, closedVolume: 1000000 } } });
  close(1, 1260); close(2, -900, 2);
  B.emit('execution', { position: { positionId: 3, positionStatus: 2, tradeData: { symbolId: 1, label: 'ręczna' } }, deal: { closePositionDetail: { grossProfit: 5000, moneyDigits: 2 } } });
  const w = T.wallet();
  assert.deepStrictEqual({ n: w.stats.all.n, wins: w.stats.all.wins, pnl: w.stats.all.pnl }, { n: 2, wins: 1, pnl: 2.4 });
  assert.strictEqual(w.stats.today.n, 2); assert.strictEqual(w.closed.length, 2);
  assert.deepStrictEqual({ sym: w.closed[1].sym, side: w.closed[1].side, pips: w.closed[1].pips, units: w.closed[1].units }, { sym: 'EUR/USD', side: 'BUY', pips: 12, units: 10000 });
  assert.strictEqual(w.closed[0].side, 'SELL'); assert.strictEqual(w.closed[0].pips, 12);
  B.account = { id: 999, login: 1, isLive: false };
  assert.strictEqual(T.wallet().stats.all.n, 0, 'inne konto: osobne liczby');
});
