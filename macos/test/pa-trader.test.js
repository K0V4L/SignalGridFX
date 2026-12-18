'use strict';
const test = require('node:test'), assert = require('node:assert');
// Price Action z sieci decyzyjnej w handlu: połowa ryzyka dla setupu B, TP1 z częściowym zamknięciem, trailing po strukturze, wyjście na formacji przeciwnej
const fs = require('fs'), os = require('os'), path = require('path');
const { createTrader } = require('../trader');
const NOW = Date.UTC(2026, 11, 16, 12, 0);
function stub() {
  const ls = {}; let t = NOW;
  const B = { account: { id: 1, login: 9, isLive: false }, ccy: 'USD', balance: 10000, positions: [], amends: [], closes: [],
    symbols: { 'EUR/USD': { id: 1, digits: 5, pip: 0.0001, minVolume: 1000, stepVolume: 1000, maxVolume: 1e10 } }, bySymId: { 1: 'EUR/USD' },
    quotes: { 'EUR/USD': { bid: 1.1, ask: 1.10002 } }, on(e, f) { (ls[e] = ls[e] || []).push(f); }, emit(e, d) { (ls[e] || []).forEach(f => f(d)); },
    connected: () => true, mids: () => ({ 'EUR/USD': 1.10001 }), reconcile: async () => B.positions,
    placeMarket: async x => { const price = 1.10002, p = { id: 5, sym: x.sym, side: x.side, units: x.units, price, sl: +(price - x.slDist).toFixed(5), tp: +(price + x.tpDist).toFixed(5), label: x.label }; B.positions.push(p); return p; },
    amendSLTP: async (id, sl, tp) => { B.amends.push([id, sl, tp]); },
    closePosition: async (id, units) => { B.closes.push([id, units]); const p = B.positions.find(x => x.id === id); if (p) { p.units -= units; if (p.units <= 0) B.positions = B.positions.filter(x => x !== p); } },
    clock: { get: () => t, add: ms => { t += ms; } } };
  return B;
}
const tick = async (B, bid) => { B.quotes['EUR/USD'] = { bid, ask: +(bid + 0.00002).toFixed(5) }; B.emit('tick', { sym: 'EUR/USD', bid, ask: bid + 0.00002 }); await new Promise(r => setImmediate(r)); };
const paSig = (o = {}) => ({ id: 1, src: 'net', sym: 'EUR/USD', side: 'BUY', price: 1.10002, conf: 0.75, sl: 1.09802, tp: 1.10802, atr: 0.001, live: true, passH4: true, trendH4: true,
  riskMult: 1, pa: { key: 'k', pattern: 'pin', name: 'Pin Bar', grade: 'A+', score: 88, tp1: 1.10502, tp2: 1.10802, partial: 0.5 }, ...o });
const mk = B => { const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-pa-')), broker: B, now: () => B.clock.get(), confirm: async () => true }); T.setSettings({ enabled: true }); return T; };

test('PA: setup B = połowa ryzyka, A+ = pełne', () => {
  const B = stub(), T = mk(B);
  const b = T.size(paSig({ riskMult: 0.5 })), a = T.size(paSig({ riskMult: 1 })), x = T.size(paSig({ riskMult: 7 }));
  assert.ok(Math.abs(a.riskAmt - 100) < 1, String(a.riskAmt)); assert.ok(Math.abs(b.riskAmt - 50) < 1, String(b.riskAmt)); assert.strictEqual(x.units, a.units, 'zły mnożnik = pełne ryzyko, nigdy więcej');
});

test('PA: break-even po 1 × SL, TP1 → zamknięcie 50% i stop na wejście, potem trailing po strukturze H1', async () => {
  const B = stub(), T = mk(B), r = await T.onSignal(paSig());
  assert.ok(r.ok); const u0 = B.positions[0].units; assert.ok(T._st().pa[5]);
  await tick(B, 1.1020); assert.strictEqual(B.amends.length, 0);
  await tick(B, 1.10202); assert.deepStrictEqual(B.amends[0], [5, 1.10002, 1.10802], 'BE po 1 × SL');
  T.paManage({ sym: 'EUR/USD', struct: { low: 1.1010, high: 1.1100 } }); B.clock.add(6000); await tick(B, 1.1030);
  assert.strictEqual(B.amends.length, 1, 'przed TP1 bez trailingu po strukturze');
  await tick(B, 1.10505); assert.deepStrictEqual(B.closes[0], [5, Math.floor(u0 / 2 / 10) * 10], 'połowa pozycji na TP1');
  assert.ok(T.status().history.some(h => h.kind === 'wyjście' && /pierwszej strefy H4/.test(h.text)));
  B.clock.add(6000); T.paManage({ sym: 'EUR/USD', struct: { low: 1.1030, high: 1.1100 } }); await new Promise(r => setImmediate(r));
  assert.deepStrictEqual(B.amends.at(-1), [5, 1.103, 1.10802], 'stop pod dołek H1');
  B.clock.add(6000); T.paManage({ sym: 'EUR/USD', struct: { low: 1.1020, high: 1.1100 } }); await new Promise(r => setImmediate(r));
  assert.deepStrictEqual(B.amends.at(-1), [5, 1.103, 1.10802], 'nigdy wstecz');
  await tick(B, 1.1060); assert.strictEqual(B.closes.length, 1, 'TP1 tylko raz');
});

test('PA: formacja przeciwna na H1 przed TP1 zamyka całość; zwykłe pozycje bez zmian', async () => {
  const B = stub(), T = mk(B); await T.onSignal(paSig()); const u0 = B.positions[0].units;
  T.paManage({ sym: 'EUR/USD', oppT: NOW - 3600e3, exitBuy: 'Outside Bar (objęcie)' }); await new Promise(r => setImmediate(r));
  assert.strictEqual(B.closes.length, 0, 'formacja sprzed wejścia nie liczy się');
  B.clock.add(3600e3); T.paManage({ sym: 'EUR/USD', oppT: NOW, exitSell: 'Fakey' }); await new Promise(r => setImmediate(r));
  assert.strictEqual(B.closes.length, 0, 'formacja w kierunku pozycji nie zamyka');
  T.paManage({ sym: 'EUR/USD', oppT: NOW, exitBuy: 'Outside Bar (objęcie)' }); await new Promise(r => setImmediate(r));
  assert.deepStrictEqual(B.closes[0], [5, u0]); assert.ok(T.status().history.some(h => /w przeciwną stronę/.test(h.text)));
  // pozycja z innego źródła: brak zarządzania PA
  const B2 = stub(), T2 = mk(B2); await T2.onSignal(paSig({ pa: undefined, riskMult: undefined }));
  T2.paManage({ sym: 'EUR/USD', oppT: NOW, exitBuy: 'Fakey' }); await new Promise(r => setImmediate(r)); assert.strictEqual(B2.closes.length, 0);
});

test('sygnał strategii PA z jednym celem używa zwykłego trailingu, bez fikcyjnego TP1', async () => {
  const B = stub(), T = mk(B);
  T.setSettings({ source: 'strat', trailOn: true });
  const r = await T.onSignal(paSig({ src: 'strat', strat: 'pa', riskMult: undefined,
    pa: { pattern: 'inside', name: 'Inside Bar', tp: 1.10802, rr: 4 } }));
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(T._st().pa[5], undefined);
  assert.ok(T._st().trail[5]); assert.ok(!T._st().trail[5].pa);
  T.paManage({ sym: 'EUR/USD', oppT: NOW, exitBuy: 'Fakey' });
  await tick(B, 1.10202);
  assert.strictEqual(B.closes.length, 0);
  assert.deepStrictEqual(B.amends[0], [5, 1.10052, 1.10802]);
});

test('ręcznie z Kwotowań: zawsze z potwierdzeniem (także w automacie), bez filtra źródła i pewności', async () => {
  const B = stub(); let asked = 0;
  const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-man-')), broker: B, now: () => B.clock.get(), confirm: async () => { asked++; return true; } });
  T.setSettings({ enabled: true, source: 'strat', exec: 'auto', minConf: 0.9 });
  const r = await T.onSignal(paSig({ src: 'manual', conf: 0.3, passH4: false, pa: undefined, riskMult: undefined, stratName: 'Ręcznie (Kwotowania) · Swing H4' }));
  assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(asked, 1, 'okienko potwierdzenia mimo automatu');
  assert.ok(T.status().history.some(h => /ręcznie z Kwotowań/.test(h.text)));
  // sygnał z sieci przy źródle „strategie” dalej pomijany
  assert.match((await T.onSignal(paSig({ sym: 'EUR/USD' }))).skip, /źródło/);
  // odmowa w okienku = brak zlecenia
  const B2 = stub(), T2 = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-man-')), broker: B2, now: () => B2.clock.get(), confirm: async () => false });
  T2.setSettings({ enabled: true }); assert.strictEqual((await T2.onSignal(paSig({ src: 'manual' }))).skip, 'nie potwierdzono'); assert.strictEqual(B2.positions.length, 0);
  // handel aplikacji wyłączony (np. handluje serwer VPS): zlecenie ręczne z potwierdzeniem, osobna etykieta SGFX-M, bez trailingu i zarządzania
  let asked3 = 0;
  const B3 = stub(), T3 = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-man-')), broker: B3, now: () => B3.clock.get(), confirm: async () => { asked3++; return true; } });
  B3.positions.push({ id: 9, sym: 'EUR/USD', side: 'SELL', units: 1000, price: 1.1, sl: 1.11, tp: 1.09, label: 'SGFX', comment: 'SGFX VPS 7' }); // pozycja serwera na tej samej parze
  const r3 = await T3.onSignal(paSig({ src: 'manual', pa: undefined, riskMult: undefined }));
  assert.ok(r3.ok, JSON.stringify(r3)); assert.strictEqual(asked3, 1);
  const m3 = B3.positions.find(p => p.label === 'SGFX-M'); assert.ok(m3, 'etykieta SGFX-M');
  assert.ok(!T3._st().trail[m3.id] && !T3._st().pa[m3.id], 'bez trailingu i zarządzania');
  assert.ok(!T3.status().positions.some(p => p.id === m3.id), 'nie jest pozycją handlu aplikacji (limity, zamiana)');
  assert.deepStrictEqual(T3.wallet().positions.map(p => p.by).sort(), ['aplikacja (ręcznie)', 'serwer']);
  assert.strictEqual(T3.status().settings.enabled, false, 'handel aplikacji dalej wyłączony');
  assert.ok((await T3.onSignal(paSig({ src: 'manual', pa: undefined, riskMult: undefined }))).ok, 'dobranie: druga ręczna na tej samej parze');
  assert.strictEqual(B3.positions.filter(p => p.label === 'SGFX-M').length, 2);
  // sygnał strategii albo sieci przy wyłączonym handlu: nadal nic
  assert.strictEqual((await T3.onSignal(paSig())).skip, 'handel wyłączony');
  // serwer (origin VPS) nie przyjmuje zleceń ręcznych przy wyłączonym handlu
  const B4 = stub(), T4 = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-man-')), broker: B4, origin: 'VPS', now: () => B4.clock.get(), confirm: async () => true });
  assert.strictEqual((await T4.onSignal(paSig({ src: 'manual' }))).skip, 'handel wyłączony');
});

test('Portfel/Dziennik: zamknięte z historii cTradera (także pozycje serwera), kolumna „kto”', () => {
  const B = stub(), T = mk(B), t = B.clock.get();
  B.closedHist = [{ t, acc: 1, sym: 'USD/CAD', side: 'SELL', units: 24000, entry: 1.4456, exit: 1.44366, pips: 19.4, pnl: 30.82, label: 'SGFX', comment: 'SGFX VPS 12' },
    { t: t - 1000, acc: 1, sym: 'EUR/USD', side: 'BUY', units: 1000, pnl: -5, label: 'SGFX-M', comment: 'SGFX M 3' },
    { t: t - 2000, acc: 1, sym: 'EUR/USD', side: 'BUY', units: 1000, pnl: 7, label: '', comment: '' },
    { t: t - 3000, acc: 2, sym: 'EUR/USD', side: 'BUY', units: 1000, pnl: 99, label: 'SGFX', comment: 'SGFX 1' }];
  const W = T.wallet();
  assert.deepStrictEqual(W.closed.map(c => c.by), ['serwer', 'aplikacja (ręcznie)', 'ręcznie'], 'tylko bieżące konto');
  assert.strictEqual(W.stats.all.n, 2, 'wynik aplikacji: serwer + ręczne z aplikacji, bez ręcznych spoza aplikacji');
  assert.strictEqual(W.stats.all.pnl, 25.82);
  assert.deepStrictEqual(W.closed.map(c => c.strat), [null, null, null], 'bez znacznika strategii (stare zlecenia, ręczne)');
  B.closedHist[0].comment = 'SGFX VPS 12 S:pa'; B.closedHist[1].comment = 'SGFX M 3 S:pa';
  assert.deepStrictEqual(T.wallet().closed.map(c => c.strat), ['Price Action', null, null], 'kolumna „strategia”: tylko zlecenia automatu');
});

test('komentarz zlecenia automatu zawiera strategię (S:<id>), ręczne bez niej', async () => {
  const { stratOf } = require('../trader');
  assert.strictEqual(stratOf('SGFX VPS DT 1700000000000 5 S:dt'), 'Daytrading');
  assert.strictEqual(stratOf('SGFX VPS 9 S:grid'), 'Swing H4');
  assert.strictEqual(stratOf('SGFX VPS 9 S:xyz'), null);
  assert.strictEqual(stratOf('SGFX 9'), null);
  const B = stub(), seen = [], pm = B.placeMarket; B.placeMarket = async x => { seen.push(x.comment); return pm(x); };
  const T = mk(B); assert.ok((await T.onSignal(paSig({ profile: 'pa' }))).ok);
  assert.strictEqual(seen[0], 'SGFX 1 S:pa', 'wejście z sieci: strategia profilu');
  assert.strictEqual(stratOf(seen[0]), 'Price Action');
});

test('zlecenia ręczne bez potwierdzenia: tylko demo, przy włączonym i wyłączonym handlu', async () => {
  let asked = 0;
  const B = stub(), T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-nc-')), broker: B, now: () => B.clock.get(), confirm: async () => { asked++; return true; } });
  assert.strictEqual(T.noAsk(), false, 'domyślnie z potwierdzeniem');
  T.setSettings({ manualNoConfirm: true });
  assert.strictEqual(T.noAsk(), true);
  const r = await T.onSignal(paSig({ src: 'manual', pa: undefined, riskMult: undefined })); // handel wyłączony → SGFX-M
  assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(asked, 0, 'bez okienka (demo, wyłączony handel)');
  const B2 = stub(), T2 = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-nc-')), broker: B2, now: () => B2.clock.get(), confirm: async () => { asked++; return true; } });
  T2.setSettings({ enabled: true, manualNoConfirm: true });
  assert.ok((await T2.onSignal(paSig({ src: 'manual', pa: undefined, riskMult: undefined }))).ok); assert.strictEqual(asked, 0, 'bez okienka (demo, włączony handel)');
  assert.ok((await T2.onSignal(paSig({ id: 2, src: 'manual', pa: undefined, riskMult: undefined }))).ok, 'dobranie przy włączonym handlu');
  assert.match((await T2.onSignal(paSig({ id: 3 }))).skip || '', /otwartą pozycję|źródło|pewność/, 'sygnał automatu nadal: jedna pozycja na parę');
  // sygnał nie-ręczny przy wykonaniu „potwierdzaj” dalej pyta
  const B3 = stub(), T3 = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-nc-')), broker: B3, now: () => B3.clock.get(), confirm: async () => { asked++; return false; } });
  T3.setSettings({ enabled: true, manualNoConfirm: true, exec: 'confirm' });
  await T3.onSignal(paSig()); assert.strictEqual(asked, 1, 'sygnał sieci nadal z potwierdzeniem');
  // konto live: zawsze z potwierdzeniem
  B.account.isLive = true; assert.strictEqual(T.noAsk(), false);
});
