// Serwer bez okna na atrapie cTradera (bez sieci): logowanie z zapisanym tokenem, strona na żywo, automat tylko na demo, sterowanie.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { syncShared } = require('../core');
syncShared();
const { createServer } = require('../core');
const { createCrypt } = require('../crypt');
const { SHIM } = require('../page');
const { makeFake } = require('../../macos/test/fake-ctrader');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sgfx-srv-'));
const wait = (cond, ms = 20000) => new Promise((res, rej) => { const t0 = Date.now(); const k = setInterval(() => { if (cond()) { clearInterval(k); res(); } else if (Date.now() - t0 > ms) { clearInterval(k); rej(new Error('timeout')); } }, 20); });
const noNet = async () => { throw new Error('brak sieci w teście'); };

test('szyfrowanie: zapis i odczyt, inny klucz nie odczyta', () => {
  const a = createCrypt(tmp()), b = createCrypt(tmp());
  const enc = a.encrypt('{"x":1}');
  assert.strictEqual(a.decrypt(enc), '{"x":1}');
  assert.ok(!enc.toString().includes('"x"'));
  assert.throws(() => b.decrypt(enc));
});

test('pola sygnału w serwerze takie same jak w web/app.js', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'app.js'), 'utf8');
  const pick = s => { const m = s.match(/SIM\.on\('signal', s => fx\.signal\(\{[\s\S]*?\}\)\);/); return m && m[0].replace(/\s+/g, ' '); };
  assert.ok(pick(app), 'nie znalazłem sygnału w app.js');
  assert.strictEqual(pick(SHIM), pick(app));
});

test('serwer: połączenie, strona na żywo, automat na demo, blokada live, stop', async () => {
  const dir = tmp(), { FakeWS } = makeFake(), crypt = createCrypt(dir), logs = [];
  const S = createServer({ dir, crypt, WebSocketImpl: FakeWS, fetchImpl: noNet, log: (...a) => logs.push(a.join(' ')), sync: false });
  assert.ok(S.broker.setApp('id1', 'sekret').ok);
  fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  S.start();
  await wait(() => S.broker.state === 'live');
  await wait(() => S.R.live, 30000);
  let st = await S.control('status');
  assert.strictEqual(st.ct.account.isLive, false);
  assert.strictEqual(st.page.mode, 'live');
  assert.ok(st.page.assets.length >= 8);
  assert.ok(st.page.strategy);
  // automat na demo
  let r = await S.control('auto', { on: true });
  assert.ok(r.ok, r.error);
  st = await S.control('status');
  assert.strictEqual(st.trade.enabled, true); assert.strictEqual(st.trade.exec, 'auto');
  // ustawienia z limitami
  r = await S.control('set', { key: 'riskPct', value: '0,5' }); assert.strictEqual(r.value, 0.5);
  r = await S.control('set', { key: 'riskPct', value: '50' }); assert.strictEqual(r.value, 2, 'limit z trader.js');
  assert.ok((await S.control('set', { key: 'enabled', value: 'true' })).error);
  // konto live: odmowa
  assert.match((await S.control('account', { id: 222 })).error, /demo/);
  // konto z aplikacji: to samo = bez zmian (automat zostaje), nieznane = podpowiedź o ponownym logowaniu
  r = await S.control('account', { id: 111, keep: true }); assert.ok(r.same, r.error);
  assert.strictEqual((await S.control('status')).trade.enabled, true);
  assert.match((await S.control('account', { id: 333, keep: true })).error, /sgfx zaloguj/);
  // strategia ręcznie
  r = await S.control('strategy', { id: 'pa' }); assert.ok(r.ok, r.error);
  await wait(() => S.page().call('SG_STATE').strategy === 'pa');
  assert.ok((await S.control('strategy', { id: 'nie-ma' })).error);
  // kolumna „kto”: serwer / aplikacja / ręcznie (po komentarzu zlecenia)
  const keep = S.broker.positions;
  S.broker.positions = [{ id: 1, sym: 'EUR/USD', side: 'BUY', units: 1000, price: 1.08, label: 'SGFX', comment: 'SGFX VPS 1001' },
    { id: 2, sym: 'EUR/USD', side: 'BUY', units: 1000, price: 1.08, label: 'SGFX', comment: 'SGFX 1002' },
    { id: 3, sym: 'EUR/USD', side: 'BUY', units: 1000, price: 1.08, label: '', comment: '' }];
  assert.deepStrictEqual(S.trader.wallet().positions.map(p => p.by), ['serwer', 'aplikacja', 'ręcznie']);
  S.broker.positions = keep;
  // stop
  await S.control('kill', {});
  st = await S.control('status'); assert.strictEqual(st.trade.enabled, false);
  // dziennik strony zapisuje się w pliku
  S.stop();
  assert.ok(fs.existsSync(path.join(dir, 'strona.json')));
  assert.ok(logs.some(l => /Strona na żywo/.test(l)));
});

test('serwer: zmiana konta z aplikacji — automat wraca po połączeniu z nowym kontem demo', async () => {
  const dir = tmp(), { FakeWS } = makeFake({ accounts: [{ ctidTraderAccountId: 111, isLive: false, traderLogin: 9001, brokerTitleShort: 'IC Markets' }, { ctidTraderAccountId: 444, isLive: false, traderLogin: 9002, brokerTitleShort: 'IC Markets' }] }), crypt = createCrypt(dir);
  const S = createServer({ dir, crypt, WebSocketImpl: FakeWS, fetchImpl: noNet, log: () => {}, sync: false });
  S.broker.setApp('id1', 'sekret');
  fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  S.start();
  await wait(() => S.broker.state === 'live');
  assert.ok((await S.control('auto', { on: true })).ok);
  const r = await S.control('account', { id: 444, keep: true });
  assert.ok(r.ok && r.auto, r.error);
  await wait(() => S.broker.state === 'live' && S.broker.account && S.broker.account.id === 444 && S.trader.status().settings.enabled);
  // ręcznie (bez auto): handel wyłączony
  assert.ok((await S.control('account', { id: 111 })).ok);
  assert.strictEqual(S.trader.status().settings.enabled, false);
  await wait(() => S.broker.state === 'live' && S.broker.account.id === 111);
  assert.strictEqual(S.trader.status().settings.enabled, false);
  S.stop();
});

test('serwer: konto live wyłącza handel', async () => {
  const dir = tmp(), { FakeWS } = makeFake({ accounts: [{ ctidTraderAccountId: 222, isLive: true, traderLogin: 7001, brokerTitleShort: 'IC Markets' }] }), crypt = createCrypt(dir);
  const S = createServer({ dir, crypt, WebSocketImpl: FakeWS, fetchImpl: noNet, log: () => {}, sync: false });
  S.broker.setApp('id1', 'sekret');
  fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  S.start();
  await wait(() => S.broker.state === 'live');
  assert.match((await S.control('auto', { on: true })).error, /demo/);
  S.stop();
});

test('serwer: włączony automat wraca po restarcie usługi i ponownym logowaniu (demo); po „automat off” nie', async () => {
  const dir = tmp(), crypt = createCrypt(dir);
  const token = () => fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  const boot = () => { const { FakeWS } = makeFake(); const S = createServer({ dir, crypt, WebSocketImpl: FakeWS, fetchImpl: noNet, log: () => {}, sync: false }); S.broker.setApp('id1', 'sekret'); S.start(); return S; };
  token();
  let S = boot(); await wait(() => S.broker.state === 'live');
  assert.strictEqual(S.trader.status().settings.enabled, false, 'bez wcześniejszego włączenia startuje wyłączony');
  assert.ok((await S.control('auto', { on: true })).ok);
  S.stop();
  // restart: automat wraca sam
  S = boot(); await wait(() => S.broker.state === 'live' && S.trader.status().settings.enabled);
  assert.strictEqual(S.trader.status().settings.exec, 'auto');
  assert.ok(S.R.events.some(e => /Po restarcie/.test(e.body)));
  // ponowne logowanie: automat wraca po połączeniu
  // (logowanie OAuth czeka na przeglądarkę, więc sprawdzam tylko, że po nim automat czeka na to samo konto demo)
  await S.control('login').catch(() => {});
  assert.strictEqual(S.R.reAuto, 111);
  // automat off: po restarcie zostaje wyłączony
  await S.control('auto', { on: false }); S.stop();
  S = boot(); await wait(() => S.broker.state === 'live'); await new Promise(r => setTimeout(r, 300));
  assert.strictEqual(S.trader.status().settings.enabled, false);
  // STOP też czyści pamięć
  assert.ok((await S.control('auto', { on: true })).ok); await S.control('kill', {}); S.stop();
  S = boot(); await wait(() => S.broker.state === 'live'); await new Promise(r => setTimeout(r, 300));
  assert.strictEqual(S.trader.status().settings.enabled, false);
  S.stop();
});

test('serwer: zapamiętany automat nie włącza się na koncie live', async () => {
  const dir = tmp(), crypt = createCrypt(dir), { FakeWS } = makeFake({ accounts: [{ ctidTraderAccountId: 222, isLive: true, traderLogin: 7001, brokerTitleShort: 'IC Markets' }] });
  fs.writeFileSync(path.join(dir, 'serwer.json'), JSON.stringify({ extras: [], auto: 222 }));
  fs.writeFileSync(path.join(dir, 'ctrader-token.bin'), crypt.encrypt(JSON.stringify({ accessToken: 'T', refreshToken: 'R', expiresAt: Date.now() + 20 * 86400e3 })));
  const S = createServer({ dir, crypt, WebSocketImpl: FakeWS, fetchImpl: noNet, log: () => {}, sync: false }); S.broker.setApp('id1', 'sekret'); S.start();
  await wait(() => S.broker.state === 'live'); await new Promise(r => setTimeout(r, 300));
  assert.strictEqual(S.trader.status().settings.enabled, false);
  S.stop();
});
