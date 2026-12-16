// Price Action: struktura H4, strefy S/R, formacje H1 (Pin Bar, Inside Bar, objęcie, Fakey), aktywacja na zamknięciu M15.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const BT = require('../shared/backtest.js'), STRAT = require('../shared/strategies.js');

const H1 = 3600e3, M15 = 15 * 60e3, H4 = 4 * H1, T0 = Date.UTC(2026, 10, 2);
// H4 od punktów zwrotnych (cena, liczba świec do następnego): linia prosta, ekstremum dokładnie w punkcie
function h4From(pts) {
  const out = []; let t = T0;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [a, n] = pts[k], [b] = pts[k + 1];
    for (let s = 0; s < n; s++, t += H4) { const o = a + (b - a) * s / n, c = a + (b - a) * (s + 1) / n; out.push({ t, o, c, h: Math.max(o, c) + 0.0003, l: Math.min(o, c) - 0.0003 }); }
  }
  // ekstrema w punktach zwrotnych bez dodatkowego marginesu
  let i = 0; for (let k = 1; k + 1 < pts.length; k++) { i += pts[k - 1][1]; const up = pts[k][0] > pts[k - 1][0]; if (up) { out[i - 1].h = pts[k][0]; out[i].h = pts[k][0] - 0.0001; } else { out[i - 1].l = pts[k][0]; out[i].l = pts[k][0] + 0.0001; } }
  return out;
}
// trend wzrostowy H4: dołki 1,0950 → 1,1000 → 1,1052, szczyty 1,1050 → 1,1150 → 1,1200; strefa 1,1050–1,1052 (dawny opór = wsparcie)
const UP = h4From([[1.0950, 6], [1.1050, 6], [1.1000, 6], [1.1150, 6], [1.1052, 6], [1.1200, 6], [1.1080, 1]]);
const start = UP[UP.length - 1].t + H4;
// świece H1 [o,h,l,c] → po 4 świece M15 (o → dołek → szczyt → c albo o → szczyt → dołek → c)
function m15From(h1) {
  const out = [];
  h1.forEach(([o, h, l, c], k) => {
    const t = start + k * H1, path = c >= o ? [o, l, h, c] : [o, h, l, c];
    for (let q = 0; q < 4; q++) { const a = path[q], b = q < 3 ? path[q + 1] : c, oo = q ? path[q] : o, cc = q < 3 ? path[q + 1] : c; out.push({ t: t + q * M15, o: oo, c: cc, h: Math.max(oo, cc, q === 0 ? 0 : 0), l: Math.min(oo, cc) }); }
    // dokładne ekstrema świecy H1
    const g = out.slice(-4); g.forEach(b => { b.h = Math.min(Math.max(b.o, b.c) + 0.00005, h); b.l = Math.max(Math.min(b.o, b.c) - 0.00005, l); });
    if (!g.some(b => b.h === h)) g[c >= o ? 2 : 1].h = h; if (!g.some(b => b.l === l)) g[c >= o ? 1 : 2].l = l;
  });
  return out;
}
// tło: 20 h spokojnego ruchu 1,1080 → 1,1064 (zakres ok. 12 pipsów)
const calm = () => Array.from({ length: 20 }, (_, k) => { const o = 1.1080 - k * 0.00008, c = o - 0.00008 + (k % 2 ? 0.0003 : -0.0002); return [o, Math.max(o, c) + 0.0004, Math.min(o, c) - 0.0004, c]; });
const sigs = (bars, h4) => { const at = STRAT.prepare('pa', bars, 'M15', { h4 }), out = []; for (let i = 0; i < bars.length; i++) { const s = at(i); if (s) out.push({ i, s }); } return out; };

test('struktura H4: fraktale i strefy (zmiana biegunów)', () => {
  const sw = STRAT.swings(UP, 2), H = sw.filter(s => s.type === 'H').map(s => s.px), L = sw.filter(s => s.type === 'L').map(s => s.px);
  assert.deepStrictEqual(H, [1.1050, 1.1150, 1.1200]); assert.deepStrictEqual(L, [1.1000, 1.1052]);
  const ag = STRAT.aggregate(m15From(calm()), 60); assert.strictEqual(ag.length, 20); assert.ok(ag.every(b => b.n === 4));
});

test('Pin Bar wzrostowy na wsparciu H4: wejście po zamknięciu M15 nad szczytem, SL za knotem, TP na najbliższym szczycie H4', () => {
  const pin = [1.1062, 1.1070, 1.1045, 1.1068], up = [[1.1068, 1.1076, 1.1066, 1.1074], [1.1074, 1.1090, 1.1072, 1.1088]];
  const bars = m15From([...calm(), pin, ...up]), r = sigs(bars, UP);
  assert.strictEqual(r.length, 1, JSON.stringify(r.map(x => x.s.reasons)));
  const { i, s } = r[0]; assert.strictEqual(s.side, 'BUY'); assert.strictEqual(s.setup, 'pin');
  assert.ok(i > 20 * 4 + 3, 'nie na samej świecy formacji'); assert.ok(bars[i].c > 1.1070 && bars[i - 1].c <= s.pa.trigger, 'pierwsze zamknięcie nad poziomem aktywacji');
  assert.ok(s.pa.sl < 1.1045 && s.pa.sl > 1.1040); assert.ok(Math.abs(s.pa.tp - 1.1150) < 1e-9); assert.ok(s.pa.rr >= 2);
  assert.ok(Math.abs(bars[i].c - s.slDist - s.pa.sl) < 1e-9 && Math.abs(bars[i].c + s.tpDist - s.pa.tp) < 1e-9);
  assert.strictEqual(s.pa.trend, 'up'); assert.ok(s.pa.zone && s.pa.zone.lo <= 1.1050 && s.pa.zone.hi >= 1.1052);
  assert.match(s.reasons[0].name, /Pin Bar wzrostowy/); assert.match(s.reasons.map(x => x.name).join(' '), /zmiana biegunów/);
  assert.strictEqual(s.exp, null);
  // evaluateLast na żywo = to samo co przebieg po historii
  assert.deepStrictEqual(STRAT.evaluateLast('pa', bars.slice(0, i + 1), 'M15', { h4: UP }), s);
});

test('Pin Bar: cena dotyka SL przed aktywacją → brak sygnału; bez strefy → brak sygnału', () => {
  const pin = [1.1062, 1.1070, 1.1045, 1.1068];
  assert.strictEqual(sigs(m15From([...calm(), pin, [1.1068, 1.1069, 1.1040, 1.1050], [1.1050, 1.1090, 1.1049, 1.1088]]), UP).length, 0);
  const far = [1.1092, 1.1100, 1.1075, 1.1098]; // knot daleko od strefy 1,1050
  const calmHi = calm().map(b => b.map(x => x + 0.0030));
  assert.strictEqual(sigs(m15From([...calmHi, far, [1.1098, 1.1115, 1.1096, 1.1112]]), UP).filter(x => x.s.setup === 'pin').length, 0);
});

test('Inside Bar tylko z trendem H4: wybicie nad matkę, SL za matką, TP 2× wysokość matki', () => {
  const mother = [1.1066, 1.1080, 1.1060, 1.1075], ib = [1.1074, 1.1077, 1.1066, 1.1070], brk = [1.1070, 1.1090, 1.1069, 1.1086];
  const bars = m15From([...calm(), mother, ib, brk]), r = sigs(bars, UP).filter(x => x.s.setup === 'inside');
  assert.strictEqual(r.length, 1); const s = r[0].s;
  assert.strictEqual(s.side, 'BUY'); assert.ok(s.pa.trigger > 1.1080 && s.pa.sl < 1.1060);
  assert.ok(Math.abs(s.tpDist - 2 * 0.0020) < 1e-9);
  // ten sam układ z wybiciem w dół (pod prąd) nie daje sygnału
  const down = m15From([...calm(), mother, ib, [1.1070, 1.1071, 1.1050, 1.1052]]);
  assert.strictEqual(sigs(down, UP).filter(x => x.s.setup === 'inside' && x.s.side === 'SELL').length, 0);
});

test('Outside Bar (objęcie hossy) na wsparciu: wejście od razu po zamknięciu świecy H1', () => {
  const red = [1.1066, 1.1067, 1.1050, 1.1056], eng = [1.1055, 1.1072, 1.1048, 1.1070];
  const bars = m15From([...calm(), red, eng]), r = sigs(bars, UP);
  assert.strictEqual(r.length, 1); const { i, s } = r[0];
  assert.strictEqual(s.setup, 'engulf'); assert.strictEqual(s.side, 'BUY'); assert.strictEqual(i, bars.length - 1, 'na zamknięciu świecy obejmującej');
  assert.ok(s.pa.sl < 1.1048); assert.strictEqual(s.pa.trigger, null);
});

test('Fakey: fałszywe wybicie dołem z Inside Bara i powrót do zakresu matki → KUP nad świecą Fakey', () => {
  const mother = [1.1066, 1.1080, 1.1058, 1.1074], ib = [1.1073, 1.1076, 1.1066, 1.1069], fake = [1.1069, 1.1073, 1.1061, 1.1071], go = [1.1071, 1.1078, 1.1070, 1.1077];
  const bars = m15From([...calm(), mother, ib, fake, go]), r = sigs(bars, UP).filter(x => x.s.setup === 'fakey');
  assert.strictEqual(r.length, 1); const s = r[0].s;
  assert.strictEqual(s.side, 'BUY'); assert.ok(s.pa.sl < 1.1061 && s.pa.trigger > 1.1073);
  assert.ok(Math.abs(s.pa.tp - 1.1200) < 1e-9 || s.pa.rr === 5, 'cel na ekstremum trendu H4 (albo limit 5×SL)');
});

test('aktywacja: zamknięcie M15 za daleko od poziomu (> 0,5×SL) kasuje formację zamiast gonić cenę', () => {
  const pin = [1.1062, 1.1070, 1.1045, 1.1068], jump = [[1.1068, 1.1095, 1.1067, 1.1093]];
  assert.strictEqual(sigs(m15From([...calm(), pin, ...jump]), UP).length, 0);
});

test('Price Action w backteście (H4 składane z M15) i sygnały po obu stronach', () => {
  const bars = BT.synthBars('EUR/USD', 'M15', Date.UTC(2026, 0, 5), Date.UTC(2026, 4, 1), 3), h4 = BT.synthBars('EUR/USD', 'H4', Date.UTC(2025, 10, 1), Date.UTC(2026, 4, 1), 3);
  const r = BT.run({ strat: 'pa', sym: 'EUR/USD', tf: 'M15', bars, h4 });
  assert.ok(r.signals > 10, 'są sygnały'); assert.ok(r.A.buy > 0 && r.A.sell > 0);
  assert.ok(r.trades.A.every(t => t.strat === 'pa'));
  assert.strictEqual(STRAT.usesH4('pa'), false);
});

// ===== sieć decyzyjna Price Action: macierz scoringowa =====
const mir = b => b.map(x => ({ t: x.t, o: 2.2 - x.o, c: 2.2 - x.c, h: 2.2 - x.l, l: 2.2 - x.h })); // lustro cen: wzrost ↔ spadek
const PIN = () => m15From([...calm(), [1.1062, 1.1070, 1.1045, 1.1068]]);

test('macierz PA: Pin Bar na wsparciu H4 z trendem = setup A+ (30/25/20/15 + R:R)', () => {
  const s = STRAT.paState(PIN(), 'M15', { h4: UP }), B = s.best, S = B.score;
  assert.strictEqual(s.trend, 'up'); assert.strictEqual(B.type, 'pin'); assert.strictEqual(B.d, 1);
  assert.deepStrictEqual({ ...S.pts, rr: undefined }, { struct: 30, level: 25, trig: 20, konf: 15, rr: undefined });
  assert.strictEqual(S.total, S.pts.struct + S.pts.level + S.pts.trig + S.pts.konf + S.pts.rr);
  assert.ok(S.total >= 85); assert.strictEqual(S.grade, 'A+'); assert.deepStrictEqual(S.veto, []);
  assert.match(S.txt.konf, /poziom okrągły 1,10500/);
  // SL z buforem 0,5 × ATR(H1) (wersja hybrydowa), TP1 = najbliższy opór H4, TP2 = kolejny poziom
  assert.ok(Math.abs(B.sl - (1.1045 - 0.5 * B.a1)) < 1e-9); assert.ok(Math.abs(S.tp1 - 1.1150) < 1e-9); assert.ok(Math.abs(S.tp2 - 1.1200) < 1e-9);
  // lustro: Pin Bar spadkowy na oporze w trendzie spadkowym — ta sama ocena
  const m = STRAT.paState(mir(PIN()), 'M15', { h4: mir(UP) }).best;
  assert.strictEqual(m.d, -1); assert.strictEqual(m.score.total, S.total);
});

test('macierz PA: weto pod prąd trendu H4; objęcie tylko na świeżo zamkniętej świecy; formacja przeciwna do wyjścia', () => {
  const v = STRAT.paState(mir(PIN()), 'M15', { h4: UP }).best;
  assert.strictEqual(v.d, -1); assert.strictEqual(v.score.grade, null); assert.match(v.score.veto.join(), /pod prąd/);
  const eng = m15From([...calm(), [1.1066, 1.1067, 1.1050, 1.1056], [1.1055, 1.1072, 1.1048, 1.1070]]);
  const s = STRAT.paState(eng, 'M15', { h4: UP });
  assert.strictEqual(s.best.type, 'engulf'); assert.ok(s.best.fresh); assert.ok(s.best.score.total >= 70);
  assert.strictEqual(s.opp.exitSell, 'Outside Bar (objęcie)', 'objęcie hossy zamyka pozycje SPRZEDAJ'); assert.strictEqual(s.opp.exitBuy, null);
  const later = m15From([...calm(), [1.1066, 1.1067, 1.1050, 1.1056], [1.1055, 1.1072, 1.1048, 1.1070]]).concat([{ t: eng[eng.length - 1].t + M15, o: 1.107, h: 1.1071, l: 1.1069, c: 1.107 }]);
  assert.ok(!STRAT.paState(later, 'M15', { h4: UP }).cands.some(c => c.type === 'engulf'), 'po kolejnej świecy M15 objęcie już nie daje wejścia');
});

test('macierz PA: R:R < 1:1,5 do najbliższej przeszkody = weto', () => {
  // opór H4 tuż nad Pin Barem: punkty zwrotne z dodatkowym szczytem 1,1085
  const UP2 = h4From([[1.0950, 6], [1.1050, 6], [1.1000, 6], [1.1085, 6], [1.1052, 6], [1.1200, 6], [1.1080, 1]]);
  const B = STRAT.paState(PIN(), 'M15', { h4: UP2 }).best;
  assert.ok(B.score.rr < 1.5, String(B.score.rr)); assert.match(B.score.veto.join(), /R:R/); assert.strictEqual(B.score.grade, null);
});
