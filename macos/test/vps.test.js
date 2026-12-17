// Synchronizacja strategii z serwerem VPS przez ssh (atrapa execFile, bez sieci).
'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createVpsSync, normCfg } = require('../vps');

const wait = (cond, ms = 2000) => new Promise((res, rej) => { const t0 = Date.now(); const k = setInterval(() => { if (cond()) { clearInterval(k); res(); } else if (Date.now() - t0 > ms) { clearInterval(k); rej(new Error('timeout')); } }, 5); });

test('adres serwera: login@host, port; bez opcji ssh w adresie', () => {
  assert.deepStrictEqual(normCfg({ target: ' ubuntu@57.129.200.236 ', port: '2222' }), { target: 'ubuntu@57.129.200.236', port: 2222 });
  assert.deepStrictEqual(normCfg({ target: '' }), { target: '', port: 22 });
  assert.throws(() => normCfg({ target: '-oProxyCommand=x@h' }));
  assert.throws(() => normCfg({ target: 'ubuntu@host; rm' }));
  assert.throws(() => normCfg({ target: 'host' }));
  assert.throws(() => normCfg({ target: 'a@b', port: 70000 }));
});

test('ręczna zmiana: ssh -p port login@host sgfx strategia id; ostatnia wygrywa; harmonogram', async () => {
  const calls = [], results = [];
  let release = null;
  const exec = (bin, args, opts, cb) => { calls.push(args); if (!release) release = () => cb(null, 'Strategia: ok', ''); else cb(null, 'ok', ''); };
  const V = createVpsSync({ getCfg: () => ({ target: 'ubuntu@1.2.3.4', port: 2222 }), execFileImpl: exec, onResult: r => results.push(r) });
  assert.ok(V.strategy('pa'));
  V.strategy('dt'); V.strategy('sx'); // w kolejce zostaje tylko ostatnia
  V.schedule(false);
  release();
  await wait(() => results.length === 3);
  assert.deepStrictEqual(calls.map(a => a.slice(-3)), [['sgfx', 'strategia', 'pa'], ['sgfx', 'strategia', 'sx'], ['sgfx', 'harmonogram', 'off']]);
  assert.deepStrictEqual(calls[0].slice(0, 9), ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=accept-new', '-p', '2222', 'ubuntu@1.2.3.4']);
  assert.ok(results.every(r => r.ok));
  assert.strictEqual(V.strategy('zła id!'), false);
});

test('bez serwera nic nie wysyła; błąd logowania SSH czytelny', async () => {
  const calls = [];
  const off = createVpsSync({ getCfg: () => ({ target: '' }), execFileImpl: (...a) => calls.push(a) });
  assert.strictEqual(off.strategy('pa'), false); assert.strictEqual(calls.length, 0);
  const results = [];
  const V = createVpsSync({ getCfg: () => ({ target: 'u@h', port: 22 }), execFileImpl: (b, a, o, cb) => cb(new Error('exit 255'), '', 'u@h: Permission denied (publickey,password).'), onResult: r => results.push(r) });
  V.strategy('pa'); await wait(() => results.length);
  assert.strictEqual(results[0].ok, false); assert.match(results[0].text, /ssh-copy-id/);
});

test('konto z aplikacji: sgfx konto <id> auto; tylko liczby', async () => {
  const calls = [], results = [];
  const V = createVpsSync({ getCfg: () => ({ target: 'u@h', port: 22 }), execFileImpl: (b, a, o, cb) => { calls.push(a); cb(null, 'Przełączono', ''); }, onResult: r => results.push(r) });
  assert.ok(V.account(49945524));
  await wait(() => results.length === 1);
  assert.deepStrictEqual(calls[0].slice(-4), ['sgfx', 'konto', '49945524', 'auto']);
  assert.strictEqual(V.account('12; rm -rf'), false);
  assert.strictEqual(V.account('-1'), false);
});
