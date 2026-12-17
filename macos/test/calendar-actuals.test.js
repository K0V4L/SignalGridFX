'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const MARKET = require('../shared/market.js');
const { createCalendar } = require('../calendar');

const FF = [
  { title: 'Non-Farm Employment Change', country: 'USD', date: '2026-12-04T08:30:00-05:00', impact: 'High', forecast: '50K', previous: '119K' },
  { title: 'Unemployment Rate', country: 'USD', date: '2026-12-04T08:30:00-05:00', impact: 'High', forecast: '4.4%', previous: '4.4%' },
  { title: 'CPI m/m', country: 'USD', date: '2026-12-10T08:30:00-05:00', impact: 'High', forecast: '0.3%', previous: '0.3%' },
  { title: 'CPI y/y', country: 'USD', date: '2026-12-10T08:30:00-05:00', impact: 'High', forecast: '3.0%', previous: '3.0%' },
  { title: 'BOJ Policy Rate', country: 'JPY', date: '2026-12-18T03:00:00+00:00', impact: 'High', forecast: '0.75%', previous: '0.50%' }];
const TV = { status: 'ok', result: [
  { title: 'Non Farm Payrolls', country: 'US', currency: 'USD', date: '2026-12-04T13:30:00.000Z', actual: 64, forecast: 50, previous: 119, scale: 'K', unit: '' },
  { title: 'Unemployment Rate', country: 'US', currency: 'USD', date: '2026-12-04T13:30:00.000Z', actual: 4.6, forecast: 4.4, previous: 4.4, unit: '%' },
  { title: 'Inflation Rate MoM', country: 'US', date: '2026-12-10T13:30:00.000Z', actual: 0.2, forecast: 0.3, previous: 0.3, unit: '%' },
  { title: 'Inflation Rate YoY', country: 'US', date: '2026-12-10T13:30:00.000Z', actual: 3.0, forecast: 3.0, previous: 3.0, unit: '%' },
  { title: 'Core Inflation Rate YoY', country: 'US', date: '2026-12-10T13:30:00.000Z', actual: 2.6, unit: '%' },
  { title: 'BoJ Interest Rate Decision', country: 'JP', date: '2026-12-18T03:00:00.000Z', actual: null, forecast: 0.75, unit: '%' }] };

test('normalizeFeed zachowuje prognozę i poprzednią wartość', () => {
  const ev = MARKET.normalizeFeed(FF);
  assert.strictEqual(ev[0].forecast, '50K'); assert.strictEqual(ev[0].previous, '119K'); assert.strictEqual(ev[0].actual, undefined);
});

test('wyniki z TradingView trafiają do właściwych wydarzeń (waluta, czas, nazwa, m/m ≠ r/r)', () => {
  const ev = MARKET.normalizeFeed(FF), act = MARKET.normalizeActuals(TV);
  assert.strictEqual(act.length, 5); // BOJ bez wyniku pominięty
  MARKET.mergeActuals(ev, act);
  const by = t => ev.find(e => e.title === t);
  assert.strictEqual(by('Non-Farm Employment Change').actual, '64K');
  assert.strictEqual(by('Unemployment Rate').actual, '4.6%');
  assert.strictEqual(by('CPI m/m').actual, '0.2%');
  assert.strictEqual(by('CPI y/y').actual, '3%');
  assert.strictEqual(by('BOJ Policy Rate').actual, undefined);
  assert.strictEqual(MARKET.vsForecast(by('Non-Farm Employment Change')), 1);
  assert.strictEqual(MARKET.vsForecast(by('CPI m/m')), -1);
  assert.strictEqual(MARKET.vsForecast(by('CPI y/y')), 0);
  assert.strictEqual(MARKET.vsForecast(by('BOJ Policy Rate')), null);
});

test('kalendarz: dociąga wyniki, pamięta je po odświeżeniu FF i znosi awarię źródła wyników', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-'));
  let tvOk = true, calls = 0;
  const fetchImpl = async url => { calls++;
    if (String(url).includes('tradingview')) return tvOk ? { ok: true, json: async () => TV } : { ok: false, status: 403 };
    return { ok: true, json: async () => FF }; };
  const now = () => Date.parse('2026-12-10T14:00:00Z');
  const C = createCalendar({ dir, fetchImpl, now });
  let r = await C.refresh();
  assert.strictEqual(r.events.find(e => e.title === 'CPI m/m').actual, '0.2%');
  assert.match(r.src, /wyniki: TradingView/);
  tvOk = false; r = await C.refresh();
  assert.strictEqual(r.events.find(e => e.title === 'CPI m/m').actual, '0.2%'); // z pamięci
  assert.match(r.src, /wyniki chwilowo niedostępne/);
  const C2 = createCalendar({ dir, fetchImpl, now }); // po restarcie z dysku
  assert.strictEqual(C2.get().events.find(e => e.title === 'Non-Farm Employment Change').actual, '64K');
  assert.strictEqual(C2.waiting(), false);
});
