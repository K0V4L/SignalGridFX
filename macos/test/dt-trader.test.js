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
const dtSig = (o = {}) => ({ id: 1, src: 'net', profile: 'dt', verdict: 88, riskMult: 1, dt: { grade: 'A+', score: 88, setup: 'brk', name: 'wybicie', tp1R: 1.5, mr: false },
  sym: 'EUR/USD', side: 'BUY', price: 1.10002, conf: 0.78, sl: 1.09902, tp: 1.10302, atr: 0.0008, live: true, passH4: true, trendH4: true, exp: NOW + 6 * 3600e3, ...o });
const mk = B => { const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-')), broker: B, now: () => B.clock.get(), confirm: async () => true }); T.setSettings({ enabled: true }); return T; };
const bar = (k, o = {}) => ({ t: Math.floor(NOW / M15) * M15 + k * M15, dur: M15, o: 1.1001, h: 1.1004, l: 1.0999, c: 1.1003, e20: 1.0998, e50: 1.0990, rsi: 60, rsiPrev: 58, revBuy: null, revSell: null, ...o });

test('daytrading: B = połowa ryzyka, A+ pełne; bez trailingu ATR; wyjście najpóźniej 16:55 NY (21:55 UTC zimą)', async () => {
  const B = stub(), T = mk(B);
  assert.ok(Math.abs(T.size(dtSig({ riskMult: 0.5 })).riskAmt - 50) < 1); assert.ok(Math.abs(T.size(dtSig({ riskMult: 1 })).riskAmt - 100) < 1);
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

test('limity liczą otwarte pozycje obu źródeł i przetrwają restart oraz reset dnia NY', async () => {
  const B = stub(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-limit-'));
  for (const sym of ['GBP/USD', 'AUD/USD']) { B.symbols[sym] = { ...B.symbols['EUR/USD'] }; B.quotes[sym] = { ...B.quotes['EUR/USD'] }; }
  const trader = () => createTrader({ dir, broker: B, now: () => B.clock.get(), confirm: async () => true });
  let T = trader(); T.setSettings({ enabled: true });
  const open = async (sym, source) => {
    T.setSettings({ source }); const sig = dtSig({ sym, src: source, strat: source === 'strat' ? 'dt' : 'net', exp: B.clock.get() + 3600e3 });
    const r = await T.onSignal(sig); B.positions = []; return r;
  };
  assert.ok((await open('EUR/USD', 'net')).ok);
  assert.ok((await open('EUR/USD', 'strat')).ok);
  assert.match((await open('EUR/USD', 'net')).skip, /limit 2/);
  T = trader(); T.setSettings({ enabled: true });
  assert.match((await open('EUR/USD', 'strat')).skip, /limit 2/);
  assert.ok((await open('GBP/USD', 'net')).ok);
  assert.ok((await open('GBP/USD', 'strat')).ok);
  assert.ok((await open('AUD/USD', 'net')).ok);
  assert.match((await open('AUD/USD', 'strat')).skip, /limit 5/);
  B.clock.add(24 * 3600e3);
  assert.ok((await open('EUR/USD', 'strat')).ok);
});

test('odrzucone i anulowane wejścia nie zużywają limitu', async () => {
  const B = stub(); let accept = false;
  const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-reject-')), broker: B, now: () => B.clock.get(), confirm: async () => accept });
  T.setSettings({ enabled: true });
  assert.equal((await T.onSignal(dtSig())).skip, 'nie potwierdzono');
  accept = true;
  const place = B.placeMarket;
  B.placeMarket = async () => { const e = new Error('odrzucone'); e.definitive = true; throw e; };
  assert.equal((await T.onSignal(dtSig())).error, 'odrzucone');
  assert.equal(T._st().dtLedger.n, 0); assert.equal(T._st().dtLedger.pending, null);
  B.placeMarket = place;
  assert.ok((await T.onSignal(dtSig())).ok);
  assert.equal(T._st().dtLedger.n, 1);
});

test('oba źródła blokują Daytrading 30 minut przed wiadomością', async () => {
  for (const source of ['net', 'strat']) {
    const B = stub(), events = [{ t: NOW + 25 * 60e3, ccy: 'USD', title: 'CPI' }];
    const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-news-')), broker: B, now: () => B.clock.get(), calendar: () => events, confirm: async () => true });
    T.setSettings({ enabled: true, source });
    assert.match((await T.onSignal(dtSig({ src: source, strat: source === 'strat' ? 'dt' : 'net' }))).skip, /CPI/);
    assert.equal(T._st().dtLedger.n, 0);
    events[0].t = NOW + 31 * 60e3;
    assert.ok((await T.onSignal(dtSig({ src: source, strat: source === 'strat' ? 'dt' : 'net' }))).ok);
  }
});

test('potwierdzenie przesunięte w okno makro nie otwiera pozycji', async () => {
  const B = stub(), events = [{ t: NOW + 31 * 60e3, ccy: 'USD', title: 'CPI' }];
  const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-confirm-')), broker: B, now: () => B.clock.get(), calendar: () => events,
    confirm: async () => { B.clock.add(2 * 60e3); return true; } });
  T.setSettings({ enabled: true });
  assert.match((await T.onSignal(dtSig())).skip, /CPI/);
  assert.equal(B.positions.length, 0); assert.equal(T._st().dtLedger.n, 0);
});

test('TP1: odrzucone zamknięcie można ponowić, błąd stopu nie powtarza zamknięcia', async () => {
  const B = stub(), T = mk(B); await T.onSignal(dtSig());
  const close = B.closePosition, amend = B.amendSLTP; let failClose = true, failAmend = true;
  B.closePosition = async (...args) => { if (failClose) { failClose = false; const e = new Error('odrzucone'); e.definitive = true; throw e; } return close(...args); };
  B.amendSLTP = async (...args) => { if (failAmend) { failAmend = false; throw new Error('brak odpowiedzi'); } return amend(...args); };
  const tick = () => B.emit('tick', { sym: 'EUR/USD', bid: 1.10155, ask: 1.10157 });
  tick(); await new Promise(r => setImmediate(r));
  assert.equal(T._st().dt[7].half, false); assert.equal(B.closes.length, 0);
  tick(); await new Promise(r => setImmediate(r));
  assert.equal(B.closes.length, 1); assert.equal(T._st().dt[7].half, true); assert.equal(T._st().dt[7].bePending, true);
  tick(); await new Promise(r => setImmediate(r));
  assert.equal(B.closes.length, 1); assert.equal(B.amends.length, 1); assert.equal(T._st().dt[7].bePending, false);
  assert.ok(T.status().history.some(h => h.kind === 'błąd'));
});

test('TP1: niejednoznaczne zamknięcie nie jest powtarzane, a zmiana wolumenu pozwala uzgodnić wynik', async () => {
  const B = stub(), T = mk(B); await T.onSignal(dtSig()); const u = B.positions[0].units;
  let calls = 0; B.closePosition = async () => { calls++; const e = new Error('timeout'); e.code = 'ETIMEDOUT'; throw e; };
  const tick = () => B.emit('tick', { sym: 'EUR/USD', bid: 1.10155, ask: 1.10157 });
  tick(); await new Promise(r => setImmediate(r)); tick(); await new Promise(r => setImmediate(r));
  assert.equal(calls, 1); assert.equal(T._st().dt[7].half, false); assert.ok(T._st().dt[7].halfPending);
  B.positions[0].units = u / 2; tick(); await new Promise(r => setImmediate(r));
  assert.equal(calls, 1); assert.equal(T._st().dt[7].half, true); assert.equal(B.amends.length, 1);
});

test('niepewne otwarcie przetrwa restart i liczy pozycję dopiero po uzgodnieniu', async () => {
  const B = stub(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-pending-')), place = B.placeMarket;
  B.placeMarket = async x => { const p = await place(x); p.comment = x.comment; throw new Error('timeout'); };
  const trader = () => createTrader({ dir, broker: B, now: () => B.clock.get(), confirm: async () => true });
  let T = trader(); T.setSettings({ enabled: true });
  assert.equal((await T.onSignal(dtSig({ exp: NOW + 20 * 3600e3 }))).error, 'timeout');
  assert.equal(T._st().dtLedger.n, 0); assert.ok(T._st().dtLedger.pending);
  T = trader(); T.setSettings({ enabled: true }); B.placeMarket = place;
  await T.poll();
  assert.equal(T._st().dtLedger.n, 1); assert.equal(T._st().dtLedger.pending, null);
  assert.match((await T.onSignal(dtSig())).skip, /otwartą pozycję/);
  assert.equal(T._st().dtLedger.n, 1); assert.equal(T._st().dtLedger.pending, null);
  assert.equal(T._st().dt[7].tp1, 1.10152); assert.equal(T._st().expiry[7], Date.UTC(2026, 11, 16, 21, 55)); assert.equal(T._st().nyCut[7], true);
});

test('poll nie uzgadnia zlecenia zanim zakończy się wysyłka', async () => {
  const B = stub(), place = B.placeMarket; let release;
  const wait = new Promise(resolve => { release = resolve; });
  B.placeMarket = async x => { const p = await place(x); p.comment = x.comment; await wait; return p; };
  const T = mk(B), entry = T.onSignal(dtSig());
  await new Promise(resolve => setImmediate(resolve));
  await T.poll();
  assert.equal(T._st().dtLedger.n, 0); assert.ok(T._st().dtLedger.pending);
  release(); assert.ok((await entry).ok);
  assert.equal(T._st().dtLedger.n, 1); assert.equal(T._st().dtLedger.pending, null);
});

test('otwarta pozycja bez SL/TP jest liczona tylko raz po uzgodnieniu', async () => {
  const B = stub(), place = B.placeMarket;
  B.placeMarket = async x => { const p = await place(x); p.comment = x.comment; p.sl = null; p.tp = null; return p; };
  B.amendSLTP = async () => { throw new Error('błąd SL'); };
  B.closePosition = async () => { throw new Error('błąd zamknięcia'); };
  const T = mk(B);
  assert.equal((await T.onSignal(dtSig())).error, 'brak SL/TP');
  assert.equal(T._st().dtLedger.n, 1); assert.ok(T._st().dtLedger.pending.counted);
  assert.ok(T.status().history.some(h => /zamknięcie niepotwierdzone/.test(h.text)));
  B.positions[0].sl = 1.09902; B.positions[0].tp = 1.10302;
  await T.poll();
  assert.equal(T._st().dtLedger.n, 1); assert.equal(T._st().dtLedger.pending, null);
  assert.equal(T._st().dt[7].tp1, 1.10152);
});

test('niepewne częściowe zamknięcie przetrwa restart bez ponowienia zlecenia', async () => {
  const B = stub(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-pending-close-'));
  const trader = () => createTrader({ dir, broker: B, now: () => B.clock.get(), confirm: async () => true });
  let T = trader(); T.setSettings({ enabled: true }); await T.onSignal(dtSig());
  let calls = 0; B.closePosition = async () => { calls++; throw new Error('timeout'); };
  T.dtTick({ sym: 'EUR/USD', bid: 1.10155, ask: 1.10157 }); await new Promise(r => setImmediate(r));
  T = trader(); T.setSettings({ enabled: true });
  T.dtTick({ sym: 'EUR/USD', bid: 1.10155, ask: 1.10157 }); await new Promise(r => setImmediate(r));
  assert.equal(calls, 1); assert.ok(T._st().dt[7].halfPending); assert.equal(T._st().dt[7].half, false);
});

test('błąd uzgadniania nie usuwa nierozstrzygniętego częściowego zamknięcia', async () => {
  const B = stub(), T = mk(B); await T.onSignal(dtSig());
  B.closePosition = async () => { throw new Error('timeout'); };
  T.dtTick({ sym: 'EUR/USD', bid: 1.10155, ask: 1.10157 }); await new Promise(r => setImmediate(r));
  B.positions = []; B.reconcile = async () => { throw new Error('offline'); };
  await T.poll();
  assert.ok(T._st().dt[7].halfPending);
  assert.ok(T.status().history.some(h => /offline/.test(h.text)));
});

test('uszkodzony stan handlu blokuje wejścia i nie jest nadpisywany', async () => {
  const B = stub(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-dt-corrupt-')), file = path.join(dir, 'handel.json');
  fs.writeFileSync(file, '{invalid');
  const T = createTrader({ dir, broker: B, now: () => B.clock.get() });
  T.setSettings({ enabled: true });
  assert.match((await T.onSignal(dtSig())).skip, /błąd.*stanu Daytradingu/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{invalid');
});
