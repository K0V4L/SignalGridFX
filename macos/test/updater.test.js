// Pobieranie aktualizacji: pełny plik, zawieszone połączenie (brak danych) i ucięty plik — bez sieci, lokalny serwer HTTP.
const test = require('node:test'), assert = require('node:assert');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
process.env.SG_UPD_STALL_MS = '300';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-upd-test-'));
const fakeElectron = { app: { getPath: () => tmp, getVersion: () => '1.0.82', isPackaged: false }, dialog: {}, Notification: { isSupported: () => false },
  safeStorage: { isEncryptionAvailable: () => false } };
const load = Module._load;
Module._load = function (req, ...a) { return req === 'electron' ? fakeElectron : load.call(this, req, ...a); };
const updater = require('../updater');
Module._load = load;

const body = Buffer.alloc(200000, 7);
const srv = http.createServer((q, r) => {
  if (q.url === '/ok') { r.writeHead(200, { 'content-length': body.length }); r.end(body); }
  else if (q.url === '/stall') { r.writeHead(200, { 'content-length': body.length }); r.write(body.subarray(0, 1000)); } // potem cisza
  else if (q.url === '/short') { r.writeHead(200, { 'content-length': body.length }); r.write(body.subarray(0, 1000)); setTimeout(() => r.destroy(), 50); }
  else { r.writeHead(404); r.end(); }
});
test.before(() => new Promise(res => srv.listen(0, '127.0.0.1', res)));
test.after(() => { srv.closeAllConnections(); srv.close(); });
const url = p => `http://127.0.0.1:${srv.address().port}${p}`;

test('pobiera cały plik i raportuje postęp', async () => {
  const f = path.join(tmp, 'a.zip'); let last = 0;
  await updater.fetchFile(url('/ok'), f, (got, total) => { last = got; assert.equal(total, body.length); });
  assert.equal(fs.statSync(f).size, body.length); assert.equal(last, body.length);
});
test('zawieszone pobieranie kończy się błędem zamiast wisieć', async () => {
  await assert.rejects(updater.fetchFile(url('/stall'), path.join(tmp, 'b.zip')), /stanęło/);
});
test('ucięte połączenie = błąd', async () => {
  await assert.rejects(updater.fetchFile(url('/short'), path.join(tmp, 'c.zip')));
});
test('HTTP 404 = błąd', async () => {
  await assert.rejects(updater.fetchFile(url('/x'), path.join(tmp, 'd.zip')), /404/);
});
test('failedInstall: wersja się nie zmieniła → komunikat; zmieniła → nic', () => {
  fs.writeFileSync(path.join(tmp, 'update-pending.json'), JSON.stringify({ from: '1.0.81', to: '1.0.83' }));
  assert.equal(updater.failedInstall().to, '1.0.83');
  assert.equal(updater.failedInstall(), null); // znacznik zużyty
  fs.writeFileSync(path.join(tmp, 'update-pending.json'), JSON.stringify({ from: '1.0.81', to: '1.0.82' }));
  assert.equal(updater.failedInstall(), null);
});
