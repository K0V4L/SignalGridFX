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
      const p = { id: 500 + B.orders.length, sym: x.sym, side: x.side, units: x.units, price, sl: o.noSLTP ? null : price - d * x.slDist, tp: o.noSLTP ? null : price + d * x.tpDist, label: x.label, comment: x.comment }; B.positions.push(p); return p; },
    amendSLTP: async (id, sl, tp) => { if (o.failAmend) throw new Error('Złe poziomy'); B.amends.push([id, sl, tp]); },
    closePosition: async (id, units) => { B.closes.push([id, units]); B.positions = B.positions.filter(p => p.id !== id); }
  };
  return B;
}
const sig = (o = {}) => ({ id: 1, src: 'net', verdict: 75, sym: 'EUR/USD', side: 'BUY', price: 1.10002, bid: 1.1, ask: 1.10002, conf: 0.7, sl: 1.09852, tp: 1.10452, slPips: 15, tpPips: 45, live: true, passH4: true, trendH4: true, muted: null, closed: false, ...o });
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
  const B = stubBroker(), T = mk(B); T.setSettings({ maxLeverage: 10, riskPct: 0.5 });
  // 0,5% z 10 000 USD = 50 USD; SL 15 pips = 0,0015 → 33 333 jedn. → krok 1000 → 33 000
  const z = T.size(sig()); assert.strictEqual(z.units, 33000); assert.ok(Math.abs(z.riskAmt - 49.5) < 1e-6);
  // USD/JPY, konto USD: 1 jedn. ceny = 1 JPY = 1/150 USD; SL 30 pips = 0,30 JPY → 50 / (0,30/150) = 25 000
  assert.strictEqual(T.size(sig({ sym: 'USD/JPY', price: 150.002, sl: 149.702 })).units, 25000);
  // bardzo bliski SL → limit dźwigni 10 × 10 000 = 100 000 USD wartości
  T.setSettings({ riskPct: 2 });
  const big = T.size(sig({ sl: 1.09992 })); assert.ok(big.capped); assert.ok(big.notional <= 100000 + 1e-6, String(big.notional)); assert.ok(big.lev <= 10 + 1e-9);
  // ryzyko przycinane do 2%, dźwignia do 10
  T.setSettings({ riskPct: 9, maxLeverage: 50, maxOpen: 9 }); const s = T.status().settings; assert.deepStrictEqual([s.riskPct, s.maxLeverage, s.maxOpen], [2, 50, 5]);
  T.setSettings({ maxLeverage: 900 }); assert.strictEqual(T.status().settings.maxLeverage, 500);
});

test('zlecenie z potwierdzeniem: SL/TP u brokera, pominięcia z powodem', async () => {
  const B = stubBroker(); let asked = 0; const T = mk(B, { confirm: async () => { asked++; return true; } });
  T.setSettings({ enabled: true });
  assert.ok((await T.onSignal(sig({ live: false }))).skip.includes('symulacji'));
  assert.ok((await T.onSignal(sig({ muted: 'NFP (USD)' }))).skip.includes('wyciszony'));
  assert.ok((await T.onSignal(sig({ passH4: false, trendH4: false }))).skip.includes('H4'));
  assert.ok((await T.onSignal(sig({ conf: 0.4 }))).skip.includes('pewność'));
  assert.ok((await T.onSignal(sig({ riskMult: 0.5, sx: true, grade: 'B' }))).skip.includes('tylko ręcznie')); // setup B: automat pomija (18.12.2026)
  assert.ok((await T.onSignal(sig({ price: 1.1006 }))).skip.includes('uciekła'));
  const r = await T.onSignal(sig()); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(asked, 1);
  const o = B.orders[0]; assert.ok(Math.abs(o.slDist - 0.0015) < 1e-12 && Math.abs(o.tpDist - 0.0045) < 1e-12); assert.strictEqual(o.label, 'SGFX');
  assert.ok((await T.onSignal(sig())).skip.includes('otwartą pozycję'));
  assert.strictEqual(T.status().gates.confirmedHere, 1);
});

test('maks. 3 pozycje (ustawione ręcznie) i odmowa w weekend', async () => {
  const B = stubBroker(), T = mk(B); T.setSettings({ enabled: true, maxOpen: 3 });
  for (const s of ['EUR/USD', 'USD/JPY', 'GBP/USD']) { const q = B.quotes[s]; assert.ok((await T.onSignal(sig({ sym: s, price: q.ask, sl: q.ask - 15 * B.symbols[s].pip, tp: q.ask + 45 * B.symbols[s].pip }))).ok, s); }
  const q = B.quotes['AUD/USD']; assert.ok((await T.onSignal(sig({ sym: 'AUD/USD', price: q.ask, sl: q.ask - 0.0015, tp: q.ask + 0.0045, verdict: 75, strengths: { 'EUR/USD': { v: 75, dir: 1 }, 'USD/JPY': { v: 75, dir: 1 }, 'GBP/USD': { v: 75, dir: 1 } } }))).skip.includes('3/3'), 'ta sama siła — bez zamiany');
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
  // wynik dziś i „Otwarte” liczą wszystkie otwarte pozycje konta, także ręczne (bez kursu: 0)
  B.positions.push({ id: 3, sym: 'EUR/USD', symbolId: 1, side: 'SELL', units: 1000, price: 1.101, sl: null, tp: null, label: 'SGFX-M', usedMargin: 22, swap: 0, commission: -0.07 });
  const w2 = T.wallet();
  assert.strictEqual(w2.stats.today.open, 3, 'aplikacja + ręczne spoza aplikacji + ręczne z aplikacji');
  assert.strictEqual(w2.stats.today.upnl, +w2.open.toFixed(2)); assert.strictEqual(w2.stats.today.pnl, w2.stats.today.upnl, 'bez zamkniętych dziś');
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

// ===== limit 5, wejścia z sieci, zamiana najsłabszej pozycji =====
const PAIRS5 = { 'EUR/USD': 1.1, 'USD/JPY': 150, 'GBP/USD': 1.25, 'AUD/USD': 0.66, 'USD/CHF': 0.88, 'USD/CAD': 1.36 };
function broker6(o) { const B = stubBroker(o); B.riskPip = {};
  for (const [sym, px] of Object.entries(PAIRS5)) { const id = Object.keys(B.symbols).length + 10, pip = sym.includes('JPY') ? 0.01 : 0.0001;
    if (!B.symbols[sym]) { B.symbols[sym] = { id, digits: sym.includes('JPY') ? 3 : 5, pip, minVolume: 100000, stepVolume: 100000, maxVolume: 1e10 }; B.bySymId[id] = sym; B.quotes[sym] = { bid: px, ask: px + 2 * pip / 10 }; } }
  return B; }
const sigFor = (B, sym, o = {}) => { const q = B.quotes[sym], pip = B.symbols[sym].pip; return sig({ sym, price: q.ask, bid: q.bid, ask: q.ask, sl: q.ask - 50 * pip, tp: q.ask + 75 * pip, ...o }); }; // SL 50 pips: 5 pozycji mieści się w dźwigni 1:10
async function fill5(B, T, str) { // 5 pozycji KUP; siła wg str
  T.setSettings({ enabled: true, exec: 'auto' }); const syms = Object.keys(PAIRS5).slice(0, 5);
  for (const s of syms) assert.ok((await T.onSignal(sigFor(B, s))).ok, s);
  return syms; }

test('domyślnie limit 5 pozycji i źródło wejść = sieć; stare ustawienia 3 → 5', async () => {
  assert.strictEqual(mk(stubBroker()).status().settings.maxOpen, 5); assert.strictEqual(mk(stubBroker()).status().settings.source, 'net');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-t-')); fs.writeFileSync(path.join(dir, 'handel.json'), JSON.stringify({ settings: { maxOpen: 3, riskPct: 0.3 } }));
  const s = createTrader({ dir, broker: stubBroker(), now: () => NOW }).status().settings; assert.deepStrictEqual([s.maxOpen, s.riskPct, s.source, s.dailyLossPct], [5, 1, 'net', 5], 'stare ustawienia: limit 5, ryzyko 1%, dzienna strata 5%');
  assert.deepStrictEqual([mk(stubBroker()).status().settings.riskPct, mk(stubBroker()).status().settings.dailyLossPct], [1, 5]);
  const B = broker6(), T = mk(B); await fill5(B, T); assert.strictEqual(B.orders.length, 5);
});

test('sygnał strategii nie otwiera pozycji, gdy źródłem jest sieć (i odwrotnie)', async () => {
  const B = stubBroker(), T = mk(B); T.setSettings({ enabled: true, exec: 'auto' });
  assert.match((await T.onSignal(sig({ src: undefined }))).skip, /źródło wejść/); assert.strictEqual(B.orders.length, 0);
  T.setSettings({ source: 'strat' });
  assert.match((await T.onSignal(sig())).skip, /źródło wejść/);
  assert.ok((await T.onSignal(sig({ src: undefined }))).ok);
});

test('pełny limit: silniejszy sygnał zamyka najsłabszą pozycję i otwiera nową', async () => {
  const B = broker6(), T = mk(B); const syms = await fill5(B, T);
  const st = { 'EUR/USD': { v: 72, dir: 1 }, 'USD/JPY': { v: 60, dir: 1 }, 'GBP/USD': { v: 80, dir: -1 } /* przeciw: min(50, 20) = 20 */, 'AUD/USD': { v: 55, dir: 1 } }; // USD/CHF bez danych = 50
  const victim = B.positions.find(p => p.sym === 'GBP/USD');
  const r = await T.onSignal(sigFor(B, 'USD/CAD', { verdict: 78, strengths: st }));
  assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.rotated, victim.id);
  assert.deepStrictEqual(B.closes, [[victim.id, victim.units]]); assert.strictEqual(B.positions.length, 5);
  assert.ok(B.positions.some(p => p.sym === 'USD/CAD')); assert.ok(!B.positions.some(p => p.sym === 'GBP/USD'));
  assert.ok(T.status().history.some(h => h.kind === 'zamiana' && h.text.includes('GBP/USD')));
  void syms;
});

test('zamiana: za mała przewaga siły albo za krótko trzymana pozycja — bez zmian', async () => {
  const B = broker6(), T = mk(B); await fill5(B, T);
  const st = { 'EUR/USD': { v: 70, dir: 1 }, 'USD/JPY': { v: 70, dir: 1 }, 'GBP/USD': { v: 70, dir: 1 }, 'AUD/USD': { v: 70, dir: 1 }, 'USD/CHF': { v: 70, dir: 1 } };
  assert.match((await T.onSignal(sigFor(B, 'USD/CAD', { verdict: 79, strengths: st }))).skip, /nie jest o 10 pkt silniejszy/);
  for (const p of B.positions) p.openT = NOW - 2 * 60e3; // 2 min
  assert.match((await T.onSignal(sigFor(B, 'USD/CAD', { verdict: 95, strengths: st }))).skip, /trzymanej ≥ 5 min/);
  assert.strictEqual(B.closes.length, 0); assert.strictEqual(B.positions.length, 5);
});

test('zamiana: przy równie słabych zamykana najbardziej stratna; najwyżej 1 zamiana na minutę', async () => {
  const B = broker6(), T = mk(B); await fill5(B, T);
  const st = { 'EUR/USD': { v: 52, dir: 1 }, 'USD/JPY': { v: 50, dir: 1 }, 'GBP/USD': { v: 51, dir: 1 }, 'AUD/USD': { v: 80, dir: 1 }, 'USD/CHF': { v: 80, dir: 1 } };
  B.quotes['GBP/USD'].bid -= 0.0030; // GBP/USD najbardziej na minusie
  const loser = B.positions.find(p => p.sym === 'GBP/USD');
  const r = await T.onSignal(sigFor(B, 'USD/CAD', { verdict: 75, strengths: st })); assert.strictEqual(r.rotated, loser.id, JSON.stringify(r));
  const st2 = { ...st, 'USD/CAD': { v: 75, dir: 1 } };
  B.symbols['EUR/JPY'] = { id: 99, digits: 3, pip: 0.01, minVolume: 100000, stepVolume: 100000 }; B.bySymId[99] = 'EUR/JPY'; B.quotes['EUR/JPY'] = { bid: 163, ask: 163.002 };
  assert.match((await T.onSignal(sigFor(B, 'EUR/JPY', { verdict: 90, strengths: st2 }))).skip, /mniej niż 60 s temu/);
});

test('zamiana: błąd zamknięcia — nowej pozycji nie otwieramy', async () => {
  const B = broker6(), T = mk(B); await fill5(B, T);
  B.closePosition = async () => { throw new Error('Rynek zamknięty dla symbolu'); };
  const r = await T.onSignal(sigFor(B, 'USD/CAD', { verdict: 90, strengths: {} }));
  assert.ok(r.error); assert.strictEqual(B.orders.length, 5);
});

test('dźwignia: demo i live domyślnie do 1:500; stare ustawienia (1:10, 1:100) → 1:500', () => {
  const D = stubBroker(), T = mk(D); assert.strictEqual(T.status().settings.maxLeverage, 500);
  const z = T.size(sig({ sl: 1.099998 })); assert.ok(z.capped && z.lev > 100 && z.lev <= 500 + 1e-9, String(z.lev)); // SL 0,02 pipsa: bez limitu dźwignia byłaby > 1:500
  const L = stubBroker({ account: { id: 222, login: 7001, isLive: true } }), U = mk(L);
  const y = U.size(sig({ sl: 1.099998 })); assert.ok(y.lev > 100 && y.lev <= 500 + 1e-9, String(y.lev));
  U.setSettings({ maxLeverage: 10 }); assert.ok(U.size(sig({ sl: 1.09992 })).lev <= 10 + 1e-9, 'niższy limit z ustawień działa');
  for (const old of [{ v: 2, maxOpen: 4, maxLeverage: 10 }, { v: 4, maxOpen: 4, maxLeverage: 100 }]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-t-')); fs.writeFileSync(path.join(dir, 'handel.json'), JSON.stringify({ settings: old }));
    const s = createTrader({ dir, broker: stubBroker(), now: () => NOW }).status().settings; assert.deepStrictEqual([s.maxLeverage, s.maxOpen], [500, 4]);
  }
});

test('scalping: pozycje zamykane o 16:55 NY (5 min przed zamknięciem sesji), od 16:55 bez nowych; Swing bez zmian', async () => {
  let t = Date.UTC(2026, 11, 15, 21, 30); // 16:30 NY
  const B = stubBroker(), T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-t-')), broker: B, now: () => t, confirm: async () => true });
  T.setSettings({ enabled: true, exec: 'auto' });
  const r1 = await T.onSignal(sig({ profile: 'scalp', exp: t + 60 * 60e3 }));
  assert.ok(r1.ok, JSON.stringify(r1));
  const r2 = await T.onSignal(sig({ id: 2, sym: 'GBP/USD', bid: 1.25, ask: 1.25002, price: 1.25002, sl: 1.24852, tp: 1.25452, profile: 'swing', exp: null }));
  assert.ok(r2.ok, JSON.stringify(r2));
  t = Date.UTC(2026, 11, 15, 21, 54); await T.expire(); assert.strictEqual(B.closes.length, 0);
  t = Date.UTC(2026, 11, 15, 21, 55); await T.expire();
  assert.deepStrictEqual(B.closes.map(c => c[0]), [r1.pos.id], 'zamknięta tylko pozycja scalpingu');
  assert.match(T.status().history[0].text, /5 min przed zamknięciem sesji NY/);
  const r3 = await T.onSignal(sig({ id: 3, sym: 'AUD/USD', bid: 0.66, ask: 0.66002, price: 0.66002, sl: 0.65852, tp: 0.66452, strat: 'scalp2', src: 'net', exp: t + 60 * 60e3 }));
  assert.match(r3.skip, /5 min przed zamknięciem sesji NY/);
});

// ===== instrumenty dodatkowe (inne pary, surowce, indeksy): tylko Swing H4, Scalping M1, Price Action i Daytrading (16–17.12.2026) =====
function brokerX() { const B = stubBroker();
  B.symbols['DE40'] = { id: 60, digits: 2, pip: 1, minVolume: 100, stepVolume: 100, maxVolume: 1e9 }; B.bySymId[60] = 'DE40'; B.quotes['DE40'] = { bid: 20000, ask: 20001 };
  B.symbols['XTI/USD'] = { id: 61, digits: 2, pip: 0.01, minVolume: 100, stepVolume: 100, maxVolume: 1e9 }; B.bySymId[61] = 'XTI/USD'; B.quotes['XTI/USD'] = { bid: 70, ask: 70.03 };
  return B; }
const sigX = (B, sym, o = {}) => { const q = B.quotes[sym], pip = B.symbols[sym].pip; return sig({ sym, price: q.ask, bid: q.bid, ask: q.ask, sl: q.ask - 50 * pip, tp: q.ask + 150 * pip, slPips: 50, tpPips: 150, ...o }); };
test('instrumenty dodatkowe: sieć i sygnały strategii tylko w Swing H4 / Scalping M1 / PA / Daytrading, ręcznie zawsze', async () => {
  const B = brokerX(), T = mk(B); T.setSettings({ enabled: true, exec: 'auto' });
  assert.match((await T.onSignal(sigX(B, 'DE40', { profile: 'london' }))).skip, /tylko strategie Swing H4/);
  assert.ok(!/instrument dodatkowy/.test((await T.onSignal(sigX(B, 'XTI/USD', { profile: 'dt' }))).skip || ''), 'Daytrading obsługuje instrumenty dodatkowe');
  const r = await T.onSignal(sigX(B, 'DE40', { profile: 'swing' })); assert.ok(r.ok, JSON.stringify(r));
  // DAX kwotowany w EUR: ryzyko 1% z 10 000 USD = 100 USD; SL 50 pkt × 1 EUR/pkt × kurs EUR/USD
  const eur = 1.10001, units = B.orders[0].units; assert.ok(Math.abs(units * 50 * eur - 100) <= 50 * eur, 'wielkość z ryzyka w walucie konta: ' + units);
  T.setSettings({ source: 'strat' });
  assert.match((await T.onSignal(sigX(B, 'XTI/USD', { src: undefined, strat: 'london' }))).skip, /tylko strategie Swing H4/);
  assert.ok((await T.onSignal(sigX(B, 'XTI/USD', { src: undefined, strat: 'pa' }))).ok);
  // Scalping M1 bez ograniczenia par (17.12.2026): sieć i sygnały strategii także na instrumentach dodatkowych
  const B2 = brokerX(), T2 = mk(B2); T2.setSettings({ enabled: true, exec: 'auto' });
  const r2 = await T2.onSignal(sigX(B2, 'DE40', { profile: 'sx' })); assert.ok(!/instrument dodatkowy/.test(r2.skip || ''), JSON.stringify(r2));
  T2.setSettings({ source: 'strat' }); const r3 = await T2.onSignal(sigX(B2, 'XTI/USD', { src: undefined, strat: 'sx' })); assert.ok(!/instrument dodatkowy/.test(r3.skip || ''), JSON.stringify(r3));
});

test('między sesjami (po NY, przed Tokio) automat nie otwiera; ręczne zlecenie przechodzi; otwarte bez zmian', async () => {
  const MARKET = require('../shared/market.js');
  const gap = Date.UTC(2026, 11, 17, 22, 30); // czwartek 23:30 Warszawa
  assert.strictEqual(MARKET.betweenSessions(gap), true);
  assert.strictEqual(MARKET.betweenSessions(Date.UTC(2026, 11, 17, 21, 30)), false, '22:30 PL: Nowy Jork jeszcze trwa');
  assert.strictEqual(MARKET.betweenSessions(Date.UTC(2026, 11, 18, 0, 30)), false, '01:30 PL: Tokio już trwa');
  assert.strictEqual(MARKET.betweenSessions(Date.UTC(2026, 6, 15, 23, 30)), true, 'latem 01:30 PL jeszcze przed Tokio');
  assert.strictEqual(MARKET.betweenSessions(Date.UTC(2026, 11, 12, 12)), false, 'weekend to „rynek zamknięty”, nie przerwa');
  const B = stubBroker(), T = mk(B, { now: () => gap }); T.setSettings({ enabled: true, exec: 'auto' });
  const r = await T.onSignal(sig()); assert.ok(r.skip && r.skip.startsWith('między sesjami'), r.skip); assert.strictEqual(B.orders.length, 0);
  assert.ok((await T.onSignal(sig({ src: 'manual' }))).ok, 'ręcznie dozwolone');
});

test('pozycje ręczne (KUP/SPRZEDAJ, panel Handel) nie liczą się do puli automatu: limit, para, zamiana, dzienna strata', async () => {
  const B = stubBroker(), T = mk(B); T.setSettings({ enabled: true, exec: 'auto', maxOpen: 1 });
  const m = await T.onSignal(sig({ id: 7, src: 'manual', via: 'ticket' }));
  assert.ok(m.ok, JSON.stringify(m)); assert.match(B.orders[0].comment, /^SGFX R /); assert.strictEqual(B.orders[0].label, 'SGFX');
  // automat: ta sama para i limit 1 pozycji — ręczna nie blokuje i nie jest zamykana przy zamianie
  const a = await T.onSignal(sig({ id: 8 }));
  assert.ok(a.ok, JSON.stringify(a)); assert.strictEqual(a.rotated, null); assert.strictEqual(B.closes.length, 0); assert.strictEqual(B.positions.length, 2);
  // kolejny sygnał automatu przy pełnym limicie: zamiana dotyczy tylko pozycji automatu, ręczna zostaje
  const auto1 = a.pos.id, r9 = await T.onSignal(sig({ id: 9, sym: 'GBP/USD', price: 1.25002, sl: 1.24852, tp: 1.25452, verdict: 99 }));
  assert.strictEqual(r9.rotated, auto1, JSON.stringify(r9)); assert.ok(B.positions.some(p => /^SGFX R /.test(p.comment)), 'ręczna nietknięta');
  // strata pozycji ręcznej nie wchodzi do dziennego limitu
  const mp = B.positions.find(p => /^SGFX R /.test(p.comment));
  B.positions = B.positions.filter(p => p.id !== mp.id);
  B.emit('execution', { position: { positionId: mp.id, positionStatus: 2, tradeData: { symbolId: 1, label: 'SGFX', comment: mp.comment } }, deal: { closePositionDetail: { grossProfit: -90000, swap: 0, commission: 0, moneyDigits: 2 } } });
  assert.strictEqual(T.status().day.realized, 0); assert.strictEqual(T.status().day.halted, false);
  assert.strictEqual(T.wallet().positions.find(p => p.id === mp.id), undefined);
});
