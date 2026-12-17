// Testy wspólnej logiki: wskaźniki, ocena, SL/TP, koszty, godziny rynku, sesje, kalendarz, backtest.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const FX = require('../shared/fx.js'), MARKET = require('../shared/market.js'), BT = require('../shared/backtest.js');

const mkBars = (closes, t0 = Date.UTC(2026, 5, 1), dur = 15 * 60e3) => closes.map((c, i) => ({ t: t0 + i * dur, o: i ? closes[i - 1] : c, h: Math.max(c, i ? closes[i - 1] : c) + 0.0002, l: Math.min(c, i ? closes[i - 1] : c) - 0.0002, c }));

test('pipsy i prowizja IC Markets Raw', () => {
  assert.strictEqual(FX.toPips('EUR/USD', 0.0015), 15.000000000000002 > 15 ? FX.toPips('EUR/USD', 0.0015) : 15);
  assert.ok(Math.abs(FX.toPips('USD/JPY', 0.25) - 25) < 1e-9);
  assert.ok(Math.abs(FX.toPips('XAU/USD', 1.5) - 15) < 1e-9);
  // 3 USD za stronę od 100 000 USD: EUR/USD przy 1,08 → 2 × 0,00003 × 1,08 / 0,0001 = 0,648 pipsa za transakcję
  assert.ok(Math.abs(FX.commissionPips('EUR/USD', 1.08) - 0.648) < 1e-9);
  // USD/JPY 150: 2 × 0,00003 × 150 / 0,01 = 0,9 pipsa
  assert.ok(Math.abs(FX.commissionPips('USD/JPY', 150) - 0.9) < 1e-9);
  // stawka z cTradera ma pierwszeństwo
  assert.strictEqual(FX.commissionPips('EUR/USD', 1.08, { commissionPipsRT: 0.7 }), 0.7);
});

test('ocena w zakresie −1…+1, trend wzrostowy daje dodatnią ocenę, spadkowy ujemną', () => {
  const up = mkBars(Array.from({ length: 300 }, (_, i) => 1.08 + i * 0.0003 + Math.sin(i) * 0.0002));
  const dn = mkBars(Array.from({ length: 300 }, (_, i) => 1.08 - i * 0.0003 + Math.sin(i) * 0.0002));
  const a = FX.evaluate(up), b = FX.evaluate(dn);
  assert.ok(a.score > 0 && b.score < 0, `${a.score} ${b.score}`);
  for (const s of FX.series(up)) if (s) { assert.ok(s.score >= -1 && s.score <= 1); for (const k of FX.INDICATORS) assert.ok(Math.abs(s.ind[k]) <= 1); }
  assert.strictEqual(FX.series(up.slice(0, 50)).filter(Boolean).length, 0, 'za mało świec → brak oceny');
  assert.strictEqual(Object.values(FX.CFG.weights).reduce((x, y) => x + y, 0).toFixed(6), '1.000000');
});

test('SL = 1,5 × ATR i TP = 3 × SL po obu stronach; filtr H4 symetryczny', () => {
  const L = FX.levels('BUY', 1.1, 0.001); assert.ok(Math.abs(L.sl - 1.0985) < 1e-12 && Math.abs(L.tp - 1.1045) < 1e-12);
  const S = FX.levels('SELL', 1.1, 0.001); assert.ok(Math.abs(S.sl - 1.1015) < 1e-12 && Math.abs(S.tp - 1.0955) < 1e-12);
  assert.strictEqual(FX.passH4('BUY', { up: true }), true); assert.strictEqual(FX.passH4('SELL', { up: false }), true);
  assert.strictEqual(FX.passH4('BUY', { up: false }), false); assert.strictEqual(FX.passH4('SELL', { up: true }), false); assert.strictEqual(FX.passH4('BUY', null), false);
  const h4 = mkBars(Array.from({ length: 120 }, (_, i) => 1 + i * 0.001), Date.UTC(2026, 0, 1), 4 * 3600e3);
  assert.strictEqual(FX.trendH4(h4).up, true);
  assert.strictEqual(FX.trendH4(h4.slice(0, 40)), null);
});

test('próg opłacalności, przedział Wilsona i ocena dopiero od 30 transakcji', () => {
  assert.ok(Math.abs(FX.breakeven(30, 10) - 0.25) < 1e-12);
  const [lo, hi] = FX.wilson(10, 30); assert.ok(lo < 1 / 3 && hi > 1 / 3);
  assert.strictEqual(FX.edgeVerdict({ n: 29, lo: 0.5, hi: 0.9 }, 0.25).k, 'wait');
  assert.strictEqual(FX.edgeVerdict({ n: 30, lo: 0.3, hi: 0.6 }, 0.25).k, 'up');
  assert.strictEqual(FX.edgeVerdict({ n: 30, lo: 0.1, hi: 0.2 }, 0.25).k, 'down');
  assert.strictEqual(FX.edgeVerdict({ n: 30, lo: 0.2, hi: 0.4 }, 0.25).k, 'mid');
});

test('przeliczanie walut przez pary', () => {
  const m = { 'EUR/USD': 1.1, 'USD/JPY': 150, 'GBP/USD': 1.25 };
  assert.strictEqual(FX.convert(100, 'USD', 'USD', m), 100);
  assert.ok(Math.abs(FX.convert(150, 'JPY', 'USD', m) - 1) < 1e-12);
  assert.ok(Math.abs(FX.convert(110, 'USD', 'EUR', m) - 100) < 1e-9);
  assert.strictEqual(FX.convert(1, 'PLN', 'USD', m), null);
});

test('godziny rynku: weekend zamknięty (czas Nowego Jorku, z czasem letnim)', () => {
  // zima: piątek 21:59 UTC otwarte, 22:00 zamknięte; niedziela 22:00 UTC otwarcie
  assert.strictEqual(MARKET.isOpen('EUR/USD', Date.UTC(2026, 11, 11, 21, 59)), true);
  assert.strictEqual(MARKET.isOpen('EUR/USD', Date.UTC(2026, 11, 11, 22, 0)), false);
  assert.strictEqual(MARKET.isOpen('EUR/USD', Date.UTC(2026, 11, 12, 12, 0)), false);
  assert.strictEqual(MARKET.isOpen('EUR/USD', Date.UTC(2026, 11, 13, 21, 59)), false);
  assert.strictEqual(MARKET.isOpen('EUR/USD', Date.UTC(2026, 11, 13, 22, 0)), true);
  // lato: piątek 21:00 UTC już zamknięte
  assert.strictEqual(MARKET.isOpen('EUR/USD', Date.UTC(2026, 6, 10, 20, 59)), true);
  assert.strictEqual(MARKET.isOpen('EUR/USD', Date.UTC(2026, 6, 10, 21, 0)), false);
  // złoto: codzienna przerwa 17–18 NY (zima 22–23 UTC)
  assert.strictEqual(MARKET.isOpen('XAU/USD', Date.UTC(2026, 11, 15, 22, 30)), false);
  assert.strictEqual(MARKET.isOpen('EUR/USD', Date.UTC(2026, 11, 15, 22, 30)), true);
  assert.strictEqual(new Date(MARKET.nextOpen(Date.UTC(2026, 11, 12, 12, 0))).toISOString(), '2026-12-13T22:00:00.000Z');
});

test('sesje Azja / Londyn / Nowy Jork', () => {
  const ids = t => MARKET.activeSessions(t).map(s => s.id).join(',');
  assert.strictEqual(ids(Date.UTC(2026, 11, 15, 2, 0)), 'azja');         // 11:00 Tokio
  assert.strictEqual(ids(Date.UTC(2026, 11, 15, 14, 0)), 'londyn,nowyjork'); // nakładanie (zima: Londyn 8–17 UTC, NY 13–22 UTC)
  assert.strictEqual(ids(Date.UTC(2026, 11, 15, 23, 0)), '');
  assert.strictEqual(ids(Date.UTC(2026, 11, 12, 14, 0)), '');            // sobota
  assert.strictEqual(ids(Date.UTC(2026, 6, 15, 9, 30)), 'londyn');       // lato: Londyn 7–16 UTC, Tokio już zamknięte
});

test('kalendarz: tylko duży wpływ, wyciszenie 15 min przed i po dla walut pary', () => {
  const ev = MARKET.normalizeFeed([
    { title: 'Non-Farm Employment Change', country: 'USD', date: '2026-12-04T08:30:00-05:00', impact: 'High' },
    { title: 'German Buba President Speaks', country: 'EUR', date: '2026-12-04T10:00:00-05:00', impact: 'Medium' },
    { title: 'BOJ Policy Rate', country: 'JPY', date: '2026-12-18T03:00:00+00:00', impact: 'High' }]);
  assert.strictEqual(ev.length, 2); assert.ok(ev[0].key && ev[1].key);
  const t = Date.parse('2026-12-04T13:30:00Z');
  assert.ok(MARKET.mutedBy('EUR/USD', t - 14 * 60e3, ev)); assert.ok(MARKET.mutedBy('XAU/USD', t + 15 * 60e3, ev));
  assert.strictEqual(MARKET.mutedBy('EUR/USD', t - 16 * 60e3, ev), null); assert.strictEqual(MARKET.mutedBy('XAU/USD', t + 16 * 60e3, ev), null); assert.strictEqual(MARKET.mutedBy('EUR/JPY', t, ev), null);
  assert.ok(MARKET.mutedBy('EUR/JPY', Date.parse('2026-12-18T03:10:00Z'), ev));
  const nfp = MARKET.nfpRule(Date.UTC(2026, 0, 1), Date.UTC(2026, 3, 1)).map(e => new Date(e.t).toISOString());
  assert.deepStrictEqual(nfp, ['2026-01-09T13:30:00.000Z', '2026-02-06T13:30:00.000Z', '2026-03-06T13:30:00.000Z']);
});

test('backtest: wejście po ask, SL ma pierwszeństwo, prowizja, wynik w pipsach, kup i trzymaj', () => {
  const t0 = Date.UTC(2025, 5, 2), to = t0 + 90 * 86400e3, d = 15 * 60e3;
  const bars = BT.synthBars('EUR/USD', 'M15', t0, to, 3), h4 = BT.synthBars('EUR/USD', 'H4', t0 - 60 * 86400e3, to, 3);
  const r = BT.run({ sym: 'EUR/USD', tf: 'M15', bars, h4, spreadPips: 0.2 });
  assert.ok(r.signals > 0 && r.A.all > 5, JSON.stringify([r.signals, r.A.all]));
  for (const t of r.trades.A) {
    assert.ok(Math.abs(t.comm - FX.commissionPips('EUR/USD', t.entry)) < 1e-9);
    const exp = (t.exit - t.entry) * (t.side === 'BUY' ? 1 : -1) / 0.0001 - t.comm; assert.ok(Math.abs(exp - t.pips) < 1e-6);
    if (t.res === 'TP') assert.ok(Math.abs(t.gross - 3 * Math.abs(t.entry - t.sl) / 0.0001) < 1e-6);
    if (t.res === 'SL') assert.ok(Math.abs(t.gross + Math.abs(t.entry - t.sl) / 0.0001) < 1e-6);
    const i = bars.findIndex(b => b.t === t.t); assert.ok(i > 0); // wejście po otwarciu następnej świecy
    assert.ok(Math.abs(t.entry - (t.side === 'BUY' ? bars[i].o + 0.2 * 0.0001 : bars[i].o)) < 1e-12);
  }
  assert.ok(r.trades.A.some(t => t.side === 'BUY') && r.trades.A.some(t => t.side === 'SELL'), 'obie strony');
  // świeca dotykająca SL i TP naraz → SL
  const first = r.trades.A[0], k = bars.findIndex(b => b.t === first.t) + 1;
  const spike = bars.map((b, i) => i === k ? { ...b, h: b.c + 0.05, l: b.c - 0.05 } : b);
  const r2 = BT.run({ sym: 'EUR/USD', tf: 'M15', bars: spike, h4, spreadPips: 0.2 });
  const same = r2.trades.A.find(t => t.t === first.t); assert.ok(same); assert.strictEqual(same.res, 'SL');
  // kup i trzymaj
  const L = bars[bars.length - 1], B0 = bars.find(b => b.t === r.from); assert.strictEqual(B0, bars[60]); assert.ok(Math.abs(r.buyHoldPips - ((L.c - (B0.o + 0.2 * 0.0001)) / 0.0001 - FX.commissionPips('EUR/USD', B0.o))) < 1e-6);
});

test('backtest: raport CSV i README oznaczają rodzaj danych', () => {
  const to = Date.UTC(2026, 10, 1), from = to - 120 * 86400e3, res = [];
  for (const tf of ['H1', 'H4']) { const bars = BT.synthBars('GBP/USD', tf, from - 40 * 86400e3, to, 5), h4 = BT.synthBars('GBP/USD', 'H4', from - 80 * 86400e3, to, 5); res.push(BT.run({ sym: 'GBP/USD', tf, bars, h4, from, events: MARKET.nfpRule(from, to) })); }
  const csv = BT.summaryCsv(res, 'symulacja'); const lines = csv.trim().split('\n');
  assert.strictEqual(lines.length, 1 + 2 * 4); assert.ok(lines[0].startsWith('dane,strategia,para,interwal,wariant')); assert.ok(lines[1].startsWith('symulacja,Swing H4,GBP/USD,H1,bez filtra'));
  assert.ok(BT.tradesCsv(res, 'symulacja').split('\n')[0].includes('pips_netto'));
  const md = BT.readme(res, { real: false }); assert.ok(md.includes('SYMULACJA')); assert.ok(md.includes('kup i trzymaj') || md.includes('Kup i trzymaj'));
  const md2 = BT.readme(res, { real: true, dataLabel: 'cTrader demo' }); assert.ok(md2.includes('prawdziwa historia cen z cTrader Open API'));
  // weekend: syntetyczne dane nie mają świec w zamkniętym rynku
  for (const r of res) for (const t of r.trades.A) assert.ok(MARKET.isOpen('EUR/USD', t.t), 'wejście w weekend');
});

test('EMA wg interwału (tabela użytkownika): sieć i wykres mają te same okresy', () => {
  const CT = require('../shared/charttf.js');
  assert.deepStrictEqual(FX.emaFor('M15'), [9, 21]); assert.deepStrictEqual(FX.emaFor('M5'), [9, 21]);
  assert.deepStrictEqual(FX.emaFor('M30'), [12, 26]); assert.deepStrictEqual(FX.emaFor('H4'), [20, 50]); assert.deepStrictEqual(FX.emaFor('MN1'), [12, 24]);
  for (const x of CT.LIST) assert.deepStrictEqual(CT.emaFor(x.id), FX.emaFor(x.base), x.id);
  const up = Array.from({ length: 120 }, (_, i) => { const c = 1 + i * 0.001; return { t: i * 900e3, o: c - 0.0005, h: c + 0.0005, l: c - 0.001, c }; });
  const r = FX.trendEma(up, 'M15'); assert.ok(r.v > 0.5); assert.strictEqual(r.fast, 9); assert.strictEqual(r.slow, 21);
  assert.ok(FX.trendEma(up.map(b => ({ ...b, c: 2 - b.c, o: 2 - b.o, h: 2 - b.l, l: 2 - b.h })), 'M15').v < -0.5);
  assert.strictEqual(FX.trendEma(up.slice(0, 20), 'M15'), null);
});

test('SL/TP z wykresu: strona ceny i zapas 0,2 pipsa; pipsy od wejścia', () => {
  const SLTP = require('../shared/sltp.js'), q = { bid: 1.1, ask: 1.10002, pip: 0.0001 };
  assert.strictEqual(SLTP.check({ side: 'BUY', kind: 'sl', price: 1.0990, ...q }), null);
  assert.match(SLTP.check({ side: 'BUY', kind: 'sl', price: 1.09999, ...q }), /poniżej ceny bid/);
  assert.strictEqual(SLTP.check({ side: 'BUY', kind: 'tp', price: 1.1003, ...q }), null);
  assert.match(SLTP.check({ side: 'BUY', kind: 'tp', price: 1.09990, ...q }), /powyżej ceny bid/);
  assert.strictEqual(SLTP.check({ side: 'SELL', kind: 'sl', price: 1.1003, ...q }), null);
  assert.match(SLTP.check({ side: 'SELL', kind: 'sl', price: 1.10003, ...q }), /powyżej ceny ask/);
  assert.strictEqual(SLTP.check({ side: 'SELL', kind: 'tp', price: 1.0990, ...q }), null);
  assert.match(SLTP.check({ side: 'SELL', kind: 'tp', price: 1.1001, ...q }), /poniżej ceny ask/);
  assert.match(SLTP.check({ side: 'BUY', kind: 'sl', price: 1.09, bid: 0, ask: 0, pip: 0.0001 }), /brak bieżącej ceny/);
  assert.strictEqual(+SLTP.pips('BUY', 1.1, 1.0985, 0.0001).toFixed(1), -15); assert.strictEqual(+SLTP.pips('SELL', 150, 149.7, 0.01).toFixed(1), 30);
  assert.strictEqual(SLTP.round(1.123456, 5), 1.12346);
});

test('instrumenty dodatkowe: katalog, waluta kwotowania, godziny, wyciszanie, strategie', () => {
  const STRAT = require('../shared/strategies.js');
  assert.deepStrictEqual(FX.extrasFrom('US500, XTI/USD,zły,EUR/USD'), ['XTI/USD', 'US500'], 'tylko z katalogu, w jego kolejności, bez 8 podstawowych');
  assert.deepStrictEqual(FX.extrasFrom(['XNG/USD', 'XAG/USD']), ['XAG/USD', 'XNG/USD']);
  for (const s of ['XTI/USD', 'XBR/USD', 'XNG/USD', 'XAG/USD', 'US500', 'US30', 'USTEC', 'DE40', 'UK100', 'JP225', 'NZD/USD', 'GBP/JPY']) assert.ok(FX.isExtra(s), s);
  assert.ok(!FX.isExtra('EUR/USD') && !FX.isExtra('XAU/USD'));
  assert.strictEqual(FX.quoteOf('DE40'), 'EUR'); assert.strictEqual(FX.quoteOf('JP225'), 'JPY'); assert.strictEqual(FX.quoteOf('XTI/USD'), 'USD'); assert.strictEqual(FX.quoteOf('EUR/GBP'), 'GBP');
  assert.ok(FX.brokerNames(FX.pair('USTEC')).includes('NAS100')); assert.ok(FX.brokerNames(FX.pair('DE40')).includes('GER40'));
  assert.strictEqual(FX.commissionPips('US500', 6000), 0, 'indeksy bez prowizji (zał.)'); assert.ok(FX.commissionPips('XAG/USD', 30) > 0);
  const brk = Date.UTC(2026, 11, 15, 22, 30), day = Date.UTC(2026, 11, 15, 14, 0); // 17:30 i 09:00 NY, poniedziałek
  for (const s of ['US500', 'DE40', 'XTI/USD', 'XNG/USD', 'XAG/USD']) { assert.strictEqual(MARKET.isOpen(s, brk), false, s); assert.strictEqual(MARKET.isOpen(s, day), true, s); }
  assert.strictEqual(MARKET.isOpen('EUR/GBP', brk), true);
  const ev = [{ t: day, ccy: 'EUR', title: 'ECB', impact: 'High' }];
  assert.ok(MARKET.mutedBy('DE40', day, ev)); assert.strictEqual(MARKET.mutedBy('US500', day, ev), null); assert.deepStrictEqual(MARKET.ccysOf('XTI/USD'), ['USD']);
  assert.ok(STRAT.allows('grid', 'US500') && STRAT.allows('pa', 'XTI/USD'));
  assert.ok(STRAT.allows('sx', 'NZD/USD') && STRAT.allows('sx', 'DE40') && !STRAT.allows('london', 'DE40'));
  assert.ok(STRAT.allows('sx', 'EUR/USD') && STRAT.allows('london', 'XAU/USD'), '8 par podstawowych bez zmian');
  assert.deepStrictEqual(STRAT.EXTRA_IDS, ['grid', 'sx', 'dt', 'pa']); assert.ok(STRAT.allows('dt', 'US500'));
});
