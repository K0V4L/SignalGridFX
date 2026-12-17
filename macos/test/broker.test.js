// cTrader Open API: klient JSON, połączenie, konta, symbole, kwotowania, świece i zlecenia na atrapie serwera (bez sieci).
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createClient, decodeBars, PT } = require('../ctrader');
const { createBroker, costFromSymbol } = require('../broker');
const oauth = require('../oauth');
const { makeFake } = require('./fake-ctrader');
const crypt = { available: () => true, encrypt: s => Buffer.from('X' + s), decrypt: b => b.toString().slice(1) };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-'));
const wait = (cond, ms = 20000) => new Promise((res, rej) => { const t0 = Date.now(); const k = setInterval(() => { if (cond()) { clearInterval(k); res(); } else if (Date.now() - t0 > ms) { clearInterval(k); rej(new Error('timeout')); } }, 10); });

test('dekodowanie świec: low + delty, /100000, sortowanie', () => {
  const b = decodeBars([{ low: 108000, deltaOpen: 40, deltaClose: 60, deltaHigh: 100, utcTimestampInMinutes: 2, volume: 5 }, { low: '107990', deltaOpen: '0', deltaClose: '10', deltaHigh: '20', utcTimestampInMinutes: '1' }], 5);
  assert.deepStrictEqual(b[1], { t: 120000, o: 1.0804, h: 1.081, l: 1.08, c: 1.0806, v: 5 });
  assert.strictEqual(b[0].t, 60000);
});

test('klient: odpowiedź po clientMsgId, błąd jako wyjątek', async () => {
  const { FakeWS } = makeFake();
  const c = createClient({ host: 'wss://demo', WebSocketImpl: FakeWS });
  await c.connect();
  const r = await c.send(PT.APP_AUTH_REQ, { clientId: 'a', clientSecret: 'b' }); assert.strictEqual(r.type, PT.APP_AUTH_RES);
  await assert.rejects(c.send(PT.APP_AUTH_REQ, { clientId: 'a', clientSecret: 'zly' }), /Zły sekret/);
  c.close();
});

test('koszt z danych symbolu cTradera', () => {
  assert.deepStrictEqual(costFromSymbol({ commissionType: 1, preciseTradingCommissionRate: 3000000000 }, 0.0001), { rate: 30 / 1e6 });
  assert.deepStrictEqual(costFromSymbol({ commissionType: 3, preciseTradingCommissionRate: 300000 }, 0.0001), { rate: 0.003 / 100 });
  assert.ok(Math.abs(costFromSymbol({ commissionType: 4, preciseTradingCommissionRate: 700000000, lotSize: 10000 }, 0.1).commissionPipsRT - 2 * 7 / 100 / 0.1) < 1e-9);
  assert.strictEqual(costFromSymbol({}, 0.0001), null);
});

test('broker: bez danych aplikacji → prośba o Client ID; z tokenem → konto demo, symbole, świece, kwotowania', async () => {
  const dir = tmp(), { S, FakeWS } = makeFake();
  const b = createBroker({ dir, crypt, WebSocketImpl: FakeWS });
  await b.start(); assert.strictEqual(b.state, 'need-app');
  assert.ok(b.setApp('id1', 'sekret').ok);
  await b.start(); assert.strictEqual(b.state, 'need-login');
  fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  const bars = [], ticks = [];
  b.on('bars', x => bars.push(x)); b.on('tick', x => ticks.push(x));
  await b.start();
  assert.strictEqual(b.state, 'live', b.text);
  assert.strictEqual(b.account.id, 111, 'domyślnie konto demo'); assert.strictEqual(b.ccy, 'USD'); assert.strictEqual(b.balance, 10000);
  assert.strictEqual(Object.keys(b.symbols).length, 8); assert.strictEqual(b.symbols['USD/JPY'].pip, 0.01); assert.strictEqual(b.symbols['XAU/USD'].pip, 0.1);
  assert.deepStrictEqual(b.symbols['EUR/USD'].cost, { rate: 30 / 1e6 });
  assert.ok(bars.some(x => x.sym === 'EUR/USD' && x.tf === 'M15' && x.bars.length > 300));
  assert.ok(bars.some(x => x.tf === 'H4' && x.bars.length >= 60));
  for (const x of bars) for (const bar of x.bars) assert.ok(bar.t + { M1: 60e3, M5: 5 * 60e3, M15: 15 * 60e3, H4: 4 * 3600e3, D1: 86400e3 }[x.tf] <= Date.now(), 'tylko zamknięte świece');
  assert.ok(S.sent.some(m => m.payloadType === PT.SUBSCRIBE_SPOTS_REQ && m.payload.symbolId.length === 8));
  S.push(PT.SPOT_EVENT, { symbolId: 1, bid: 108012, ask: 108014 });
  await wait(() => ticks.length);
  assert.deepStrictEqual([ticks[0].sym, ticks[0].bid, ticks[0].ask], ['EUR/USD', 1.08012, 1.08014]);
  // wiadomości z tokenem idą tylko do serwera cTrader
  assert.ok(S.sent.find(m => m.payloadType === PT.ACCOUNT_AUTH_REQ).payload.accessToken === 'T');
  // zmiana konta na live → połączenie z serwerem live
  b.setAccount(222); await wait(() => b.state === 'live' && b.account.id === 222);
  assert.ok(S.sockets.some(s => /live/.test(s.url)));
  b.stop();
});

test('broker: zlecenie rynkowe z SL/TP jako odległością od ceny', async () => {
  const dir = tmp(), { S, FakeWS } = makeFake(); const b = createBroker({ dir, crypt, WebSocketImpl: FakeWS });
  b.setApp('id', 's'); fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  await b.start();
  const pos = await b.placeMarket({ sym: 'EUR/USD', side: 'BUY', units: 33000, slDist: 0.0015, tpDist: 0.0045, label: 'SGFX' });
  const o = S.orders[0];
  assert.strictEqual(o.volume, 3300000); assert.strictEqual(o.orderType, 1); assert.strictEqual(o.tradeSide, 1);
  assert.strictEqual(o.relativeStopLoss, 150); assert.strictEqual(o.relativeTakeProfit, 450);
  assert.strictEqual(pos.sl, 1.0785); assert.strictEqual(pos.tp, 1.0845); assert.strictEqual(pos.units, 33000);
  // portfel: depozyt i swap pozycji w walucie konta, świeże saldo po zmianie u brokera
  S.positions[0].usedMargin = 36300; S.positions[0].swap = -12; S.positions[0].commission = -99;
  const [p0] = await b.reconcile(); assert.strictEqual(p0.usedMargin, 363); assert.strictEqual(p0.swap, -0.12); assert.strictEqual(p0.commission, -0.99);
  S.balance = 1012345; await b.refreshTrader(); assert.strictEqual(b.balance, 10123.45);
  b.stop();
});

test('broker: zlecenia oczekujące z konta i kasowanie (CancelOrderReq)', async () => {
  const dir = tmp(), pend = (orderId, orderType, extra = {}) => ({ orderId, orderType, orderStatus: 1, tradeData: { symbolId: 1, volume: 1000000, tradeSide: orderType === 2 ? 1 : 2, label: '' }, ...extra });
  const { S, FakeWS } = makeFake({ pending: [pend(71, 2, { limitPrice: 1.075, stopLoss: 1.07, takeProfit: 1.09 }), pend(72, 3, { stopPrice: 1.07 }),
    { orderId: 73, orderType: 4, orderStatus: 1, closingOrder: true, tradeData: { symbolId: 1, volume: 1000000, tradeSide: 2 }, stopPrice: 1.06 }] });
  const b = createBroker({ dir, crypt, WebSocketImpl: FakeWS }), seen = [];
  b.on('orders', l => seen.push(l.map(o => o.id)));
  b.setApp('id', 's'); fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  await b.start();
  assert.deepStrictEqual(b.orders.map(o => o.id), [71, 72], 'tylko limit/stop, bez zleceń SL/TP pozycji');
  const o = b.orders[0];
  assert.deepStrictEqual([o.sym, o.side, o.type, o.price, o.units, o.lots, o.sl, o.tp], ['EUR/USD', 'BUY', 'LIMIT', 1.075, 10000, 0.1, 1.07, 1.09]);
  assert.deepStrictEqual([b.orders[1].type, b.orders[1].side, b.orders[1].price], ['STOP', 'SELL', 1.07]);
  // kasowanie: zapytanie do brokera i zniknięcie z listy
  assert.deepStrictEqual(await b.cancelOrder(71), { ok: true });
  const req = S.sent.find(m => m.payloadType === PT.CANCEL_ORDER_REQ); assert.deepStrictEqual(req.payload, { ctidTraderAccountId: 111, orderId: 71 });
  await wait(() => b.orders.length === 1); assert.strictEqual(b.orders[0].id, 72);
  // zlecenie, którego już nie ma u brokera: błąd i odświeżona lista
  S.pending.length = 0;
  await assert.rejects(b.cancelOrder(72), /Nie ma takiego zlecenia/);
  assert.deepStrictEqual(b.orders, []);
  // nowe zlecenie złożone w cTraderze pojawia się z wydarzenia wykonania, wykonane znika
  S.push(PT.EXECUTION_EVENT, { executionType: 2, order: pend(80, 2, { limitPrice: 1.071 }) });
  await wait(() => b.orders.some(x => x.id === 80));
  S.push(PT.EXECUTION_EVENT, { executionType: 3, order: { ...pend(80, 2, { limitPrice: 1.071 }), orderStatus: 2 }, position: { positionId: 9, tradeData: { symbolId: 1, volume: 1000000, tradeSide: 1 } } });
  await wait(() => !b.orders.length);
  assert.ok(seen.length >= 4);
  b.stop();
});

test('OAuth: odpowiedź tokenu i błąd', () => {
  const t = oauth.tokenFrom({ accessToken: 'a', refreshToken: 'r', expiresIn: 100 }, 1000); assert.deepStrictEqual(t, { accessToken: 'a', refreshToken: 'r', expiresAt: 101000 });
  assert.throws(() => oauth.tokenFrom({ errorCode: 'ACCESS_DENIED', description: 'Odmowa' }), /Odmowa/);
  assert.strictEqual(oauth.REDIRECT, 'http://localhost:5718/callback');
});

test('OAuth: logowanie przez przeglądarkę i powrót na localhost', async () => {
  let opened = null;
  const fetchImpl = async url => { assert.ok(url.startsWith(oauth.TOKEN_URL) && url.includes('code=KOD') && url.includes('grant_type=authorization_code')); return { json: async () => ({ accessToken: 'AT', refreshToken: 'RT', expiresIn: 2628000 }) }; };
  const p = oauth.login({ clientId: 'cid', clientSecret: 'sec', openExternal: u => { opened = u; }, fetchImpl });
  await wait(() => opened);
  const u = new URL(opened); assert.strictEqual(u.searchParams.get('redirect_uri'), oauth.REDIRECT); assert.strictEqual(u.searchParams.get('scope'), 'trading');
  const bad = await fetch(`http://127.0.0.1:${oauth.PORT}/callback?code=KOD&state=zly`); assert.strictEqual(bad.status, 400);
  const ok = await fetch(`http://127.0.0.1:${oauth.PORT}/callback?code=KOD&state=${u.searchParams.get('state')}`); assert.strictEqual(ok.status, 200);
  const tok = await p; assert.strictEqual(tok.accessToken, 'AT');
});

test('broker: instrumenty dodatkowe — subskrypcja po nazwie (też alternatywnej), brakujące zgłoszone, z M1 (Scalping M1), bez M5', async () => {
  const dir = tmp(), syms = [['EURUSD', 1, 5, 4], ['GBPUSD', 2, 5, 4], ['USDJPY', 3, 3, 2], ['USDCHF', 4, 5, 4], ['AUDUSD', 5, 5, 4], ['USDCAD', 6, 5, 4], ['EURJPY', 7, 3, 2], ['XAUUSD', 41, 2, 1],
    ['XTIUSD', 50, 3, 2], ['NAS100', 51, 2, 1], ['US30', 52, 2, 1], ['US3000', 53, 2, 1]];
  const { S, FakeWS } = makeFake({ symbols: syms });
  const b = createBroker({ dir, crypt, WebSocketImpl: FakeWS, extras: () => ['XTI/USD', 'USTEC', 'US30', 'JP225'] });
  try {
  b.setApp('id1', 'sekret'); fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  await b.start(); assert.strictEqual(b.state, 'live', b.text);
  assert.strictEqual(b.symbols['USTEC'].name, 'NAS100'); assert.strictEqual(b.symbols['US30'].id, 52); assert.strictEqual(b.symbols['XTI/USD'].pip, 0.01);
  assert.deepStrictEqual(b.missing, ['JP225']); assert.deepStrictEqual(b.status().missing, ['JP225']);
  // nowe połączenie: do czasu sprawdzenia symboli lista brakujących jest nieznana (null), a nie stara
  const again = b.start(); assert.strictEqual(b.status().missing, null); await again; assert.deepStrictEqual(b.status().missing, ['JP225']);
  assert.strictEqual(S.sent.find(m => m.payloadType === PT.SUBSCRIBE_SPOTS_REQ).payload.symbolId.length, 11);
  const bars = S.sent.filter(m => m.payloadType === PT.GET_TRENDBARS_REQ && [50, 51, 52].includes(m.payload.symbolId)).map(m => m.payload.period);
  // od 17.12.2026 Scalping M1 działa też na instrumentach dodatkowych: M1 tak, M5 (tylko CPR) nadal nie
  assert.ok(bars.length && bars.includes(1) && !bars.includes(5), 'M1 tak, M5 nie dla instrumentów dodatkowych');
  } finally { b.stop(); } // przy nieudanym teście połączenie i timery nie mogą zawiesić całego zestawu testów
});

test('broker: historia zamkniętych z cTradera (DealList) — etykieta z transakcji otwierającej, kierunek pozycji, wynik', async () => {
  const dir = tmp(), { S, FakeWS } = makeFake(), T0 = Date.now() - 3600e3;
  S.deals = [
    { dealId: 1, positionId: 77, symbolId: 6, tradeSide: 2, volume: 2400000, filledVolume: 2400000, executionTimestamp: T0, executionPrice: 1.4456, dealStatus: 2, label: 'SGFX', comment: 'SGFX VPS 12' },
    { dealId: 2, positionId: 77, symbolId: 6, tradeSide: 1, volume: 2400000, filledVolume: 2400000, executionTimestamp: T0 + 1800e3, executionPrice: 1.44366, dealStatus: 2, label: '', comment: '',
      closePositionDetail: { entryPrice: 1.4456, grossProfit: 3226, swap: 0, commission: -144, closedVolume: 2400000, moneyDigits: 2 } },
    { dealId: 3, positionId: 80, symbolId: 1, tradeSide: 1, volume: 100000, executionTimestamp: T0 - 9 * 86400e3, executionPrice: 1.1, dealStatus: 2 }, // otwarcie sprzed tygodnia (drugie zapytanie)
    { dealId: 4, positionId: 80, symbolId: 1, tradeSide: 2, volume: 100000, executionTimestamp: T0 - 8 * 86400e3, executionPrice: 1.099, dealStatus: 2, closePositionDetail: { entryPrice: 1.1, grossProfit: -1000, closedVolume: 100000, moneyDigits: 2 } }];
  const b = createBroker({ dir, crypt, WebSocketImpl: FakeWS });
  try {
    b.setApp('id1', 'sekret'); fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
    await b.start(); const L = await b.refreshClosed();
    assert.strictEqual(L.length, 2);
    assert.deepStrictEqual([L[0].sym, L[0].side, L[0].units, L[0].pnl, L[0].pips, L[0].label, L[0].comment, L[0].openT], ['USD/CAD', 'SELL', 24000, 30.82, 19.4, 'SGFX', 'SGFX VPS 12', T0]);
    assert.deepStrictEqual([L[1].sym, L[1].side, L[1].pnl, L[1].label], ['EUR/USD', 'BUY', -10, '']);
    assert.ok(S.sent.filter(m => m.payloadType === PT.DEAL_LIST_REQ).every(m => m.payload.toTimestamp - m.payload.fromTimestamp <= 7 * 86400e3), 'najwyżej tydzień na zapytanie');
  } finally { b.stop(); }
});
