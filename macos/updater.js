// Aktualizacje z GitHub Releases dla niepodpisanej aplikacji macOS.
// Squirrel/electron-updater wymaga podpisu Developer ID, więc podmiana .app odbywa się samodzielnie:
// pobranie ZIP → rozpakowanie (ditto) → po zamknięciu aplikacji skrypt podmienia bundle, podpisuje ad-hoc i uruchamia ponownie.
const { app, dialog, safeStorage, Notification } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const { spawn, execFile } = require('child_process');

const REPO = 'K0V4L/SignalGridFX';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
// Paczki w wydaniu: Signal-Grid-FX-macOS-arm64.zip i Signal-Grid-FX-macOS-x64.zip (w środku „Signal Grid FX.app”).
const ASSET = 'Signal-Grid-FX-macOS-' + (process.arch === 'arm64' ? 'arm64' : 'x64');
const BUNDLE = 'Signal Grid FX.app';

const tokenFile = () => path.join(app.getPath('userData'), 'token.bin');
function getToken() {
  try { const b = fs.readFileSync(tokenFile()); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : ''; } catch { return ''; }
}
function setToken(t) {
  try { if (!t) { fs.rmSync(tokenFile(), { force: true }); return true; }
    if (!safeStorage.isEncryptionAvailable()) return false;
    fs.writeFileSync(tokenFile(), safeStorage.encryptString(t.trim())); return true; } catch { return false; }
}

// porównanie wersji "1.0.12" vs "1.0.9"
function newer(a, b) {
  const pa = a.replace(/^v/, '').split(/[.-]/).map(n => parseInt(n, 10) || 0), pb = b.replace(/^v/, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

const headers = (extra = {}) => { const h = { 'User-Agent': 'SignalGridFX-Updater', 'X-GitHub-Api-Version': '2022-11-28', ...extra }; const t = getToken(); if (t) h.Authorization = 'Bearer ' + t; return h; };

const U = { state: 'idle', latest: null, staged: null, error: '', onchange: null };
const set = (s, extra = {}) => { Object.assign(U, { state: s }, extra); U.onchange && U.onchange(U); };

async function check({ manual = false, auto = true } = {}) {
  if (!app.isPackaged && !process.env.SG_UPDATER_DEV) { if (manual) dialog.showMessageBox({ message: 'Aktualizacje działają tylko w zbudowanej aplikacji.' }); return; }
  if (U.state === 'downloading') return;
  set('checking');
  try {
    const r = await fetch(API, { headers: headers({ Accept: 'application/vnd.github+json' }) });
    if (r.status === 404 || r.status === 401) throw new Error(getToken() ? 'Token nie ma dostępu do repozytorium (sprawdź uprawnienie Contents: read).' : 'Repozytorium jest prywatne — ustaw token GitHub w menu Aktualizacje.');
    if (!r.ok) throw new Error('GitHub odpowiedział ' + r.status);
    const rel = await r.json();
    const ver = rel.tag_name.replace(/^v/, '');
    const asset = (rel.assets || []).find(a => a.name.includes(ASSET) && a.name.endsWith('.zip'));
    U.latest = { ver, notes: rel.body || '', asset };
    if (!newer(ver, app.getVersion())) { set('current'); if (manual) dialog.showMessageBox({ message: `Masz najnowszą wersję (${app.getVersion()}).` }); return; }
    if (!asset) throw new Error(`Wydanie ${ver} nie ma paczki dla ${ASSET}.`);
    if (!auto && !manual) { set('available'); return; }
    await download(asset, ver);
  } catch (e) {
    set('error', { error: e.message });
    if (manual) dialog.showMessageBox({ type: 'warning', message: 'Nie udało się sprawdzić aktualizacji', detail: e.message });
  }
}

async function download(asset, ver) {
  set('downloading');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-grid-fx-')), zip = path.join(dir, asset.name);
  const r = await fetch(asset.url, { headers: headers({ Accept: 'application/octet-stream' }) }); // przekierowanie do CDN gubi nagłówek Authorization — tak ma być
  if (!r.ok) throw new Error('Pobieranie paczki: ' + r.status);
  fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
  await new Promise((res, rej) => execFile('/usr/bin/ditto', ['-x', '-k', zip, dir], e => e ? rej(e) : res()));
  const found = fs.readdirSync(dir).find(f => f.endsWith('.app'));
  if (!found) throw new Error('Paczka nie zawiera aplikacji (.app)');
  const appPath = path.join(dir, found);
  U.staged = { ver, appPath };
  set('ready');
  if (Notification.isSupported()) new Notification({ title: 'Signal Grid FX ' + ver + ' gotowy', body: 'Aktualizacja zostanie zainstalowana przy ponownym uruchomieniu.' }).show();
  const { response } = await dialog.showMessageBox({ type: 'info', buttons: ['Uruchom ponownie teraz', 'Później'], defaultId: 0, cancelId: 1,
    message: `Pobrano Signal Grid FX ${ver}`, detail: (U.latest.notes || '').slice(0, 600) + '\n\nAktualizacja zainstaluje się też automatycznie przy zamknięciu aplikacji.' });
  if (response === 0) install(true);
}

// ścieżka bieżącego bundla .app
function currentBundle() { return path.resolve(path.dirname(process.execPath), '..', '..'); }

let installing = false;
function install(relaunch) {
  if (!U.staged || installing) return false;
  const target = currentBundle();
  if (!target.endsWith('.app') || target.includes('/AppTranslocation/')) {
    dialog.showMessageBoxSync({ type: 'warning', message: 'Nie można podmienić aplikacji', detail: 'Przenieś Signal Grid FX do folderu Aplikacje i uruchom ponownie.' });
    return false;
  }
  try { fs.accessSync(path.dirname(target), fs.constants.W_OK); } catch {
    dialog.showMessageBoxSync({ type: 'warning', message: 'Brak uprawnień do zapisu', detail: `Nie mogę zapisać w ${path.dirname(target)}.` });
    return false;
  }
  installing = true;
  const sh = path.join(os.tmpdir(), 'signal-grid-fx-update.sh');
  fs.writeFileSync(sh, `#!/bin/bash
# czeka na zamknięcie aplikacji, podmienia bundle, podpisuje ad-hoc, opcjonalnie uruchamia
while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done
NEW="$1"; OLD="$2"; DEST="$3"
rm -rf "$OLD.old" && mv "$OLD" "$OLD.old" && mv "$NEW" "$DEST" || { rm -rf "$DEST"; mv "$OLD.old" "$OLD"; exit 1; }
rm -rf "$OLD.old"
xattr -cr "$DEST" 2>/dev/null
codesign --force --deep --sign - "$DEST" 2>/dev/null
${relaunch ? 'open "$DEST"' : ''}
`, { mode: 0o755 });
  const dest = target;
  spawn('/bin/bash', [sh, U.staged.appPath, target, dest], { detached: true, stdio: 'ignore' }).unref();
  app.quit();
  return true;
}

module.exports = { U, check, install, getToken, setToken, newer };
