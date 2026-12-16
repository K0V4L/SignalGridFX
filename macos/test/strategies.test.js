// Strategie: Swing H4 (domyślna), scalping M5 i poranne wybicie sesji londyńskiej — reguły, koszty, wyjście po czasie, backtest, dziennik, handel.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const FX = require('../shared/fx.js'), MARKET = require('../shared/market.js'), BT = require('../shared/backtest.js'), STRAT = require('../shared/strategies.js');
globalThis.FX = FX; globalThis.STRAT = STRAT;
const { JOURNAL: J } = require('../../web/journal.js');
const { createTrader } = require('../trader');

const M15 = 15 * 60e3;
// Dzień londyński: noc 00:00–07:00 w zakresie [lo, hi], potem świece według funkcji close(k) (k = numer świecy od 07:00).
function londonDay(y, m, d, { lo = 1.1000, hi = 1.1020, after = k => 1.1010, prevDays = 1, flat = false } = {}) {
  const day0 = MARKET.at('Europe/London', y, m, d, 0, 0), bars = [];
  let t = day0 - prevDays * 86400e3, px = 1.1010;
  for (; t < day0; t += M15) { const c = 1.1010 + Math.sin(t / 3.6e6) * 0.0006; bars.push({ t, o: px, h: Math.max(px, c) + 0.0002, l: Math.min(px, c) - 0.0002, c }); px = c; }
  for (let k = 0; k < 28; k++, t += M15) { const c = flat ? 1.1010 + 0.0004 * Math.sin(k) : lo + (hi - lo) * (0.5 + 0.45 * Math.sin(k)); bars.push({ t, o: px, h: k === 3 ? hi : Math.min(hi, Math.max(px, c) + 0.0001), l: k === 5 ? lo : Math.max(lo, Math.min(px, c) - 0.0001), c }); px = c; }
  for (let k = 0; k < 40; k++, t += M15) { const c = after(k); bars.push({ t, o: px, h: Math.max(px, c) + 0.0001, l: Math.min(px, c) - 0.0001, c }); px = c; }
  return { bars, day0, i07: bars.findIndex(b => b.t === day0 + 7 * 3600e3) };
}

test('lista strategii: Swing H4 domyślna, scalping na M5, wybicie na M15', () => {
  assert.strictEqual(STRAT.DEFAULT, 'grid'); assert.deepStrictEqual(STRAT.LIST.map(s => s.id), ['grid', 'scalp', 'scalp2', 'london', 'pa']);
  assert.deepStrictEqual(STRAT.forTf('M5').map(s => s.id), ['scalp', 'scalp2']); assert.strictEqual(STRAT.get('scalp2').lookback, 700);
  assert.strictEqual(STRAT.get('nieznana').id, 'grid'); assert.strictEqual(STRAT.get('scalp').tf, 'M5'); assert.strictEqual(STRAT.get('london').tf, 'M15');
  assert.deepStrictEqual(STRAT.forTf('M15').map(s => s.id), ['grid', 'london', 'pa']);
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
  // nic przed 07:00 ani po 10:00
  const late = londonDay(2026, 11, 15, { after: k => k < 12 ? 1.1012 : 1.1030 }), atL = STRAT.prepare('london', late.bars);
  assert.strictEqual(late.bars.map((_, i) => atL(i)).filter(Boolean).length, 0);
});

test('wybicie londyńskie (lato, czas BST): zakres liczony od 23:00 UTC, SPRZEDAJ pod zakresem, wyjście 15:00 UTC', () => {
  const { bars, day0, i07 } = londonDay(2026, 6, 14, { after: k => 1.0994 - k * 0.00005 });
  assert.strictEqual(new Date(day0).toISOString(), '2026-07-13T23:00:00.000Z');
  const at = STRAT.prepare('london', bars), s = at(i07);
  assert.ok(s, 'sygnał na pierwszej świecy po 07:00'); assert.strictEqual(s.side, 'SELL'); assert.strictEqual(new Date(s.exp).toISOString(), '2026-07-14T15:00:00.000Z');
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

test('scalping M5: tylko w sesji Londynu lub Nowego Jorku, SL 1,2×ATR, TP 1,5×SL, wyjście po 60 min', () => {
  const bars = BT.synthBars('EUR/USD', 'M5', Date.UTC(2026, 1, 2), Date.UTC(2026, 2, 28), 9), at = STRAT.prepare('scalp', bars, 'M5'), A = FX.atr(bars, 14);
  const sess = MARKET.SESSIONS.filter(s => s.id !== 'azja'); let n = 0;
  for (let i = 0; i < bars.length; i++) { const s = at(i); if (!s) continue; n++;
    const tClose = bars[i].t + 5 * 60e3;
    assert.ok(sess.some(x => MARKET.sessionOpen(x, tClose - 1)), new Date(tClose).toISOString());
    assert.ok(Math.abs(s.slDist - 1.2 * A[i]) < 1e-12); assert.ok(Math.abs(s.tpDist - 1.5 * s.slDist) < 1e-12); assert.strictEqual(s.exp, tClose + 60 * 60e3);
    assert.ok(Math.abs(s.score) >= 0.45 && Math.abs(s.score) <= 0.85); }
  assert.ok(n > 20, 'za mało sygnałów: ' + n);
});

test('koszty: scalping pomija sygnał, gdy spread + prowizja > 20% SL; Signal Grid bez tego limitu', () => {
  assert.strictEqual(STRAT.costOk('scalp', 4, 1), false); assert.strictEqual(STRAT.costOk('scalp', 6, 1), true);
  assert.strictEqual(STRAT.costOk('london', 10, 1.6), false); assert.strictEqual(STRAT.costOk('london', 12, 1.6), true);
  assert.strictEqual(STRAT.costOk('grid', 1, 100), true);
});

test('backtest scalpingu: wyjście po czasie na zamknięciu świecy, koszty, pominięte drogie sygnały', () => {
  const to = Date.UTC(2026, 3, 1), from = to - 40 * 86400e3, bars = BT.synthBars('EUR/USD', 'M5', from - 5 * 86400e3, to, 4), h4 = BT.synthBars('EUR/USD', 'H4', from - 80 * 86400e3, to, 4);
  const r = BT.run({ strat: 'scalp', sym: 'EUR/USD', tf: 'M5', bars, h4, spreadPips: 0.2, from });
  assert.strictEqual(r.strat, 'scalp'); assert.ok(r.A.all > 10, String(r.A.all));
  const byT = new Map(bars.map((b, i) => [b.t, i]));
  for (const t of r.trades.A) {
    assert.ok(Math.abs(t.pips - ((t.exit - t.entry) * (t.side === 'BUY' ? 1 : -1) / 0.0001 - t.comm)) < 1e-6);
    if (t.res === 'CZAS') { const i = byT.get(t.exitT - 5 * 60e3); assert.ok(i != null); assert.ok(Math.abs(t.exit - (t.side === 'BUY' ? bars[i].c : bars[i].c + 0.2 * 0.0001)) < 1e-12);
      assert.ok(t.exitT >= t.t + 60 * 60e3 && bars[i - 1].t + 5 * 60e3 < t.t + 60 * 60e3, 'pierwsza świeca po upływie 60 min'); }
  }
  assert.ok(r.trades.A.some(t => t.res === 'CZAS'), 'są wyjścia po czasie'); assert.strictEqual(r.A.time, r.trades.A.filter(t => t.res === 'CZAS').length);
  assert.strictEqual(r.A.wins, r.trades.A.filter(t => t.res !== 'KONIEC' && t.pips > 0).length);
  // szeroki spread: większość sygnałów odpada na kosztach
  const r2 = BT.run({ strat: 'scalp', sym: 'EUR/USD', tf: 'M5', bars, h4, spreadPips: 3, from });
  assert.ok(r2.costly > 0 && r2.A.all < r.A.all, JSON.stringify([r2.costly, r2.A.all, r.A.all]));
  const csv = BT.summaryCsv([r], 'symulacja'); assert.ok(csv.includes('pominiete_koszt') && csv.split('\n')[1].startsWith('symulacja,Scalping M5,EUR/USD,M5'));
  const md = BT.readme([r], { real: false }); assert.ok(md.includes('Scalping M5') && md.includes('spread i prowizja'));
});

test('backtest wybicia: najwyżej jedna transakcja dziennie na parę, wejście w oknie porannym', () => {
  const to = Date.UTC(2026, 5, 1), from = to - 120 * 86400e3, bars = BT.synthBars('GBP/USD', 'M15', from - 10 * 86400e3, to, 6), h4 = BT.synthBars('GBP/USD', 'H4', from - 80 * 86400e3, to, 6);
  const r = BT.run({ strat: 'london', sym: 'GBP/USD', tf: 'M15', bars, h4, from });
  assert.ok(r.A.all > 3, String(r.A.all));
  const days = r.trades.A.map(t => { const L = MARKET.local('Europe/London', t.t); return `${L.y}-${L.m}-${L.d}`; }); assert.strictEqual(new Set(days).size, days.length);
  for (const t of r.trades.A) { const L = MARKET.local('Europe/London', t.t); assert.ok(L.min >= 7 * 60 + 15 && L.min <= 10 * 60, String(L.min));
    const LE = MARKET.local('Europe/London', t.exitT - 1); assert.ok(LE.min < 16 * 60 + 15 || t.res === 'KONIEC'); }
  const rows = BT.summaryRows([r]); assert.ok(rows.length === 4 && rows[0].strat === 'london' && rows[2].v === 'AT');
});

const mem = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const jsig = (o = {}) => ({ sym: 'EUR/USD', side: 'BUY', price: 1.10002, bid: 1.1, ask: 1.10002, spread: 0.2, comm: 0.66, conf: 0.7, score: 0.5, atr: 0.0005, live: true,
  sl: 1.09942, tp: 1.10092, slPips: 6, tpPips: 9, trendH4: true, passH4: true, muted: null, closed: false, tf: 'M5', strat: 'scalp', ...o });

test('dziennik: każda strategia osobno, drogie sygnały pomijane, wyjście po czasie (CZAS)', async () => {
  J.store = mem(); J.load(); J.clear(); const now = Date.now();
  assert.strictEqual(J.record(jsig({ costly: true })), null, 'za drogi');
  const e = J.record(jsig({ exp: now + 3600e3 }), { now }); assert.ok(e && e.strat === 'scalp');
  assert.strictEqual(J.record(jsig(), { now }), null, 'scalping ma już pozycję na parze');
  const g = J.record(jsig({ strat: 'grid', tf: 'M15', sl: 1.09852, tp: 1.10452, slPips: 15, tpPips: 45 }), { now }); assert.ok(g, 'Signal Grid ma własny limit');
  J.mark('EUR/USD', 1.1003, 1.10032, now + 1000); assert.strictEqual(e.st, 'open');
  for (let k = 1; k <= 60; k++) J.mark('EUR/USD', 1.1003, 1.10032, now + k * 60e3); assert.strictEqual(e.st, 'CZAS'); assert.ok(Math.abs(e.pips - ((1.1003 - 1.10002) / 0.0001 - 0.66)) < 0.01);
  assert.strictEqual(g.st, 'open', 'Signal Grid nie ma limitu czasu');
  const S = J.stats('inA', 'scalp'), G = J.stats('inA', 'grid'); assert.strictEqual(S.n, 1); assert.strictEqual(S.time, 1); assert.strictEqual(S.wins, 1); assert.strictEqual(G.n, 0);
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
  const base = { id: 1, sym: 'EUR/USD', side: 'BUY', price: 1.10002, bid: 1.1, ask: 1.10002, conf: 0.7, sl: 1.09942, tp: 1.10092, slPips: 6, tpPips: 9, live: true, passH4: true, trendH4: true, muted: null, closed: false, strat: 'scalp', stratName: 'Scalping M5' };
  assert.match((await T.onSignal({ ...base, costly: true, costShare: 0.3 })).skip, /za drogo/);
  const r = await T.onSignal({ ...base, exp: NOW + 3600e3 }); assert.ok(r.ok, JSON.stringify(r));
  await T.poll(); assert.strictEqual(B.closes.length, 0);
  clock = NOW + 3600e3 + 1; await T.poll(); assert.deepStrictEqual(B.closes, [[701, r.pos.units]]);
  assert.ok(T.status().history.some(h => h.kind === 'czas'));
});

// ===== Scalping M5 v2 =====
const M5 = 5 * 60e3;
// świece M5 od początku dnia handlowego (17:00 NY) w zimie = 22:00 UTC; close(k) i opcjonalny wolumen
function m5Day(startUtc, n, close, vol) { const out = []; let px = close(0);
  for (let k = 0; k < n; k++) { const c = close(k), t = startUtc + k * M5; out.push({ t, o: px, h: Math.max(px, c) + 0.00005, l: Math.min(px, c) - 0.00005, c, v: vol ? vol(k) : 0 }); px = c; } return out; }

test('scalping v2: dzień handlowy zaczyna się o 17:00 czasu nowojorskiego (zima i lato)', () => {
  assert.strictEqual(STRAT.tradingDay(Date.UTC(2026, 11, 15, 21, 55)), STRAT.tradingDay(Date.UTC(2026, 11, 15, 10)));
  assert.notStrictEqual(STRAT.tradingDay(Date.UTC(2026, 11, 15, 22, 0)), STRAT.tradingDay(Date.UTC(2026, 11, 15, 21, 55)));
  assert.notStrictEqual(STRAT.tradingDay(Date.UTC(2026, 6, 14, 21, 0)), STRAT.tradingDay(Date.UTC(2026, 6, 14, 20, 55)), 'lato: 21:00 UTC');
});

test('scalping v2 na danych syntetycznych: sesje, SL 1,2×ATR, TP 1,5×SL albo do poziomu CPR (1–3×SL), wyjście po 60 min', () => {
  const sess = MARKET.SESSIONS.filter(s => s.id !== 'azja'), setups = {};
  for (const seed of [9, 3]) {
    const bars = BT.synthBars('EUR/USD', 'M5', Date.UTC(2026, 1, 2), Date.UTC(2026, 2, 28), seed), at = STRAT.prepare('scalp2', bars, 'M5'), A = FX.atr(bars, 14);
    for (let i = 0; i < bars.length; i++) { const s = at(i); if (!s) continue; setups[s.setup] = (setups[s.setup] || 0) + 1;
      const tClose = bars[i].t + M5; assert.ok(sess.some(x => MARKET.sessionOpen(x, tClose - 1)));
      assert.ok(Math.abs(s.slDist - 1.2 * A[i]) < 1e-12); assert.strictEqual(s.exp, tClose + 60 * 60e3);
      const rr = s.tpDist / s.slDist; if (s.setup === 'cpr') assert.ok(rr >= 1 - 1e-9 && rr <= 3 + 1e-9, 'TP CPR ' + rr); else assert.ok(Math.abs(rr - 1.5) < 1e-9);
      assert.ok(Math.abs(s.score) >= 0.45 && Math.abs(s.score) <= 0.85); assert.ok(s.reasons.length >= 2); }
  }
  assert.ok(setups.vwap > 5 && setups.keltner > 50 && setups.cpr > 5, JSON.stringify(setups));
});

test('scalping v2: przebicie VWAP w górę z potwierdzeniem MACD = KUP; ten sam ruch bez sesji = brak', () => {
  // dzień od 22:00 UTC: spadek, potem wzrost przez VWAP w sesji Londynu (08:00–10:00 UTC)
  const start = Date.UTC(2026, 11, 14, 22), n = 12 * 12;
  const close = k => (k < 110 ? 1.1050 - k * 0.00005 : 1.1050 - 110 * 0.00005 + (k - 110) * 0.00012) + 0.00008 * Math.sin(k * 1.7);
  const bars = m5Day(start, n, close, k => 100), at = STRAT.prepare('scalp2', bars, 'M5');
  const hits = bars.map((_, i) => at(i)).map((s, i) => s && { i, s }).filter(Boolean), v = hits.filter(h => h.s.setup === 'vwap');
  assert.ok(v.length >= 1, JSON.stringify(hits.map(h => [h.i, h.s.setup, h.s.side])));
  for (const h of v) { assert.strictEqual(h.s.side, 'BUY'); assert.ok(bars[h.i].c > bars[h.i].o); assert.match(h.s.reasons[0].name, /^Przebicie VWAP w górę/); }
  // to samo przesunięte do 02:00 UTC (Azja) = żadnego sygnału
  const asia = m5Day(start - 6 * 3600e3, n, close, k => 100), atA = STRAT.prepare('scalp2', asia, 'M5');
  const late = asia.map((_, i) => atA(i)).filter(Boolean).filter(s => s.setup === 'vwap');
  for (const s of late) assert.ok(false, 'sygnał poza sesją');
});

test('scalping v2: CPR z poprzedniego dnia (P, R1, S1), wybicie R1 w trendzie z rosnącym wolumenem tickowym', () => {
  // poprzedni dzień: H 1.1100, L 1.1000, C 1.1060 → P 1.10533, R1 1.11067, S1 1.10067
  const d0 = Date.UTC(2026, 11, 13, 22), prev = [];
  for (let k = 0; k < 288; k++) { const t = d0 + k * M5, c = k === 287 ? 1.1060 : 1.1050 + 0.0004 * Math.sin(k / 5); prev.push({ t, o: c, h: k === 100 ? 1.1100 : c + 0.0001, l: k === 200 ? 1.1000 : c - 0.0001, c, v: 50 }); }
  // dzień bieżący: trend w górę (EMA20 > EMA50) do R1 i wybicie świecą z wolumenem 4× średniej o 09:00 UTC
  const d1 = d0 + 86400e3, cur = []; let px = 1.1060;
  for (let k = 0; k < 140; k++) { const t = d1 + k * M5, brk = k === 132, c = brk ? 1.1112 : Math.min(1.1104, 1.1060 + k * 0.000035); cur.push({ t, o: px, h: Math.max(px, c) + 0.00003, l: Math.min(px, c) - 0.00003, c, v: brk ? 200 : 50 }); px = c; }
  const bars = [...prev, ...cur], at = STRAT.prepare('scalp2', bars, 'M5'), i = 288 + 132;
  assert.strictEqual(new Date(bars[i].t + M5).toISOString(), '2026-12-15T09:05:00.000Z');
  const s = at(i); assert.ok(s, 'brak sygnału'); assert.strictEqual(s.setup, 'cpr'); assert.strictEqual(s.side, 'BUY');
  assert.match(s.reasons[0].name, /Wybicie nad R1/); assert.match(s.reasons[1].name, /wolumen/);
  // bez pełnego poprzedniego dnia (mniej niż 150 świec) CPR nie działa
  const short = [...prev.slice(-100), ...cur], atS = STRAT.prepare('scalp2', short, 'M5'), sS = atS(100 + 132);
  assert.ok(!sS || sS.setup !== 'cpr');
});

test('scalping v2: evaluateLast liczy na ostatnich 700 świecach (pełny poprzedni dzień dla CPR)', () => {
  const bars = BT.synthBars('EUR/USD', 'M5', Date.UTC(2026, 1, 2), Date.UTC(2026, 1, 20), 4);
  for (let n = 700; n < 1400; n += 7) { const b = bars.slice(0, n), e = STRAT.evaluateLast('scalp2', b, 'M5'), r = STRAT.prepare('scalp2', b.slice(-700), 'M5')(699);
    assert.deepStrictEqual(e, r); }
});

test('scalpState: VWAP, Keltner, Stochastic i CPR na ostatniej świecy M5', () => {
  const bars = BT.synthBars('EUR/USD', 'M5', Date.UTC(2026, 1, 2), Date.UTC(2026, 1, 6), 7), s = STRAT.scalpState(bars);
  assert.ok(s && s.atr > 0 && s.kcUp > s.kcMid && s.kcMid > s.kcDn);
  assert.ok(s.stK >= 0 && s.stK <= 100 && s.rsi >= 0 && s.rsi <= 100);
  assert.ok(s.vwap > 0); assert.ok(s.cpr && s.cpr.r1 > s.cpr.p && s.cpr.p > s.cpr.s1);
  assert.strictEqual(STRAT.scalpState(bars.slice(0, 10)), null);
});

test('filtr H4: scalping go pomija, Swing H4 i London go używają', () => {
  const down = { up: false };
  assert.strictEqual(STRAT.usesH4('scalp'), false); assert.strictEqual(STRAT.usesH4('scalp2'), false);
  assert.strictEqual(STRAT.usesH4('grid'), true); assert.strictEqual(STRAT.usesH4('london'), true);
  assert.strictEqual(STRAT.h4Pass('scalp2', 'BUY', down), true); assert.strictEqual(STRAT.h4Pass('scalp', 'BUY', null), true);
  assert.strictEqual(STRAT.h4Pass('grid', 'BUY', down), false); assert.strictEqual(STRAT.h4Pass('london', 'SELL', down), true);
});
