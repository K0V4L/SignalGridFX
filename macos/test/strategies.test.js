// Strategie: Swing H4 (domyślna), scalping M5 i poranne wybicie sesji londyńskiej — reguły, koszty, wyjście po czasie, backtest, dziennik, handel.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const FX = require('../shared/fx.js'), MARKET = require('../shared/market.js'), BT = require('../shared/backtest.js'), STRAT = require('../shared/strategies.js');
globalThis.FX = FX; globalThis.STRAT = STRAT;
const { JOURNAL: J } = require('../../web/journal.js');
const { createTrader } = require('../trader');

const M15 = 15 * 60e3, M5x = 5 * 60e3;
// Dzień londyński: noc 00:00–08:00 w zakresie [lo, hi], potem świece według funkcji close(k) (k = numer świecy od 08:00, otwarcia sesji).
function londonDay(y, m, d, { lo = 1.1000, hi = 1.1020, after = k => 1.1010, prevDays = 1, flat = false } = {}) {
  const day0 = MARKET.at('Europe/London', y, m, d, 0, 0), bars = [];
  let t = day0 - prevDays * 86400e3, px = 1.1010;
  for (; t < day0; t += M15) { const c = 1.1010 + Math.sin(t / 3.6e6) * 0.0006; bars.push({ t, o: px, h: Math.max(px, c) + 0.0002, l: Math.min(px, c) - 0.0002, c }); px = c; }
  for (let k = 0; k < 32; k++, t += M15) { const c = flat ? 1.1010 + 0.0004 * Math.sin(k) : lo + (hi - lo) * (0.5 + 0.45 * Math.sin(k)); bars.push({ t, o: px, h: k === 3 ? hi : Math.min(hi, Math.max(px, c) + 0.0001), l: k === 5 ? lo : Math.max(lo, Math.min(px, c) - 0.0001), c }); px = c; }
  for (let k = 0; k < 40; k++, t += M15) { const c = after(k); bars.push({ t, o: px, h: Math.max(px, c) + 0.0001, l: Math.min(px, c) - 0.0001, c }); px = c; }
  return { bars, day0, i07: bars.findIndex(b => b.t === day0 + 8 * 3600e3) };
}

test('lista strategii: Swing H4 domyślna, scalping na M1, wybicie na M15', () => {
  assert.strictEqual(STRAT.DEFAULT, 'grid'); assert.deepStrictEqual(STRAT.LIST.map(s => s.id), ['grid', 'sx', 'london', 'dt', 'pa']);
  assert.deepStrictEqual(STRAT.forTf('M1').map(s => s.id), ['sx']); assert.deepStrictEqual(STRAT.forTf('M5'), []); assert.strictEqual(STRAT.get('sx').lookback, 1500);
  assert.strictEqual(STRAT.get('nieznana').id, 'grid'); assert.strictEqual(STRAT.get('sx').tf, 'M1'); assert.strictEqual(STRAT.get('london').tf, 'M15');
  assert.strictEqual(STRAT.get('scalp').id, 'sx', 'stary Scalping M5 → nowy'); assert.strictEqual(STRAT.get('scalp2').id, 'sx', 'stary Scalping M5 v2 → nowy');
  assert.deepStrictEqual(STRAT.forTf('M15').map(s => s.id), ['grid', 'london', 'dt', 'pa']);
});

test('Swing H4 przez strategie = dotychczasowe reguły (próg, SL 1,5×ATR, TP 3×SL)', () => {
  const bars = BT.synthBars('EUR/USD', 'M15', Date.UTC(2026, 1, 2), Date.UTC(2026, 2, 2), 7), S = FX.series(bars), at = STRAT.prepare('grid', bars);
  let n = 0;
  for (let i = 0; i < bars.length; i++) { const s = S[i], g = at(i);
    if (!s || Math.abs(s.score) <= FX.CFG.threshold) { assert.strictEqual(g, null); continue; }
    n++; assert.strictEqual(g.side, s.score > 0 ? 'BUY' : 'SELL'); assert.ok(Math.abs(g.slDist - 1.5 * s.atr) < 1e-12); assert.ok(Math.abs(g.tpDist - 3 * g.slDist) < 1e-12); assert.strictEqual(g.exp, null); }
  assert.ok(n > 5);
});

test('wybicie londyńskie (zima): pierwsze zamknięcie nad zakresem nocy, SL w środku zakresu, TP 2×SL, wyjście 16:00', () => {
  const { bars, i07 } = londonDay(2026, 11, 15, { after: k => k < 2 ? 1.1012 : 1.1026 + k * 0.00005 });
  const at = STRAT.prepare('london', bars), hits = bars.map((_, i) => at(i)).map((s, i) => s && { i, s }).filter(Boolean);
  assert.strictEqual(hits.length, 1, 'najwyżej jeden sygnał dziennie'); const { i, s } = hits[0];
  assert.strictEqual(i, i07 + 2); assert.strictEqual(s.side, 'BUY');
  assert.ok(Math.abs(s.slDist - Math.max(bars[i].c - 1.1010, s.atr)) < 1e-9); assert.ok(Math.abs(s.atr - FX.atr(bars, 14)[i07 - 1]) < 1e-12, 'ATR z końca nocy'); assert.ok(Math.abs(s.tpDist - 2 * s.slDist) < 1e-12);
  assert.strictEqual(new Date(s.exp).toISOString(), '2026-12-15T16:00:00.000Z');
  // nic przed 08:00 ani po 11:00
  const late = londonDay(2026, 11, 15, { after: k => k < 12 ? 1.1012 : 1.1030 }), atL = STRAT.prepare('london', late.bars);
  assert.strictEqual(late.bars.map((_, i) => atL(i)).filter(Boolean).length, 0);
});

test('wybicie londyńskie (lato, czas BST): zakres liczony od 23:00 UTC, SPRZEDAJ pod zakresem, wyjście 15:00 UTC', () => {
  const { bars, day0, i07 } = londonDay(2026, 6, 14, { after: k => 1.0994 - k * 0.00005 });
  assert.strictEqual(new Date(day0).toISOString(), '2026-07-13T23:00:00.000Z');
  const at = STRAT.prepare('london', bars), s = at(i07);
  assert.ok(s, 'sygnał na pierwszej świecy po 08:00 (otwarcie sesji)'); assert.strictEqual(s.side, 'SELL'); assert.strictEqual(new Date(s.exp).toISOString(), '2026-07-14T15:00:00.000Z');
  for (let i = i07 + 1; i < bars.length; i++) assert.strictEqual(at(i), null);
});

test('wybicie londyńskie: za wąski albo za szeroki zakres nocy = brak sygnału', () => {
  const ok = londonDay(2026, 11, 15, { lo: 1.1000, hi: 1.1020, flat: true, after: k => 1.1030 });
  assert.strictEqual(ok.bars.map((_, i) => STRAT.prepare('london', ok.bars)(i)).filter(Boolean).length, 1, 'zakres w normie: jest sygnał');
  const wide = londonDay(2026, 11, 15, { lo: 1.0960, hi: 1.1120, flat: true, after: k => 1.1130 });
  assert.strictEqual(wide.bars.map((_, i) => STRAT.prepare('london', wide.bars)(i)).filter(Boolean).length, 0, 'za szeroki');
  const narrow = londonDay(2026, 11, 15, { lo: 1.1008, hi: 1.1012, after: k => 1.1016 + 0.002 * Math.sin(k * 2) });
  assert.strictEqual(narrow.bars.map((_, i) => STRAT.prepare('london', narrow.bars)(i)).filter(Boolean).length, 0, 'za wąski względem ATR');
});

test('scalping M1: sygnały na wszystkich parach (bez ograniczenia par), o każdej porze, od 70 pkt; SL 1,2×ATR i 2,5–5 pips, TP ≥ 1,5R', () => {
  let n = 0, nx = 0; const hours = new Set();
  for (const seed of [3, 4, 9]) {
    const bars = BT.synthBars('EUR/USD', 'M1', Date.UTC(2026, 1, 2), Date.UTC(2026, 1, 20), seed), at = STRAT.prepare('sx', bars, 'M1', { sym: 'EUR/USD' }), A = FX.atr(bars, 14);
    for (let i = 0; i < bars.length; i++) { const s = at(i); if (!s) continue; n++; hours.add(MARKET.local('Europe/Warsaw', bars[i].t).min / 60 | 0);
      assert.ok(s.slDist >= 1.2 * A[i] - 1e-12 && s.slDist >= 2.5e-4 - 1e-12 && s.slDist <= 5e-4 + 1e-12, String(s.slDist));
      assert.ok(s.tpDist >= 1.5 * s.slDist - 1e-12 && s.tpDist <= 3 * s.slDist + 1e-12);
      assert.ok(Math.abs(s.score) >= 0.7); assert.strictEqual(s.grade, Math.abs(s.score) >= 0.85 ? 'A+' : 'B'); assert.strictEqual(s.riskMult, s.grade === 'A+' ? 1 : 0.5);
      assert.strictEqual(s.exp, bars[i].t + 60e3 + 60 * 60e3); }
    const cross = BT.synthBars('EUR/JPY', 'M1', Date.UTC(2026, 1, 2), Date.UTC(2026, 1, 6), seed), atX = STRAT.prepare('sx', cross, 'M1', { sym: 'EUR/JPY' });
    nx += cross.map((_, i) => atX(i)).filter(Boolean).length;
  }
  assert.ok(nx > 0, 'EUR/JPY też dostaje sygnały (prośba użytkownika 17.12.2026)');
  assert.ok(n >= 20, 'za mało sygnałów: ' + n); assert.ok(hours.size >= 8, 'sygnały o różnych porach dnia (bez limitu godzin): ' + [...hours]);
});

test('scalping M1: macierz wejścia — struktura (objęcie przy EMA21) 35, kontekst VWAP+EMA200 25 albo 13, zmienność 7; blokada pod VWAP; o każdej porze', () => {
  // trend wzrostowy na M1, korekta do EMA21, potem objęcie wzrostowe
  const t0 = MARKET.at('Europe/Warsaw', 2026, 11, 15, 3, 0), bars = []; let px = 1.1000;
  for (let k = 0; k < 400; k++) { const c = px + 0.00004 + 0.00002 * Math.sin(k); bars.push({ t: t0 + k * 60e3, o: px, h: Math.max(px, c) + 0.00007, l: Math.min(px, c) - 0.00007, c }); px = c; }
  for (let k = 0; k < 5; k++) { const c = px - 0.00008; bars.push({ t: t0 + bars.length * 60e3, o: px, h: px + 0.00002, l: c - 0.00002, c }); px = c; }
  const M = STRAT.sxModel(bars, 'M1', { sym: 'EUR/USD' }), j = bars.length - 1, e21 = M.e21[j];
  const lo = Math.min(bars[j].l, e21 - 0.00002), o = bars[j].c - 0.00001, c = bars[j].o + 0.00006;
  bars.push({ t: t0 + bars.length * 60e3, o, h: c + 0.00002, l: lo, c });
  const M2 = STRAT.sxModel(bars, 'M1', { sym: 'EUR/USD' }), i = bars.length - 1, s = M2.score(i, 1);
  assert.strictEqual(s.gates.length, 0, 'o 3:00 w nocy bramki otwarte: ' + s.gates);
  assert.ok([13, 25].includes(s.pts.ctx), s.txt.ctx); assert.strictEqual(s.pts.str, 35, s.txt.str); assert.strictEqual(s.pts.vol, 7, s.txt.vol);
  assert.ok([0, 8, 20].includes(s.pts.mom), s.txt.mom); assert.ok(s.pts.ctx === 13 || s.txt.ctx.includes('EMA200'));
  const sh = M2.score(i, -1); assert.strictEqual(sh.total, 0); assert.ok(sh.veto.some(v => v.includes('VWAP')), 'SPRZEDAJ nad VWAP = blokada');
});

test('scalping M1: macierz wyjścia — EMA21/VWAP 100, knot 45, Stochastic 30, brak ruchu (4 świece) 25; ≥ 75 całość, 50–74 połowa', () => {
  const e = (o = {}) => ({ t: 0, o: 1.1, h: 1.101, l: 1.099, c: 1.1005, e21: 1.1, vwap: 1.099, wickBuy: false, wickSell: false, stBuy: false, stSell: false, ...o });
  assert.deepStrictEqual(STRAT.sxExit(e(), 'BUY').act, null);
  assert.strictEqual(STRAT.sxExit(e({ c: 1.0995 }), 'BUY').act, 'close', 'zamknięcie pod EMA21');
  assert.strictEqual(STRAT.sxExit(e({ e21: 1.098, c: 1.0985 }), 'BUY').act, 'close', 'zamknięcie pod VWAP');
  assert.strictEqual(STRAT.sxExit(e({ wickBuy: true }), 'BUY').act, null, 'sam knot 45');
  assert.strictEqual(STRAT.sxExit(e({ wickBuy: true, stBuy: true }), 'BUY').score, 75); assert.strictEqual(STRAT.sxExit(e({ wickBuy: true, stBuy: true }), 'BUY').act, 'close');
  assert.strictEqual(STRAT.sxExit(e({ wickBuy: true }), 'BUY', { bars: 4, stale: 4 }).act, 'half', '45 + 25 = 70');
  assert.strictEqual(STRAT.sxExit(e({ stBuy: true }), 'BUY', { bars: 6, stale: 5 }).act, 'half', '30 + 25 = 55');
  assert.strictEqual(STRAT.sxExit(e({ stBuy: true }), 'BUY', { bars: 6, stale: 3 }).act, null);
  assert.strictEqual(STRAT.sxExit(e({ wickBuy: true, stBuy: true }), 'SELL').act, 'close', 'SPRZEDAJ: cena nad EMA21 i VWAP');
  const T = { best: 1.1 }; STRAT.sxTrack(T, 'BUY', { h: 1.1002 }); STRAT.sxTrack(T, 'BUY', { h: 1.1001 }); STRAT.sxTrack(T, 'BUY', { h: 1.1001 });
  assert.deepStrictEqual([T.bars, T.stale, T.best], [3, 2, 1.1002]);
});
test('koszty: wybicie pomija sygnał, gdy spread + prowizja > 15% SL; scalping M1 i Signal Grid bez tego limitu', () => {
  assert.strictEqual(STRAT.costOk('sx', 2.5, 1), true, 'scalping M1: bramka kosztów to spread ≤ 0,2 i ATR ≥ 1,2 (bez limitu udziału w SL)'); assert.strictEqual(STRAT.get('sx').maxSpread, 0.2);
  assert.strictEqual(STRAT.costOk('london', 10, 1.6), false); assert.strictEqual(STRAT.costOk('london', 12, 1.6), true);
  assert.strictEqual(STRAT.costOk('grid', 1, 100), true);
});

test('backtest scalpingu M1: macierz wyjścia (WYJŚCIE, połowa + stop na wejście), wyjście po czasie, spread > 0,2 pips = brak transakcji', () => {
  const to = Date.UTC(2026, 3, 1), from = to - 14 * 86400e3; let all = 0, half = 0;
  for (const seed of [3, 4, 9]) {
    const bars = BT.synthBars('EUR/USD', 'M1', from - 2 * 86400e3, to, seed), r = BT.run({ strat: 'sx', sym: 'EUR/USD', tf: 'M1', bars, spreadPips: 0.1, from });
    assert.strictEqual(r.strat, 'sx'); all += r.A.all; assert.strictEqual(r.AT.all, 0, 'bez wariantu z trailingiem');
    for (const t of r.trades.A) { assert.ok(['TP', 'SL', 'CZAS', 'WYJŚCIE', 'KONIEC'].includes(t.res), t.res);
      const full = (t.exit - t.entry) * (t.side === 'BUY' ? 1 : -1) / 0.0001;
      if (Math.abs(t.gross - full) > 1e-6) half++; else assert.ok(Math.abs(t.pips - (full - t.comm)) < 1e-6); }
    const r2 = BT.run({ strat: 'sx', sym: 'EUR/USD', tf: 'M1', bars, spreadPips: 0.3, from });
    assert.strictEqual(r2.A.all, 0); assert.strictEqual(r2.costly, r.signals - r.muted);
  }
  assert.ok(all >= 10, 'za mało transakcji: ' + all);
  const r = BT.run({ strat: 'sx', sym: 'EUR/USD', tf: 'M1', bars: BT.synthBars('EUR/USD', 'M1', from - 2 * 86400e3, to, 4), spreadPips: 0.1, from });
  const csv = BT.summaryCsv([r], 'symulacja'); assert.ok(csv.includes('pominiete_koszt') && csv.split('\n')[1].startsWith('symulacja,Scalping M1,EUR/USD,M1'));
});

test('backtest wybicia: najwyżej jedna transakcja dziennie na parę, wejście w oknie porannym', () => {
  const to = Date.UTC(2026, 5, 1), from = to - 120 * 86400e3, bars = BT.synthBars('GBP/USD', 'M15', from - 10 * 86400e3, to, 6), h4 = BT.synthBars('GBP/USD', 'H4', from - 80 * 86400e3, to, 6);
  const r = BT.run({ strat: 'london', sym: 'GBP/USD', tf: 'M15', bars, h4, from });
  assert.ok(r.A.all > 3, String(r.A.all));
  const days = r.trades.A.map(t => { const L = MARKET.local('Europe/London', t.t); return `${L.y}-${L.m}-${L.d}`; }); assert.strictEqual(new Set(days).size, days.length);
  for (const t of r.trades.A) { const L = MARKET.local('Europe/London', t.t); assert.ok(L.min >= 8 * 60 + 15 && L.min <= 11 * 60, String(L.min));
    const LE = MARKET.local('Europe/London', t.exitT - 1); assert.ok(LE.min < 16 * 60 + 15 || t.res === 'KONIEC'); }
  const rows = BT.summaryRows([r]); assert.ok(rows.length === 4 && rows[0].strat === 'london' && rows[2].v === 'AT');
});

const mem = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const jsig = (o = {}) => ({ sym: 'EUR/USD', side: 'BUY', price: 1.10002, bid: 1.1, ask: 1.10002, spread: 0.2, comm: 0.66, conf: 0.7, score: 0.5, atr: 0.0005, live: true,
  sl: 1.09942, tp: 1.10092, slPips: 6, tpPips: 9, trendH4: true, passH4: true, muted: null, closed: false, tf: 'M1', strat: 'sx', ...o });

test('dziennik: każda strategia osobno, drogie sygnały pomijane, wyjście po czasie (CZAS)', async () => {
  J.store = mem(); J.load(); J.clear(); const now = Date.now();
  assert.strictEqual(J.record(jsig({ costly: true })), null, 'za drogi');
  const e = J.record(jsig({ exp: now + 3600e3 }), { now }); assert.ok(e && e.strat === 'sx');
  assert.strictEqual(J.record(jsig(), { now }), null, 'scalping ma już pozycję na parze');
  const g = J.record(jsig({ strat: 'grid', tf: 'M15', sl: 1.09852, tp: 1.10452, slPips: 15, tpPips: 45 }), { now }); assert.ok(g, 'Signal Grid ma własny limit');
  J.mark('EUR/USD', 1.1003, 1.10032, now + 1000); assert.strictEqual(e.st, 'open');
  for (let k = 1; k <= 60; k++) J.mark('EUR/USD', 1.1003, 1.10032, now + k * 60e3); assert.strictEqual(e.st, 'CZAS'); assert.ok(Math.abs(e.pips - ((1.1003 - 1.10002) / 0.0001 - 0.66)) < 0.01);
  assert.strictEqual(g.st, 'open', 'Signal Grid nie ma limitu czasu');
  const S = J.stats('inA', 'sx'), G = J.stats('inA', 'grid'); assert.strictEqual(S.n, 1); assert.strictEqual(S.time, 1); assert.strictEqual(S.wins, 1); assert.strictEqual(G.n, 0);
  // stary wpis bez pola strat liczy się jako Swing H4
  J.data.entries.push({ ...g, id: 999, strat: undefined, st: 'TP', pips: 44 }); assert.strictEqual(J.stats('inA').n, 1);
  // po przerwie: wyjście po czasie ze świec M1
  const t0 = Date.now() - 3 * 3600e3, e2 = J.record(jsig({ sym: 'GBP/USD', price: 1.25002, bid: 1.25, ask: 1.25002, sl: 1.24942, tp: 1.25092, exp: t0 + 120e3 }), { now: t0 });
  await J.catchUp(async () => [{ t: t0 + 60e3, o: 1.25, h: 1.2501, l: 1.2499, c: 1.2500 }, { t: t0 + 120e3, o: 1.25, h: 1.2502, l: 1.2499, c: 1.2501 }], Date.now());
  assert.strictEqual(e2.st, 'CZAS'); assert.strictEqual(e2.exitT, t0 + 120e3, 'pierwsza świeca, której koniec sięga limitu'); assert.ok(J.csv().split('\n')[0].includes('strategia'));
});

test('handel: drogi sygnał pomijany, pozycja z limitem czasu zamykana po jego upływie', async () => {
  const NOW = Date.UTC(2026, 11, 15, 14, 0); let clock = NOW;
  const B = { account: { id: 111, login: 9001, isLive: false }, ccy: 'USD', balance: 10000, moneyDigits: 2, positions: [], closes: [], ls: {},
    symbols: { 'EUR/USD': { id: 1, digits: 5, pip: 0.0001, minVolume: 1000, stepVolume: 1000, maxVolume: 1e10 } }, bySymId: { 1: 'EUR/USD' }, quotes: { 'EUR/USD': { bid: 1.1, ask: 1.10002 } },
    on(e, f) { (B.ls[e] = B.ls[e] || []).push(f); }, connected: () => true, mids: () => ({ 'EUR/USD': 1.10001 }), reconcile: async () => B.positions,
    placeMarket: async x => { const p = { id: 701, sym: x.sym, side: x.side, units: x.units, price: 1.10002, sl: 1.0994, tp: 1.1009, label: x.label }; B.positions.push(p); return p; },
    closePosition: async (id, units) => { B.closes.push([id, units]); B.positions = B.positions.filter(p => p.id !== id); } };
  const T = createTrader({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-s-')), broker: B, now: () => clock, confirm: async () => true });
  T.setSettings({ enabled: true, source: 'strat' }); // sygnał strategii (wejścia z sieci są domyślne)
  const base = { id: 1, sym: 'EUR/USD', side: 'BUY', price: 1.10002, bid: 1.1, ask: 1.10002, conf: 0.7, sl: 1.09942, tp: 1.10092, slPips: 6, tpPips: 9, live: true, passH4: true, trendH4: true, muted: null, closed: false, strat: 'sx', stratName: 'Scalping M1' };
  assert.match((await T.onSignal({ ...base, costly: true, costShare: 0.3 })).skip, /za drogo/);
  const r = await T.onSignal({ ...base, exp: NOW + 3600e3 }); assert.ok(r.ok, JSON.stringify(r));
  await T.poll(); assert.strictEqual(B.closes.length, 0);
  clock = NOW + 3600e3 + 1; await T.poll(); assert.deepStrictEqual(B.closes, [[701, r.pos.units]]);
  assert.ok(T.status().history.some(h => h.kind === 'czas'));
});

// ===== narzędzia M5 =====
test('dzień handlowy zaczyna się o 17:00 czasu nowojorskiego (zima i lato)', () => {
  assert.strictEqual(STRAT.tradingDay(Date.UTC(2026, 11, 15, 21, 55)), STRAT.tradingDay(Date.UTC(2026, 11, 15, 10)));
  assert.notStrictEqual(STRAT.tradingDay(Date.UTC(2026, 11, 15, 22, 0)), STRAT.tradingDay(Date.UTC(2026, 11, 15, 21, 55)));
  assert.notStrictEqual(STRAT.tradingDay(Date.UTC(2026, 6, 14, 21, 0)), STRAT.tradingDay(Date.UTC(2026, 6, 14, 20, 55)), 'lato: 21:00 UTC');
});

test('filtr H4: scalping go pomija, Swing H4 i London go używają', () => {
  const down = { up: false };
  assert.strictEqual(STRAT.usesH4('sx'), false);
  assert.strictEqual(STRAT.usesH4('grid'), true); assert.strictEqual(STRAT.usesH4('london'), true);
  assert.strictEqual(STRAT.h4Pass('sx', 'BUY', down), true); assert.strictEqual(STRAT.h4Pass('sx', 'BUY', null), true);
  assert.strictEqual(STRAT.h4Pass('grid', 'BUY', down), false); assert.strictEqual(STRAT.h4Pass('london', 'SELL', down), true);
});
