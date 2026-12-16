// Interwały wykresu (1m…1M): sklejanie 3h/3D, formująca się świeca z kwotowań, pobieranie z cTradera (atrapa).
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const CT = require('../shared/charttf.js');
const { createBroker } = require('../broker');
const { PERIOD } = require('../ctrader');
const { makeFake } = require('./fake-ctrader');
const crypt = { available: () => true, encrypt: s => Buffer.from('X' + s), decrypt: b => b.toString().slice(1) };
const H = 3600e3, D = 86400e3;

test('lista interwałów wykresu: 12 pozycji w kolejności z prośby, każdy ma okres cTradera', () => {
  assert.deepStrictEqual(CT.LIST.map(x => x.id), ['1m', '5m', '15m', '30m', '1h', '3h', '4h', '12h', '1D', '3D', '1W', '1M']);
  for (const x of CT.LIST) assert.ok(PERIOD[x.base], x.id + ' → ' + x.base);
  assert.strictEqual(CT.BY['3h'].base, 'H1'); assert.strictEqual(CT.BY['3D'].base, 'D1');
});

test('4h korzysta z natywnych świec H4 i aktualizuje bieżącą świecę kwotowaniem', () => {
  const x = CT.BY['4h'], t0 = Date.UTC(2026, 11, 15, 8), bars = [{ t: t0, o: 1, h: 1.1, l: 0.9, c: 1 }];
  assert.deepStrictEqual([x.base, x.n, x.ms, x.ema], ['H4', 1, 4 * H, [20, 50]]);
  CT.applyTick('4h', bars, 1.2, t0 + 3 * H);
  assert.deepStrictEqual(bars[0], { t: t0, o: 1, h: 1.2, l: 0.9, c: 1.2 });
  CT.applyTick('4h', bars, 1.3, t0 + 4 * H + 5e3);
  assert.strictEqual(bars.length, 2); assert.strictEqual(bars[1].t, t0 + 4 * H);
  assert.strictEqual(CT.range('4h', 100, t0 + 8 * H).base, 'H4');
});

test('3h z H1: kubełki 00–03, 03–06 UTC; otwarcie z pierwszej, zamknięcie z ostatniej świecy', () => {
  const t0 = Date.UTC(2026, 11, 14, 0), h1 = [];
  for (let i = 0; i < 7; i++) h1.push({ t: t0 + i * H, o: 10 + i, h: 20 + i, l: 5 - i, c: 11 + i });
  const r = CT.aggregate('3h', h1);
  assert.strictEqual(r.length, 3);
  assert.deepStrictEqual(r[0], { t: t0, o: 10, h: 22, l: 3, c: 13, v: 0 });
  assert.strictEqual(r[1].t, t0 + 3 * H); assert.strictEqual(r[2].t, t0 + 6 * H); assert.strictEqual(r[2].c, 17);
  // brakująca godzina (np. przerwa) nie przesuwa kubełków
  const gap = h1.filter((_, i) => i !== 3), g = CT.aggregate('3h', gap);
  assert.strictEqual(g[1].t, t0 + 3 * H); assert.strictEqual(g[1].o, 14);
});

test('3D z D1 o 22:00 UTC: kubełki trzymają godzinę brokera', () => {
  const t0 = Date.UTC(2026, 11, 1, 22), d1 = [];
  for (let i = 0; i < 6; i++) d1.push({ t: t0 + i * D, o: 1, h: 2 + i, l: 0.5, c: 1.5 });
  const r = CT.aggregate('3D', d1);
  for (const b of r) assert.strictEqual(new Date(b.t).getUTCHours(), 22);
  assert.ok(r.length >= 2 && r.length <= 3);
});

test('formująca się świeca: kwotowanie aktualizuje ostatnią albo otwiera nową', () => {
  const t0 = Date.UTC(2026, 11, 15, 10), bars = [{ t: t0, o: 1, h: 1.2, l: 0.9, c: 1.1 }];
  CT.applyTick('1h', bars, 1.3, t0 + 30 * 60e3);
  assert.deepStrictEqual(bars[0], { t: t0, o: 1, h: 1.3, l: 0.9, c: 1.3 });
  CT.applyTick('1h', bars, 1.25, t0 + 2 * H + 5e3);
  assert.strictEqual(bars.length, 2); assert.strictEqual(bars[1].t, t0 + 2 * H); assert.strictEqual(bars[1].o, 1.25);
  // miesiąc: kolejna świeca od 1. dnia następnego miesiąca
  const m = [{ t: Date.UTC(2026, 0, 1), o: 1, h: 1, l: 1, c: 1 }];
  CT.applyTick('1M', m, 2, Date.UTC(2026, 0, 31, 23)); assert.strictEqual(m.length, 1);
  CT.applyTick('1M', m, 2, Date.UTC(2026, 1, 1, 1)); assert.strictEqual(m[1].t, Date.UTC(2026, 1, 1));
});

test('broker: świece wykresu dla każdego interwału, z formującą się świecą', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-')), { S, FakeWS } = makeFake();
  const b = createBroker({ dir, crypt, WebSocketImpl: FakeWS });
  b.setApp('id', 's'); fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  await b.start(); assert.strictEqual(b.state, 'live', b.text);
  for (const x of CT.LIST) {
    const n0 = S.sent.length, bars = await b.chartBars('EUR/USD', x.id, 120);
    assert.ok(bars.length >= 60, x.id + ': ' + bars.length);
    assert.ok(S.sent.slice(n0).every(m => m.payloadType !== 2137 || m.payload.period === PERIOD[x.base]), x.id + ' okres');
    for (let i = 1; i < bars.length; i++) assert.ok(bars[i].t > bars[i - 1].t);
    if (x.n === 1 && x.ms <= D) { const lb = bars[bars.length - 1]; assert.ok(lb.t <= Date.now() && lb.t + x.ms > Date.now(), x.id + ': ostatnia świeca formująca się'); }
  }
  const h3 = await b.chartBars('EUR/USD', '3h', 50);
  for (const x of h3) assert.strictEqual(x.t % (3 * H), 0);
  await assert.rejects(b.chartBars('EUR/USD', '2h'), /Nieznany/);
  b.stop();
});

test('EMA wykresu dobrane do interwału (tabela użytkownika)', () => {
  const want = { '1m': [9, 21], '5m': [9, 21], '15m': [9, 21], '30m': [12, 26], '1h': [20, 50], '3h': [20, 50], '4h': [20, 50], '12h': [20, 50], '1D': [20, 50], '3D': [20, 50], '1W': [20, 50], '1M': [12, 24] };
  for (const x of CT.LIST) assert.deepStrictEqual(CT.emaFor(x.id), want[x.id], x.id);
  assert.deepStrictEqual(CT.emaFor('nieznany'), want[CT.DEFAULT]);
});
