'use strict';
const test = require('node:test'), assert = require('node:assert');
// Daytrading (prośba użytkownika 16.12.2026): macierz wejścia M15 (kierunek dnia 25, setup 35, wolumen 15, momentum 15, sesja 10),
// okna sesji Londyn 07–11 / Nowy Jork 09:30–12:30, wyjście z macierzy i bez pozycji na noc (16:55 NY). Wszystko na danych syntetycznych.
const STRAT = require('../shared/strategies.js'), BT = require('../shared/backtest.js'), SCHED = require('../shared/schedule.js'), MARKET = require('../shared/market.js');
const M15 = 15 * 60e3, H4 = 240 * 60e3;
// kilka dni łagodnego trendu, dziś 07:00–08:00 Londyn wąska konsolidacja (zakres otwarcia), o 08:00 świeca wybicia
function scen({ up = true, vol = 400, end = Date.UTC(2026, 11, 16, 8, 0) } = {}) {
  const bars = [], d = up ? 1 : -1; let px = 1.1;
  for (let t = Date.UTC(2026, 11, 7); t < end; t += M15) { const dow = new Date(t).getUTCDay(); if (dow === 0 || dow === 6) continue;
    const k = bars.length, o = px, c = o + d * 0.00006 + Math.sin(k / 6) * 0.000075; bars.push({ t, o, h: Math.max(o, c) + 0.00015, l: Math.min(o, c) - 0.00015, c, v: 100 }); px = c; }
  const n = bars.length, base = bars[n - 5].c;
  for (let j = n - 4; j < n; j++) { const o = base + (j % 2 ? 0.0002 : -0.0001), c = base + (j % 2 ? -0.0001 : 0.0002); bars[j] = { t: bars[j].t, o, h: Math.max(o, c) + 0.0002, l: Math.min(o, c) - 0.0002, c, v: 100 }; }
  const hi = Math.max(...bars.slice(n - 4).map(b => b.h)), lo = Math.min(...bars.slice(n - 4).map(b => b.l));
  const o = d > 0 ? hi - 0.0001 : lo + 0.0001, c = d > 0 ? hi + 0.0004 : lo - 0.0004;
  bars.push({ t: end, o, h: Math.max(o, c) + 0.0001, l: Math.min(o, c) - 0.0001, c, v: vol });
  return { bars, hi, lo };
}
const h4of = (up, t1) => { const out = []; let px = 1.05; for (let k = 120; k >= 1; k--) { const o = px, c = o + (up ? 1 : -1) * 0.0004; out.push({ t: Math.floor(t1 / H4) * H4 - k * H4, o, h: Math.max(o, c), l: Math.min(o, c), c }); px = c; } return out; };

test('daytrading: na liście strategii, M15, bez filtra H4 strategii i bez trailingu ATR, poza harmonogramem', () => {
  const s = STRAT.get('dt'); assert.strictEqual(s.tf, 'M15'); assert.strictEqual(s.noTrail, true); assert.strictEqual(STRAT.usesH4('dt'), false);
  assert.ok(!SCHED.STEPS.some(x => x.id === 'dt')); assert.strictEqual(STRAT.allows('dt', 'US500'), true, 'instrumenty dodatkowe także w Daytradingu (16.12.2026)'); assert.strictEqual(STRAT.allows('dt', 'EUR/USD'), true);
});

test('daytrading: wybicie z zakresu otwarcia Londynu z wolumenem, H1 i H4 zgodne → A+ (KUP i SPRZEDAJ)', () => {
  for (const up of [true, false]) {
    const { bars, hi, lo } = scen({ up }), z = STRAT.dtState(bars, { sym: 'EUR/USD', h4: h4of(up, bars[bars.length - 1].t) }), s = z.s;
    assert.strictEqual(s.side, up ? 'BUY' : 'SELL'); assert.strictEqual(s.setup.id, 'brk'); assert.strictEqual(s.pts.setup, 35); assert.strictEqual(s.pts.dir, 25);
    assert.strictEqual(s.pts.vol, 15, 'wolumen 4 × średnia'); assert.strictEqual(s.pts.ses, 10, 'pierwsze 2 h okna'); assert.deepStrictEqual(s.gates, []); assert.deepStrictEqual(s.veto, []);
    assert.ok(s.total >= 85 && s.grade === 'A+', `${s.total}`); assert.strictEqual(z.ses.id, 'LON'); assert.ok(Math.abs(z.or.h - hi) < 1e-9 && Math.abs(z.or.l - lo) < 1e-9);
    assert.ok(s.slDist >= s.atr - 1e-12 && s.slDist <= 2.5 * s.atr + 1e-12); assert.ok(Math.abs(s.tpDist - 3 * s.slDist) < 1e-12); assert.ok(Math.abs(s.tp1 - 1.5 * s.slDist) < 1e-12);
    const sig = STRAT.prepare('dt', bars, 'M15', { sym: 'EUR/USD', h4: h4of(up, bars[bars.length - 1].t) })(bars.length - 1);
    assert.ok(sig && sig.dt.grade === 'A+' && sig.riskMult === 1 && sig.dt.tp1R === 1.5);
    assert.ok(sig.exp <= bars[bars.length - 1].t + M15 + 6 * 3600e3, 'najpóźniej po 6 h');
  }
});

test('daytrading: H4 przeciw → weto (bez sygnału); słaby wolumen → mniej punktów (B, połowa ryzyka)', () => {
  const { bars } = scen({ up: true }), T = bars[bars.length - 1].t;
  const z = STRAT.dtState(bars, { sym: 'EUR/USD', h4: h4of(false, T) }); assert.ok(z.s.veto.includes('pod prąd H4')); assert.strictEqual(z.s.grade, null);
  assert.strictEqual(STRAT.prepare('dt', bars, 'M15', { sym: 'EUR/USD', h4: h4of(false, T) })(bars.length - 1), null);
  const w = scen({ up: true, vol: 100 }), y = STRAT.dtState(w.bars, { sym: 'EUR/USD', h4: h4of(true, T) }).s;
  assert.strictEqual(y.pts.vol, 0); assert.ok(y.total >= 70 && y.total < 85 && y.grade === 'B', `${y.total}`);
  assert.strictEqual(STRAT.prepare('dt', w.bars, 'M15', { sym: 'EUR/USD', h4: h4of(true, T) })(w.bars.length - 1).riskMult, 0.5);
});

test('daytrading: każdy kierunek wymaga danych i zgodności H1 oraz H4, także powrót do średniej', () => {
  const end = Date.UTC(2026, 11, 16, 8), bars = [];
  for (let i = 399; i >= 0; i--) {
    const c = 1.1 + (399 - i) * 0.00005 + Math.sin(i / 4) * 0.00002;
    bars.push({ t: end - i * M15, o: c - 0.00002, c, h: c + 0.00015, l: c - 0.00015, v: 100 });
  }
  const prev = bars.at(-2), last = bars.at(-1), c = bars.at(-3).c;
  Object.assign(prev, { o: c, c: c - 0.002, h: c + 0.0001, l: c - 0.0021 });
  Object.assign(last, { o: prev.c, c: prev.c + 0.0003, h: prev.c + 0.0004, l: prev.c - 0.0001 });
  const score = (b, h4, d) => STRAT.dtModel(b, 'M15', { sym: 'EUR/USD', h4 }).score(b.length - 1, d);
  const good = score(bars, h4of(true, end), 1);
  assert.equal(good.setup.id, 'mr'); assert.equal(good.t1, 1); assert.equal(good.t4, 1); assert.equal(good.pts.dir, 25);
  const opposite = score(bars, h4of(false, end), 1);
  assert.equal(opposite.setup.id, 'mr'); assert.ok(opposite.veto.includes('pod prąd H4')); assert.equal(opposite.grade, null);
  const missing = score(bars, [], 1);
  assert.ok(missing.veto.includes('brak danych H4')); assert.equal(missing.grade, null);
  const short = bars.slice(-120), noH1 = score(short, h4of(true, end), 1);
  assert.ok(noH1.veto.includes('brak danych H1')); assert.equal(noH1.grade, null);
  const sell = score(bars, h4of(true, end), -1);
  assert.ok(sell.veto.includes('pod prąd H1')); assert.ok(sell.veto.includes('pod prąd H4'));
  const mirrored = bars.map(b => ({ ...b, o: 2.4 - b.o, c: 2.4 - b.c, h: 2.4 - b.l, l: 2.4 - b.h }));
  const mrSell = score(mirrored, h4of(false, end), -1);
  assert.equal(mrSell.setup.id, 'mr'); assert.equal(mrSell.t1, -1); assert.equal(mrSell.t4, -1);
  const againstSell = score(mirrored, h4of(true, end), -1);
  assert.equal(againstSell.setup.id, 'mr'); assert.ok(againstSell.veto.includes('pod prąd H4')); assert.equal(againstSell.grade, null);
});

test('dzień handlowy NY nie przeskakuje przed 17:00 przy zmianie czasu', () => {
  for (const t of [Date.UTC(2026, 2, 8, 20, 59), Date.UTC(2026, 10, 1, 21, 59)]) {
    assert.equal(STRAT.tradingDay(t), STRAT.tradingDay(t - 60e3));
    assert.notEqual(STRAT.tradingDay(t), STRAT.tradingDay(t + 60e3));
  }
});

test('daytrading: poza oknem sesji bramka zamknięta (0 pkt); okna w czasie lokalnym Londynu i Nowego Jorku', () => {
  const { bars } = scen({ up: true, end: Date.UTC(2026, 11, 16, 13, 0) }), z = STRAT.dtState(bars, { sym: 'EUR/USD' });
  assert.strictEqual(z.s.total, 0); assert.ok(z.s.gates[0].startsWith('poza oknem sesji'));
  const at = (y, m, d, h, mi) => STRAT.dtSession(Date.UTC(y, m, d, h, mi));
  assert.strictEqual(at(2026, 11, 16, 7, 15).s.id, 'LON'); assert.strictEqual(at(2026, 11, 16, 11, 15), null);
  assert.strictEqual(at(2026, 11, 16, 14, 45).s.id, 'NY', 'zimą 09:45 NY = 14:45 UTC'); assert.strictEqual(at(2026, 11, 16, 17, 45), null);
  assert.strictEqual(at(2026, 6, 15, 6, 15).s.id, 'LON', 'latem 07:15 BST = 06:15 UTC'); assert.strictEqual(at(2026, 11, 19, 8, 0), null, 'sobota');
});

test('daytrading: macierz wyjścia — EMA50 60, EMA20 30, formacja odwrotu 40, RSI 25, brak ruchu 8 świec 25; ≥ 75 całość, 50–74 połowa', () => {
  const e = o => ({ c: 1.1, e20: 1.099, e50: 1.098, rsi: 60, rsiPrev: 58, revBuy: null, revSell: null, ...o });
  assert.strictEqual(STRAT.dtExit(e(), 'BUY').act, null);
  let X = STRAT.dtExit(e({ c: 1.0975, revBuy: 'objęcie spadkowe' }), 'BUY'); assert.strictEqual(X.score, 100); assert.strictEqual(X.act, 'close');
  X = STRAT.dtExit(e({ c: 1.0985 }), 'BUY', { bars: 8, stale: 8 }); assert.strictEqual(X.score, 55); assert.strictEqual(X.act, 'half');
  X = STRAT.dtExit(e({ rsi: 78, rsiPrev: 80, revBuy: 'pin bar na szczycie' }), 'BUY'); assert.strictEqual(X.score, 65); assert.strictEqual(X.act, 'half');
  X = STRAT.dtExit(e({ c: 1.0975 }), 'BUY', { mr: true }); assert.strictEqual(X.score, 0, 'powrót do średniej: EMA się nie liczą');
  X = STRAT.dtExit(e({ c: 1.0999, revSell: 'objęcie wzrostowe' }), 'SELL'); assert.strictEqual(X.score, 100, 'SPRZEDAJ: zamknięcie nad EMA50 (60) + objęcie wzrostowe (40)');
  X = STRAT.dtExit(e({ c: 1.0975, e20: 1.098, e50: 1.099, revSell: 'objęcie wzrostowe' }), 'SELL'); assert.strictEqual(X.score, 40, 'SPRZEDAJ pod średnimi: tylko formacja');
});

test('daytrading: bez pozycji na noc — odcięcie 16:55 czasu NY (zima i lato), wejścia 16:55–17:00 blokowane jak w scalpingu', () => {
  assert.strictEqual(STRAT.dtCutoff(Date.UTC(2026, 11, 16, 10)), Date.UTC(2026, 11, 16, 21, 55));
  assert.strictEqual(STRAT.dtCutoff(Date.UTC(2026, 6, 15, 10)), Date.UTC(2026, 6, 15, 20, 55));
  assert.strictEqual(SCHED.isIntraday({ profile: 'dt' }), true); assert.strictEqual(SCHED.isIntraday({ strat: 'dt' }), true); assert.strictEqual(SCHED.isDay({ profile: 'sx' }), false);
  assert.strictEqual(SCHED.isIntraday({ profile: 'pa' }), false);
});

test('backtest daytradingu: transakcje najwyżej 6 h, zamykane przed nocą, połowa na TP1 liczona w wyniku', () => {
  const t0 = Date.UTC(2026, 0, 5), t1 = Date.UTC(2026, 5, 1), bars = BT.synthBars('EUR/USD', 'M15', t0, t1, 7), h4 = BT.synthBars('EUR/USD', 'H4', t0, t1, 8);
  const r = BT.run({ strat: 'dt', sym: 'EUR/USD', tf: 'M15', bars, h4 });
  assert.ok(r.A.n > 10, `${r.A.n}`); assert.strictEqual(r.trades.AT.length, 0, 'bez wersji z trailingiem');
  for (const x of r.trades.A) {
    assert.ok(x.exitT - x.t <= 6 * 3600e3 + 2 * M15, 'najwyżej 6 h (+ świeca)');
    const L = MARKET.local('America/New_York', x.exitT); assert.ok(!(L.min > 17 * 60 + 15 && L.min < 18 * 60), 'nie po zamknięciu dnia NY');
    const s = MARKET.local('Europe/London', x.t); assert.ok(STRAT.dtSession(x.t) || STRAT.dtSession(x.t - 1), `wejście w oknie sesji: ${s.min}`);
  }
});
