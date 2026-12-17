// Harmonogram strategii: 07:55 Londyn → London breakout (start z sesją Londynu 08:00), 11:05 Londyn → Scalping M1, 17:00 Nowy Jork → Swing H4.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const MARKET = require('../shared/market.js'), SCHED = require('../shared/schedule.js'), STRAT = require('../shared/strategies.js');
const LON = 'Europe/London', NY = 'America/New_York';
const at = (tz, y, m, d, h, mi) => MARKET.at(tz, y, m, d, h, mi);

test('strategie z harmonogramu istnieją', () => { for (const s of SCHED.STEPS) assert.ok(STRAT.BY[s.id], s.id); });

test('dzień roboczy zimą (wtorek 15.12.2026)', () => {
  const y = 2026, m = 11, d = 15;
  assert.strictEqual(SCHED.slotAt(at(LON, y, m, d, 7, 54)).id, 'grid');
  assert.strictEqual(SCHED.slotAt(at(LON, y, m, d, 7, 55)).id, 'london');
  assert.strictEqual(SCHED.slotAt(at(LON, y, m, d, 11, 4)).id, 'london');
  assert.strictEqual(SCHED.slotAt(at(LON, y, m, d, 11, 5)).id, 'sx');
  assert.strictEqual(SCHED.slotAt(at(NY, y, m, d, 16, 59)).id, 'sx');
  const s = SCHED.slotAt(at(NY, y, m, d, 17, 0)); assert.strictEqual(s.id, 'grid');
  assert.strictEqual(s.next.id, 'london'); assert.strictEqual(s.next.t, at(LON, y, m, d + 1, 7, 55));
  // w Polsce zimą: 8:55, 12:05, 23:00
  assert.strictEqual(new Date(at(LON, y, m, d, 7, 55)).getUTCHours(), 7);
  assert.strictEqual(new Date(at(NY, y, m, d, 17, 0)).getUTCHours(), 22);
});

test('czas letni: Londyn BST, a w marcu tydzień różnicy z NY', () => {
  assert.strictEqual(new Date(at(LON, 2026, 6, 14, 7, 55)).getUTCHours(), 6);              // lipiec: 06:55 UTC
  const ny = at(NY, 2026, 2, 17, 17, 0);                                                     // 17.03.2026: USA już letni, UK jeszcze nie
  assert.strictEqual(new Date(ny).getUTCHours(), 21);
  assert.strictEqual(SCHED.slotAt(ny - 60e3).id, 'sx'); assert.strictEqual(SCHED.slotAt(ny).id, 'grid');
});

test('weekend: od piątkowego zamknięcia NY do poniedziałku 07:55 Swing H4', () => {
  const fri = at(NY, 2026, 11, 18, 17, 0);
  assert.strictEqual(SCHED.slotAt(fri).id, 'grid');
  assert.strictEqual(SCHED.slotAt(at(LON, 2026, 11, 19, 7, 55)).id, 'grid');   // sobota
  assert.strictEqual(SCHED.slotAt(at(NY, 2026, 11, 20, 17, 30)).id, 'grid');   // niedziela, otwarcie rynku
  const s = SCHED.slotAt(at(NY, 2026, 11, 20, 17, 30)); assert.strictEqual(s.from, fri); assert.strictEqual(s.next.t, at(LON, 2026, 11, 21, 7, 55));
  assert.strictEqual(SCHED.slotAt(at(LON, 2026, 11, 21, 7, 56)).id, 'london');
});

test('zakres nocy Londynu dla sieci (londonRange)', () => {
  const day0 = at(LON, 2026, 11, 15, 0, 0), bars = []; let px = 1.1;
  for (let t = day0 - 86400e3; t < day0 + 10 * 3600e3; t += 15 * 60e3) { const c = 1.1 + 0.0010 * Math.sin(t / 3.6e6); bars.push({ t, o: px, h: Math.max(px, c) + 0.0001, l: Math.min(px, c) - 0.0001, c }); px = c; }
  const R = STRAT.londonRange(bars, day0 + 9 * 3600e3);
  assert.strictEqual(R.n, 32); assert.ok(R.h > R.l); assert.strictEqual(R.window, true);
  assert.strictEqual(R.exitT, at(LON, 2026, 11, 15, 16, 0));
  assert.strictEqual(STRAT.londonRange(bars, day0 + 11 * 3600e3).window, false);
});
