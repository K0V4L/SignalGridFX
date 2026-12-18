// Signal Grid FX — aplikacja macOS (Electron): dashboard sygnałów forex z danymi z IC Markets przez cTrader Open API.
'use strict';
const { app, BrowserWindow, Menu, shell, Notification, ipcMain, screen, dialog, safeStorage, powerSaveBlocker } = require('electron');
const path = require('path'), fs = require('fs');
const NAME = 'Signal Grid FX';
app.setName(NAME);
const updater = require('./updater');
const { createBroker } = require('./broker');
const { createTrader } = require('./trader');
const { createCalendar } = require('./calendar');
const { runBacktest } = require('./backtest-run');
const STRAT = require('./shared/strategies.js');
const SCHED = require('./shared/schedule.js');
const SLTP = require('./shared/sltp.js');
const { createVpsSync, normCfg: vpsNorm, limitDiff, LIMIT_KEYS, describe: vpsDescribe } = require('./vps');

const cfgFile = () => path.join(app.getPath('userData'), 'ustawienia.json');
let cfg = { bounds: { width: 1600, height: 1000 }, source: 'ctrader', notify: true, minConf: 0.6, autoUpdate: true };
try { Object.assign(cfg, JSON.parse(fs.readFileSync(cfgFile(), 'utf8'))); } catch {}
const save = () => { try { fs.writeFileSync(cfgFile(), JSON.stringify(cfg)); } catch {} };
const log = (...a) => { if (!app.isPackaged || process.env.SG_DEBUG) console.log('[sgfx]', ...a); };

let win, broker, trader, calendar, tradeWin, tokenWin, lastBacktest = null, btRunning = false;
const page = js => win && !win.isDestroyed() && win.webContents.executeJavaScript(js).catch(() => {});
const toPage = m => { if (win && !win.isDestroyed()) win.webContents.send('fx:event', m); };
const FX = require('./shared/fx.js');
// instrumenty dodatkowe (prośba użytkownika 16.12.2026): lista w ustawieniach, strona dostaje ją w adresie (?x=…), broker subskrybuje te symbole
const extras = () => FX.extrasFrom(cfg.extras || []);
function load() { win.loadFile(path.join(__dirname, 'app', 'index.html'), { hash: cfg.source, query: { x: extras().join(',') } }); }
// zmiana listy instrumentów: zapis, ponowne połączenie z cTraderem (nowe subskrypcje) i przeładowanie strony. Otwarte pozycje zostają u brokera z SL/TP.
function setExtras(list) {
  const next = FX.extrasFrom(Array.isArray(list) ? list : []), prev = extras();
  if (next.join(',') === prev.join(',')) return { ok: true, list: next, same: true };
  cfg.extras = next; save(); log('instrumenty dodatkowe', next.join(', ') || 'brak');
  if (broker && broker.state !== 'off' && broker.state !== 'need-app' && broker.state !== 'need-login') broker.start();
  setTimeout(load, 150);
  return { ok: true, list: next };
}
function setSource(id) { cfg.source = id; save(); load(); buildMenu(); }

// ===== serwer VPS: ręczna zmiana strategii i harmonogramu idzie też na serwer (macos/vps.js) =====
const vps = createVpsSync({ getCfg: () => cfg.vps, log,
  onResult: r => { if (!r.ok && /^konto /.test(r.cmd)) vpsAccId = null; /* ponowi przy następnym połączeniu */ if (tradeWin) tradeWin.webContents.send('sg:vps', vpsState()); if (!r.ok) toPage({ type: 'update', k: 'err', text: 'Serwer VPS: ' + r.text, ms: 12000 }); else toPage({ type: 'update', k: 'ok', text: 'Serwer VPS: ' + vpsDescribe(r.cmd), ms: 4000 }); } });
// konto wybrane w aplikacji idzie na serwer (prośba użytkownika 17.12.2026); wysyłane tylko przy zmianie (i raz po starcie aplikacji)
let vpsAccId = null;
function vpsAccount(force) { const a = broker && broker.account; if (!a || (!force && a.id === vpsAccId)) return; if (vps.account(a.id)) vpsAccId = a.id; }
const vpsState = () => ({ target: (cfg.vps && cfg.vps.target) || '', port: (cfg.vps && cfg.vps.port) || 22, last: vps.last });
// przycisk „Serwer” na belce (prośba użytkownika 17.12.2026): stan automatu na serwerze z `sgfx status` co minutę;
// po błędzie (np. SSH nie wpuszcza) rzadziej — co 10 min, żeby serwer nie zablokował Maca za powtarzane nieudane logowania
let vpsBusy = false, vpsTimer = null;
const pushVps = () => toPage({ type: 'vps', data: { configured: vps.enabled(), busy: vpsBusy, ...(vps.serverState || {}) } });
async function vpsPoll() {
  clearTimeout(vpsTimer); vpsTimer = null;
  if (!vps.enabled()) { vps.serverState = null; pushVps(); return; }
  const s = await vps.status().catch(() => null); pushVps();
  vpsTimer = setTimeout(vpsPoll, s && !s.error ? 60e3 : 600e3);
}
async function vpsAutoToggle() {
  if (!vps.enabled()) return { error: 'Najpierw podaj adres serwera w oknie Handel (⌥⌘T), sekcja 4. Serwer VPS.' };
  if (vpsBusy) return { error: 'Czekam na odpowiedź serwera.' };
  const cur = vps.serverState, on = !(cur && cur.auto);
  if (on) {
    const mac = trader && trader.status().settings.enabled;
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Włącz automat na serwerze', 'Anuluj'], defaultId: 1, cancelId: 1,
      message: 'Włączyć handel automatyczny na serwerze?',
      detail: `Serwer ${cfg.vps.target} będzie składał zlecenia bez pytania na swoim koncie demo${cur && cur.account ? ` (${cur.account})` : ''}, także gdy Mac jest wyłączony. Limity serwera: te zapisane w aplikacji (⌥⌘T).` +
        (mac ? '\n\nUwaga: handel w tej aplikacji też jest włączony. Jeśli Mac i serwer są na tym samym koncie, będą sobie przeszkadzać.' : '') + '\n\nReguły sygnałów nie mają potwierdzonej przewagi. To nie jest porada inwestycyjna.' });
    if (r.response !== 0) return { error: 'Anulowano.' };
  }
  vpsBusy = true; pushVps();
  try { const r = await vps.auto(on); if (tradeWin) tradeWin.webContents.send('sg:vps', vpsState()); return r; }
  finally { vpsBusy = false; pushVps(); clearTimeout(vpsTimer); vpsTimer = setTimeout(vpsPoll, 60e3); }
}

// ===== cTrader, kalendarz, handel =====
function initServices() {
  if (process.env.SG_PLAINTEXT_KEYCHAIN && safeStorage.setUsePlainTextEncryption) safeStorage.setUsePlainTextEncryption(true); // tylko testy w CI (Linux bez pęku kluczy)
  const crypt = { available: () => safeStorage.isEncryptionAvailable(), encrypt: s => safeStorage.encryptString(s), decrypt: b => safeStorage.decryptString(b) };
  let WS = globalThis.WebSocket; if (!WS) { try { WS = require('ws'); } catch {} }
  broker = createBroker({ dir: app.getPath('userData'), crypt, openExternal: url => shell.openExternal(url), WebSocketImpl: WS, log, extras });
  broker.on('status', s => { toPage({ type: 'status', ...s }); pushTrade(); buildMenuSoon(); });
  broker.on('tick', t => toPage({ type: 'tick', ...t }));
  broker.on('bars', b => toPage({ type: 'bars', ...b }));
  broker.on('symbols', list => toPage({ type: 'symbols', list }));
  broker.on('orders', list => toPage({ type: 'orders', list }));
  broker.on('account', () => { toPage({ type: 'status', ...broker.status() }); pushTrade(); vpsAccount(); });
  broker.on('closed', () => pushTrade()); // historia zamkniętych z cTradera (Dziennik: zamknięte na koncie, także pozycje serwera VPS)
  calendar = createCalendar({ dir: app.getPath('userData'), log, onChange: c => toPage({ type: 'calendar', ...c }) });
  calendar.start();
  trader = createTrader({ dir: app.getPath('userData'), broker, confirm: confirmTrade, log, calendar: () => calendar.get().events,
    notify: (title, body) => { if (Notification.isSupported()) new Notification({ title, body }).show(); },
    onChange: () => { clearTimeout(pushT); pushT = setTimeout(pushTrade, 150); } });
  setInterval(() => trader.poll().catch(() => {}), 10000);
  setInterval(() => { if (broker.connected() && broker.positions.length) toPage({ type: 'wallet', data: trader.wallet() }); }, 2000); // wynik otwartych pozycji na bieżąco
  broker.start();
}
let pushT = null, lastMenuKey = '';
function pushTrade() {
  if (!trader) return;
  const s = trader.status();
  if (tradeWin) tradeWin.webContents.send('sg:trade:status', { ...s, ct: broker.status() });
  toPage({ type: 'wallet', data: trader.wallet() });
  toPage({ type: 'trail', data: trader.trailCfg() });
  toPage({ type: 'trade', data: { enabled: s.settings.enabled, exec: s.settings.exec, isLive: !!(s.account && s.account.isLive), open: s.positions.length, maxOpen: s.settings.maxOpen, pnl: s.day.pnl, ccy: s.account && s.account.ccy, halted: s.day.halted, asking: s.asking, riskPct: s.settings.riskPct, connected: broker.connected(), hasAccount: !!broker.account } });
  const key = [s.settings.enabled, s.settings.exec, s.day.halted, broker.state, broker.account && broker.account.id, broker.accounts.length].join('|');
  if (key !== lastMenuKey) { lastMenuKey = key; buildMenuSoon(); }
}
let menuT = null; const buildMenuSoon = () => { clearTimeout(menuT); menuT = setTimeout(buildMenu, 100); };

// powiadomienia systemowe o sygnałach (maks. 1 na 20 s, tylko pewność >= minConf, bez wyciszonych)
let lastNote = 0;
function notifySignal(s) {
  if (!cfg.notify || s.muted || s.closed || s.costly || s.conf < cfg.minConf || !Notification.isSupported() || Date.now() - lastNote < 20000) return;
  lastNote = Date.now();
  const buy = s.side === 'BUY', P = FX.pair(s.sym), d = P ? P.digits : s.sym.includes('JPY') ? 3 : 5;
  const n = new Notification({ title: `${buy ? '▲ KUP' : '▼ SPRZEDAJ'} ${s.sym}${s.live ? '' : ' (symulacja)'}`,
    body: `${s.stratName ? s.stratName + ' · ' : ''}Cena ${s.price.toFixed(d)} · SL ${s.slPips.toFixed(1)} / TP ${s.tpPips.toFixed(1)} pips · pewność ${Math.round(s.conf * 100)}%${s.passH4 ? '' : ' · przeciw H4'}` });
  n.on('click', () => { win.show(); win.focus(); }); n.show();
}

// Okienko potwierdzenia zlecenia: domyślny przycisk „Pomiń”, po czasie zamyka się samo bez zlecenia
async function confirmTrade(sig, text, st) {
  if (!win) return false;
  if (win.isMinimized()) win.restore(); win.show();
  if (!win.isFocused() && Notification.isSupported()) new Notification({ title: `Sygnał ${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym}`, body: 'Potwierdź zlecenie w oknie Signal Grid FX' }).show();
  app.dock && app.dock.bounce('critical');
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), st.confirmSec * 1000);
  try {
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: [sig.side === 'BUY' ? 'Kup' : 'Sprzedaj', 'Pomiń'], defaultId: 1, cancelId: 1, signal: ac.signal,
      message: (st.isLive ? '⚠︎ KONTO LIVE · ' : '[DEMO] ') + text,
      detail: (sig.stratName ? `Strategia: ${sig.stratName}\n` : '') + (sig.via === 'ticket' ? `Zlecenie ręczne ${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym} @ ${sig.price}` : `Sygnał ${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym} @ ${sig.price} · pewność ${Math.round(sig.conf * 100)}%`) + (sig.verdict != null ? ` · werdykt sieci ${sig.verdict} (${sig.decision})` : '') +
        `\nSL ${sig.slPips.toFixed(1)} pips i TP ${sig.tpPips.toFixed(1)} pips zostaną ustawione u brokera razem ze zleceniem.` + (sig.exp ? `\nJeśli do ${new Date(sig.exp).toTimeString().slice(0, 5)} pozycja nie dojdzie do SL ani TP, aplikacja zamknie ją po cenie rynkowej.` : '') + `\nOkienko zamknie się samo po ${st.confirmSec} s (bez zlecenia). To nie jest porada inwestycyjna.`
    });
    return r.response === 0 && !ac.signal.aborted;
  } catch { return false; } finally { clearTimeout(t); }
}

// zmiany ustawień handlu; konto live i automat wymagają wyraźnej zgody
async function setTrade(patch) {
  const cur = trader.status(), a = broker.account;
  const autoNow = patch.exec === 'auto' && cur.settings.exec !== 'auto';
  if (patch.enabled === true && !cur.settings.enabled && a) {
    const r = await dialog.showMessageBox(tradeWin || win, { type: 'warning', buttons: [a.isLive ? 'Włącz handel na koncie LIVE' : autoNow ? 'Włącz handel automatyczny na demo' : 'Włącz handel na demo', 'Anuluj'], defaultId: 1, cancelId: 1,
      message: a.isLive ? 'Włączyć handel prawdziwymi pieniędzmi?' : autoNow ? 'Włączyć handel automatyczny na koncie demo?' : 'Włączyć handel na koncie demo?',
      detail: `Konto ${a.isLive ? 'LIVE' : 'demo'} ${a.login}. ${autoNow && !a.isLive ? 'Zlecenia rynkowe będą składane bez pytania przy każdym wejściu spełniającym warunki (źródło: ' + (cur.settings.source === 'net' ? 'sieć decyzyjna, werdykt ALERT' : 'sygnały strategii') + '). Przy pełnym limicie pozycji słabsza pozycja może zostać zamknięta na rzecz silniejszego sygnału.' : 'Start w trybie z potwierdzeniem każdego zlecenia.'} Ryzyko ${cur.settings.riskPct}% salda na transakcję, dzienny limit straty ${cur.settings.dailyLossPct}%, maks. pozycji: ${cur.settings.maxOpen}, dźwignia do 1:${cur.settings.maxLeverage}. Trailing stop: ${cur.settings.trailOn ? `włączony (break-even po ${cur.settings.trailBeR} × SL, potem ${cur.settings.trailAtr} × ATR za ceną)` : 'wyłączony'}. Wyłącznik awaryjny: ⌥⌘K.\n\nReguły sygnałów nie mają potwierdzonej przewagi. To nie jest porada inwestycyjna.` });
    if (r.response !== 0) return { error: 'Anulowano.' };
    if (autoNow && !a.isLive) return applyTrade(patch); // jedno okienko zamiast dwóch
  }
  if (autoNow) {
    const r = await dialog.showMessageBox(tradeWin || win, { type: 'warning', buttons: ['Włącz automat', 'Anuluj'], defaultId: 1, cancelId: 1,
      message: `Włączyć automat${a && a.isLive ? ' na koncie LIVE' : ''}?`, detail: `Zlecenia będą składane bez pytania przy każdym sygnale spełniającym warunki. Limity zostają: ryzyko ${cur.settings.riskPct}%, dzienna strata ${cur.settings.dailyLossPct}%, maks. pozycji: ${cur.settings.maxOpen}, dźwignia do 1:${cur.settings.maxLeverage}. Wyłącznik awaryjny: ⌥⌘K.` });
    if (r.response !== 0) return { error: 'Anulowano.' };
  }
  return applyTrade(patch);
}
// zapis ustawień; zmienione limity (ryzyko, dzienna strata, maks. pozycji, dźwignia, trailing…) idą też na serwer VPS
function applyTrade(patch) {
  const before = { ...trader.status().settings }, res = trader.setSettings(patch); pushTrade();
  if (res && res.ok) { const d = limitDiff(before, res.settings); if (Object.keys(d).length) vps.limits(d); }
  return res;
}
async function emergencyStop() {
  if (!trader) return;
  await trader.kill({ close: false });
  const n = trader.status().positions.length;
  if (n) {
    const r = await dialog.showMessageBox(tradeWin || win, { type: 'warning', buttons: ['Zostaw z SL/TP', 'Zamknij wszystkie teraz'], defaultId: 0, cancelId: 0,
      message: 'Handel wyłączony.', detail: `Otwarte pozycje aplikacji: ${n}. Mają ustawione SL i TP u brokera. Zamknąć je od razu po cenie rynkowej?` });
    if (r.response === 1) await trader.kill({ close: true });
  } else if (Notification.isSupported()) new Notification({ title: 'Handel wyłączony', body: 'Wyłącznik awaryjny zadziałał. Brak otwartych pozycji aplikacji.' }).show();
  pushTrade();
}

// Kasowanie zlecenia oczekującego z wykresu: zawsze z potwierdzeniem w okienku systemowym (domyślnie „Zostaw”)
async function cancelOrder(id) {
  const o = broker && broker.orders.find(x => x.id === Number(id));
  if (!o) return { error: 'Tego zlecenia już nie ma (wykonało się, wygasło albo zostało skasowane).' };
  const a = broker.account, S = broker.symbols[o.sym], d = S && S.digits != null ? S.digits : 5;
  const kind = `${o.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${o.type === 'STOP_LIMIT' ? 'STOP LIMIT' : o.type}`;
  const size = o.lots != null ? `${+o.lots.toFixed(2)} lot (${Math.round(o.units).toLocaleString('pl-PL')} jedn.)` : `${Math.round(o.units).toLocaleString('pl-PL')} jedn.`;
  const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Skasuj zlecenie', 'Zostaw'], defaultId: 1, cancelId: 1,
    message: `${a && a.isLive ? '⚠︎ KONTO LIVE · ' : '[DEMO] '}Skasować zlecenie oczekujące ${o.sym}?`,
    detail: `${kind} · ${size} @ ${o.price != null ? o.price.toFixed(d) : '–'}` + (o.sl ? ` · SL ${o.sl.toFixed(d)}` : '') + (o.tp ? ` · TP ${o.tp.toFixed(d)}` : '') +
      `\nNr zlecenia ${o.id}${o.label ? ' · ' + o.label : ''}.\n\nZlecenie zostanie usunięte u brokera. Otwarte pozycje się nie zmienią.` });
  if (r.response !== 0) return { error: 'Anulowano.' };
  try { await broker.cancelOrder(o.id); toPage({ type: 'update', k: 'ok', text: `Skasowano zlecenie oczekujące ${o.sym} (nr ${o.id})`, ms: 6000 }); return { ok: true }; }
  catch (e) { const text = `Nie udało się skasować zlecenia ${o.sym}: ${e.message}`; toPage({ type: 'update', k: 'err', text, ms: 12000 }); return { error: text }; }
}

// Pozycje z wykresu: przesunięcie SL/TP (przeciągnięta linia) i zamknięcie (✕). Dotyczy każdej pozycji na koncie, także otwartej ręcznie.
const posFind = id => broker && (broker.positions || []).find(x => x.id === Number(id));
const posDesc = (p, d) => `${p.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${Math.round(p.units).toLocaleString('pl-PL')} jedn. @ ${p.price != null ? p.price.toFixed(d) : '–'}${p.label === trader.LABEL ? ' · pozycja aplikacji' : ' · pozycja otwarta ręcznie'} · nr ${p.id}`;
const pipTxt = v => v == null ? '' : ` (${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1).replace('.', ',')} pips od wejścia)`;
async function amendPosition(id, kind, price) {
  const p = posFind(id); if (!p) return { error: 'Tej pozycji już nie ma (zamknęła się albo została zamknięta).' };
  if (kind !== 'sl' && kind !== 'tp') return { error: 'Nieznany poziom.' };
  const S = broker.symbols[p.sym], q = broker.quotes[p.sym]; if (!S || !q) return { error: 'Brak ceny dla ' + (p.sym || 'tej pary') + '.' };
  const d = S.digits != null ? S.digits : 5, v = SLTP.round(Number(price), d);
  const bad = SLTP.check({ side: p.side, kind, price: v, bid: q.bid, ask: q.ask, pip: S.pip });
  if (bad) { const text = `${p.sym}: ${bad} — nie zmieniono.`; toPage({ type: 'update', k: 'err', text, ms: 8000 }); return { error: text }; }
  const old = kind === 'sl' ? p.sl : p.tp, K = kind.toUpperCase();
  if (old != null && Math.abs(old - v) < 10 ** -d / 2) return { ok: true };
  const a = broker.account, trail = kind === 'sl' && trader.trailActive(p.id);
  const r = await dialog.showMessageBox(win, { type: 'question', buttons: [`Przesuń ${K}`, 'Zostaw'], defaultId: 0, cancelId: 1,
    message: `${a && a.isLive ? '⚠︎ KONTO LIVE · ' : '[DEMO] '}Przesunąć ${K} ${p.sym}?`,
    detail: `${posDesc(p, d)}\n\n${K}: ${old != null ? old.toFixed(d) + pipTxt(SLTP.pips(p.side, p.price, old, S.pip)) : 'brak'}\n  → ${v.toFixed(d)}${pipTxt(SLTP.pips(p.side, p.price, v, S.pip))}\n` +
      `${kind === 'sl' ? 'TP' : 'SL'} bez zmian: ${(kind === 'sl' ? p.tp : p.sl) != null ? (kind === 'sl' ? p.tp : p.sl).toFixed(d) : 'brak'}.` +
      (trail ? '\n\nTrailing stop prowadzi tę pozycję. Po ręcznej zmianie SL trailing dla niej się wyłączy, a SL zostanie tam, gdzie go ustawisz.' : '') });
  if (r.response !== 0) return { error: 'Anulowano.' };
  try { await trader.amendManual(p.id, kind === 'sl' ? v : p.sl, kind === 'tp' ? v : p.tp); pushTrade();
    toPage({ type: 'update', k: 'ok', text: `${p.sym}: ${K} przesunięty na ${v.toFixed(d)}`, ms: 6000 }); return { ok: true }; }
  catch (e) { broker.reconcile().then(pushTrade).catch(() => {}); const text = `Nie udało się przesunąć ${K} ${p.sym}: ${e.message}`; toPage({ type: 'update', k: 'err', text, ms: 12000 }); return { error: text }; }
}
async function closePositionFromChart(id) {
  const p = posFind(id); if (!p) return { error: 'Tej pozycji już nie ma (zamknęła się albo została zamknięta).' };
  const S = broker.symbols[p.sym], d = S && S.digits != null ? S.digits : 5, a = broker.account;
  const w = (trader.wallet().positions || []).find(x => x.id === p.id), ccy = broker.ccy || '';
  const pnl = w && w.pnl != null ? `\nWynik teraz: ${w.pnl >= 0 ? '+' : '−'}${Math.abs(w.pnl).toFixed(2)} ${ccy} (z prowizją i swapem; ostateczny zależy od ceny wykonania).` : '';
  // bez okienka, gdy włączono „zlecenia ręczne bez potwierdzenia” (tylko konto demo)
  const r = trader.noAsk() ? { response: 0 } : await dialog.showMessageBox(win, { type: 'warning', buttons: ['Zamknij pozycję', 'Zostaw'], defaultId: 1, cancelId: 1,
    message: `${a && a.isLive ? '⚠︎ KONTO LIVE · ' : '[DEMO] '}Zamknąć pozycję ${p.sym} po cenie rynkowej?`,
    detail: `${posDesc(p, d)}${p.sl ? ' · SL ' + p.sl.toFixed(d) : ''}${p.tp ? ' · TP ' + p.tp.toFixed(d) : ''}${pnl}\n\nCała pozycja zostanie zamknięta u brokera. Tego nie da się cofnąć.` });
  if (r.response !== 0) return { error: 'Anulowano.' };
  try { await broker.closePosition(p.id, p.units); toPage({ type: 'update', k: 'ok', text: `Zamknięto pozycję ${p.sym} (nr ${p.id})`, ms: 6000 }); return { ok: true }; }
  catch (e) { broker.reconcile().then(pushTrade).catch(() => {}); const text = `Nie udało się zamknąć pozycji ${p.sym}: ${e.message}`; toPage({ type: 'update', k: 'err', text, ms: 12000 }); return { error: text }; }
}

// zlecenie ręczne przeciwne do otwartej pozycji (prośba użytkownika 17.12.2026): zawsze pytanie (także przy „bez potwierdzenia”),
// czy otworzyć nową pozycję, czy zamknąć część (50%) albo całość najstarszej przeciwnej. null = brak przeciwnej albo wybrano „Otwórz nową”.
async function oppositeChoice(sig) {
  if (!broker || !broker.positions) return null;
  const P = broker.positions.filter(p => p.sym === sig.sym && p.side && p.side !== sig.side && p.units > 0);
  if (!P.length) return null;
  const p = P[0], S = broker.symbols[p.sym] || {}, d = S.digits != null ? S.digits : 5, a = broker.account, pl = x => x === 'BUY' ? 'KUP' : 'SPRZEDAJ';
  const step = (S.stepVolume || S.minVolume || 100000) / 100, min = (S.minVolume || 100000) / 100;
  let half = Math.floor(p.units / 2 / step + 1e-9) * step; if (!(half >= min) || p.units - half < min) half = 0;
  const buttons = ['Otwórz nową pozycję', ...(half ? [`Zamknij 50% (${Math.round(half).toLocaleString('pl-PL')} jedn.)`] : []), 'Zamknij całą', 'Anuluj'];
  const r = await dialog.showMessageBox(win, { type: 'question', buttons, defaultId: 0, cancelId: buttons.length - 1,
    message: `${a && a.isLive ? '⚠︎ KONTO LIVE · ' : '[DEMO] '}${sig.sym}: masz otwartą pozycję ${pl(p.side)}. Co zrobić ze zleceniem ${pl(sig.side)}?`,
    detail: `${posDesc(p, d)}${P.length > 1 ? `\n(przeciwnych pozycji na parze: ${P.length}; zamknięcie dotyczy najstarszej)` : ''}\n\nNowa pozycja otworzy się obok otwartej (obie zostaną na koncie). Zamknięcie dzieje się po cenie rynkowej i nie da się go cofnąć.` });
  const b = buttons[r.response] || 'Anuluj';
  if (b === 'Anuluj') return { ok: false, skip: 'anulowano' };
  if (b.startsWith('Otwórz')) return null;
  const units = b.startsWith('Zamknij 50%') ? half : p.units;
  try { await broker.closePosition(p.id, units); broker.reconcile().then(pushTrade).catch(() => {});
    const txt = `${units === p.units ? 'całą pozycję' : '50% pozycji'} ${pl(p.side)} (${Math.round(units).toLocaleString('pl-PL')} jedn., nr ${p.id})`;
    return { ok: true, closed: txt }; }
  catch (e) { broker.reconcile().then(pushTrade).catch(() => {}); return { ok: false, error: `nie udało się zamknąć: ${e.message}` }; }
}

// ===== backtest =====
async function backtest(real) {
  if (btRunning) return;
  btRunning = true;
  const send = data => { lastBacktest = data; toPage({ type: 'backtest', data }); };
  send({ state: 'running', text: real ? 'Łączę z cTraderem…' : 'Liczę na danych symulowanych…' });
  try {
    const outRoot = path.join(app.getPath('documents'), NAME);
    const r = await runBacktest({ broker, real, outRoot, version: app.getVersion(), extraEvents: calendar.get().events, trail: trader.trailCfg(), cacheDir: path.join(app.getPath('userData'), 'historia'),
      onProgress: p => send({ state: 'running', text: `${p.text} (${p.pct}%)` }) });
    send(r);
    toPage({ type: 'update', k: 'ok', text: `Backtest gotowy: ${r.dir}`, ms: 15000 });
  } catch (e) { send({ state: 'error', text: e.message }); }
  finally { btRunning = false; }
}

// ===== menu =====
function buildMenu() {
  const s = trader ? trader.status() : null, st = s ? s.settings : { enabled: false, exec: 'confirm' }, ct = broker ? broker.status() : { accounts: [] };
  const t = [
    { label: NAME, submenu: [{ role: 'about', label: `O aplikacji ${NAME}` }, { type: 'separator' }, { role: 'services', label: 'Usługi' }, { type: 'separator' },
      { role: 'hide', label: `Ukryj ${NAME}` }, { role: 'hideOthers', label: 'Ukryj pozostałe' }, { role: 'unhide', label: 'Pokaż wszystkie' }, { type: 'separator' }, { role: 'quit', label: `Zakończ ${NAME}` }] },
    { role: 'editMenu', label: 'Edycja' },
    { label: 'Źródło danych', submenu: [['ctrader', 'cTrader (IC Markets)'], ['symulacja', 'Symulacja (bez sieci)']].map(([id, label]) => ({ label, type: 'radio', checked: cfg.source === id, click: () => setSource(id) })) },
    { label: 'Konto', submenu: [
      { label: 'Połączenie z cTraderem…', accelerator: 'Alt+CmdOrCtrl+L', click: () => openTradeWindow() },
      { label: ct.state === 'live' ? `Połączono: ${ct.account.isLive ? 'LIVE' : 'demo'} ${ct.account.login}` : 'Stan: ' + (ct.text || ct.state), enabled: false },
      { type: 'separator' },
      ...(ct.accounts.length ? ct.accounts.map(a => ({ label: `${a.isLive ? 'LIVE' : 'Demo'} ${a.login} ${a.broker || ''}`, type: 'radio', checked: !!ct.account && ct.account.id === a.id, click: () => { trader.setSettings({ enabled: false }); broker.setAccount(a.id); } })) : [{ label: 'Brak kont (zaloguj się)', enabled: false }]),
      { type: 'separator' },
      { label: 'Zaloguj ponownie', enabled: ct.hasApp, click: () => broker.login() },
      { label: 'Wyloguj', enabled: ct.hasToken, click: () => { trader.kill({ close: false }); broker.logout(); } }
    ] },
    { label: 'Sygnały', submenu: [
      { label: 'Powiadomienia systemowe', type: 'checkbox', checked: cfg.notify, click: m => { cfg.notify = m.checked; save(); } },
      { label: 'Strategia', submenu: STRAT.LIST.map(s => ({ label: s.name, type: 'radio', checked: STRAT.get(cfg.strategy || STRAT.DEFAULT).id === s.id, click: () => { cfg.strategy = s.id; save(); page(`SG_STRATEGY(${JSON.stringify(s.id)})`); } })) },
      { label: 'Harmonogram strategii (07:55 London breakout · 11:05 Scalping M1 · po zamknięciu NY Swing H4)', type: 'checkbox', checked: cfg.schedule !== false, click: m => { cfg.schedule = m.checked; cfg.schedApplied = null; save(); page(`SG_SCHEDULE(${m.checked})`); schedTick(); } },
      { label: 'Minimalna pewność powiadomień', submenu: [0.5, 0.6, 0.7, 0.8].map(v => ({ label: Math.round(v * 100) + '%', type: 'radio', checked: cfg.minConf === v, click: () => { cfg.minConf = v; save(); } })) }
    ] },
    { label: 'Handel', submenu: [
      { label: 'Ustawienia, limity i pozycje…', accelerator: 'Alt+CmdOrCtrl+T', click: () => openTradeWindow() },
      { label: 'Otwórz pozycję ręcznie…', accelerator: 'Alt+CmdOrCtrl+O', click: () => page('window.SG_TICKET && SG_TICKET()') },
      { type: 'separator' },
      { label: 'Handel włączony', type: 'checkbox', checked: st.enabled, enabled: ct.state === 'live', click: async () => { const r = await setTrade({ enabled: !st.enabled }); if (r.error && r.error !== 'Anulowano.') dialog.showMessageBox(win, { type: 'info', message: r.error }); buildMenu(); } },
      { label: 'Z potwierdzeniem', type: 'radio', checked: st.exec === 'confirm', enabled: st.enabled, click: async () => { await setTrade({ exec: 'confirm' }); buildMenu(); } },
      { label: 'Handel automatyczny (demo)', type: 'checkbox', checked: st.enabled && st.exec === 'auto', enabled: ct.state === 'live' && !!ct.account && !ct.account.isLive,
        click: async () => { const on = st.enabled && st.exec === 'auto'; const r = await setTrade(on ? { enabled: false } : { enabled: true, exec: 'auto' }); if (r.error && r.error !== 'Anulowano.') dialog.showMessageBox(win, { type: 'info', message: r.error }); buildMenu(); } },
      { type: 'separator' },
      { label: 'Automat', type: 'radio', checked: st.exec === 'auto', enabled: st.enabled, click: async () => { const r = await setTrade({ exec: 'auto' }); if (r.error && r.error !== 'Anulowano.') dialog.showMessageBox(win, { type: 'info', message: r.error }); buildMenu(); } },
      { type: 'separator' },
      { label: 'Wyłącznik awaryjny (STOP)', accelerator: 'Alt+CmdOrCtrl+K', click: emergencyStop }
    ] },
    { label: 'Backtest', submenu: [
      { label: 'Backtest na prawdziwych danych (2 lata, wszystkie strategie)', enabled: ct.state === 'live' && !btRunning, click: () => backtest(true) },
      { label: 'Backtest na danych symulowanych (podgląd raportu)', enabled: !btRunning, click: () => backtest(false) },
      { type: 'separator' },
      { label: 'Otwórz folder wyników', click: () => { const d = lastBacktest && lastBacktest.dir || path.join(app.getPath('documents'), NAME); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } }
    ] },
    { label: 'Widok', submenu: [
      { label: 'Przeładuj', accelerator: 'CmdOrCtrl+R', click: () => load() },
      { type: 'separator' }, { role: 'resetZoom', label: 'Rzeczywisty rozmiar' }, { role: 'zoomIn', label: 'Powiększ' }, { role: 'zoomOut', label: 'Pomniejsz' },
      { type: 'separator' },
      { label: 'Dopasuj okno do ekranu', accelerator: 'Alt+CmdOrCtrl+F', click: fitToScreen },
      { label: 'Dopasuj panele do wysokości okna', type: 'checkbox', checked: fitPanels, accelerator: 'Alt+CmdOrCtrl+H', click: m => page(`Layout.setFit(${m.checked})`) },
      { type: 'separator' },
      { label: 'Uporządkuj panele', accelerator: 'Alt+CmdOrCtrl+U', click: () => page('Layout.tidy()') },
      { label: 'Domyślne ustawienia okien', accelerator: 'Alt+CmdOrCtrl+0', click: () => page('Layout.reset()') },
      { label: 'Układ „Jeden ekran”', click: () => page('Layout.compact()') },
      { label: 'Zapisz układ okien…', accelerator: 'Alt+CmdOrCtrl+S', click: () => page('Layout.promptSave()') },
      { label: 'Moje układy', enabled: layouts.length > 0, submenu: layouts.length ? layouts.map((n, i) => ({ label: n, accelerator: i < 9 ? `Alt+CmdOrCtrl+${i + 1}` : undefined, click: () => page(`Layout.apply(${JSON.stringify(n)})`) })) : [{ label: 'Brak', enabled: false }] },
      { label: 'Usuń układ', enabled: layouts.length > 0, submenu: layouts.length ? layouts.map(n => ({ label: n, click: () => { const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Usuń', 'Anuluj'], defaultId: 1, cancelId: 1, message: `Usunąć układ „${n}”?` }); if (r === 0) page(`Layout.remove(${JSON.stringify(n)})`); } })) : [{ label: 'Brak', enabled: false }] },
      { type: 'separator' },
      { role: 'toggleDevTools', label: 'Narzędzia deweloperskie' }
    ] },
    { label: 'Aktualizacje', submenu: [
      { label: `Wersja ${app.getVersion()}` + (updater.U.state === 'ready' ? ` → ${updater.U.staged.ver} (gotowa)` : ''), enabled: false },
      { label: updater.U.state === 'ready' ? 'Zainstaluj i uruchom ponownie' : 'Sprawdź aktualizacje…', click: () => updater.U.state === 'ready' ? updater.install(true) : updater.check({ manual: true }) },
      { label: 'Automatyczne aktualizacje', type: 'checkbox', checked: cfg.autoUpdate, click: m => { cfg.autoUpdate = m.checked; save(); } },
      { type: 'separator' },
      { label: 'Token GitHub…', click: openTokenWindow }
    ] },
    { role: 'windowMenu', label: 'Okno' },
    { role: 'help', label: 'Pomoc', submenu: [{ label: 'Legenda · jak działa aplikacja', accelerator: 'Shift+CmdOrCtrl+/', click: () => page('SG_LEGEND()') }] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}
let layouts = [], fitPanels = false;
function fitToScreen() {
  if (!win) return;
  if (win.isFullScreen()) { win.once('leave-full-screen', () => setTimeout(fitToScreen, 300)); win.setFullScreen(false); return; }
  if (win.isMaximized()) win.unmaximize();
  win.setBounds(screen.getDisplayMatching(win.getBounds()).workArea); page('Layout.setFit(true)');
}

// ===== okna pomocnicze =====
function openTradeWindow() {
  if (tradeWin) return tradeWin.focus();
  tradeWin = new BrowserWindow({ width: 1000, height: 860, minWidth: 760, minHeight: 560, parent: win, title: 'Konto i handel', backgroundColor: '#0c1019',
    webPreferences: { preload: path.join(__dirname, 'preload-trade.js'), contextIsolation: true, sandbox: true } });
  tradeWin.setMenu(null); tradeWin.loadFile(path.join(__dirname, 'trade.html'));
  tradeWin.webContents.on('will-navigate', e => e.preventDefault());
  tradeWin.on('closed', () => { tradeWin = null; backToMain(); });
}
// po zamknięciu okna pomocniczego wracamy do dashboardu (nie zostawiamy użytkownika bez okna)
function backToMain() { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
const fromTradeWin = e => tradeWin && e.sender === tradeWin.webContents;
ipcMain.handle('sg:trade:status', e => fromTradeWin(e) ? { ...trader.status(), ct: broker.status() } : null);
ipcMain.handle('sg:trade:set', async (e, patch) => fromTradeWin(e) ? setTrade(patch || {}) : null);
ipcMain.handle('sg:trade:close', e => { if (fromTradeWin(e)) tradeWin.close(); });
ipcMain.handle('sg:trade:kill', e => fromTradeWin(e) ? emergencyStop() : null);
ipcMain.handle('sg:trade:open', (e, url) => { if (fromTradeWin(e) && /^https:\/\/(openapi\.ctrader\.com|help\.ctrader\.com|www\.icmarkets\.com)\//.test(url)) shell.openExternal(url); });
ipcMain.handle('sg:ct:app', (e, id, secret) => fromTradeWin(e) ? broker.setApp(id, secret) : null);
ipcMain.handle('sg:ct:login', e => fromTradeWin(e) ? broker.login() : null);
ipcMain.handle('sg:ct:logout', e => { if (!fromTradeWin(e)) return null; trader.kill({ close: false }); broker.logout(); return { ok: true }; });
ipcMain.handle('sg:vps:get', e => fromTradeWin(e) ? vpsState() : null);
ipcMain.handle('sg:vps:set', (e, target, port) => { if (!fromTradeWin(e)) return null; try { cfg.vps = vpsNorm({ target, port }); save(); vpsPoll(); return { ok: true, ...vpsState() }; } catch (err) { return { error: err.message }; } });
ipcMain.handle('sg:vps:test', async e => { if (!fromTradeWin(e)) return null; const r = await vps.test(); return r.ok ? { ok: true, out: r.out.split('\n').slice(0, 6).join('\n') } : { error: r.error }; });
ipcMain.handle('sg:vps:push', e => { if (!fromTradeWin(e)) return null; if (!vps.enabled()) return { error: 'Najpierw zapisz adres serwera.' }; vps.strategy(cfg.strategy || STRAT.DEFAULT); vps.schedule(cfg.schedule !== false); vpsAccount(true); if (trader) { const st = trader.status().settings; vps.limits(Object.fromEntries(LIMIT_KEYS.map(k => [k, st[k]]))); } return { ok: true }; });
ipcMain.handle('sg:ct:account', (e, id) => { if (!fromTradeWin(e)) return null; trader.setSettings({ enabled: false }); broker.setAccount(id); return { ok: true }; });

// dashboard
const fromMain = e => win && e.sender === win.webContents;
ipcMain.handle('fx:cmd', async (e, name, args) => {
  if (!fromMain(e)) return null;
  if (name === 'hello') { setTimeout(() => { broker.replay(); const c = calendar.get(); toPage({ type: 'calendar', ...c }); if (lastBacktest) toPage({ type: 'backtest', data: lastBacktest }); pushTrade(); pushVps(); if (!vpsTimer) vpsPoll(); }, 50); return broker.status(); }
  if (name === 'account' || name === 'trade-open') return openTradeWindow();
  if (name === 'kill') return emergencyStop();
  if (name === 'vps-auto') return vpsAutoToggle(); // przycisk „Serwer” na belce: automat na serwerze VPS on/off
  if (name === 'auto') { // przycisk „Automat” na belce (prośba użytkownika 16.12.2026): to samo co menu Handel → Handel automatyczny
    if (!trader) return { error: 'Handel niedostępny.' };
    if (!broker.connected() || !broker.account) return { error: 'Najpierw zaloguj się do cTradera i wybierz konto (⌥⌘L).' };
    const st = trader.status().settings, on = st.enabled && st.exec === 'auto';
    const r = await setTrade(on ? { enabled: false } : { enabled: true, exec: 'auto' }) || {}; buildMenu();
    return r.error ? { error: r.error } : { ok: true, on: !on };
  }
  if (name === 'set-account') return switchAccount(args && args.id);
  if (name === 'backtest') return backtest(!!(args && args.real));
  // ręczny wybór (nie z harmonogramu) idzie też na serwer VPS, jeśli jest ustawiony
  if (name === 'strategy') { const id = args && args.id; if (STRAT.BY[id] && cfg.strategy !== id) { cfg.strategy = id; save(); buildMenuSoon(); if (args.by !== 'harmonogram') vps.strategy(id); } return; }
  if (name === 'schedule') { const on = !!(args && args.on); if (cfg.schedule !== on) { cfg.schedule = on; cfg.schedApplied = null; save(); buildMenuSoon(); schedTick(); vps.schedule(on); } return; }
  if (name === 'cancel-order') return cancelOrder(args && args.id);
  if (name === 'amend-position') return amendPosition(args && args.id, args && args.kind, args && args.price);
  if (name === 'close-position') return closePositionFromChart(args && args.id);
  if (name === 'manual-trade') { // kliknięcie KUP/SPRZEDAJ w Kwotowaniach albo panel Handel na belce (zawsze z okienkiem potwierdzenia w trader.onSignal)
    if (!trader || !args || typeof args.sym !== 'string') return { error: 'Handel niedostępny.' };
    const opp = await oppositeChoice(args); if (opp) return opp; // przeciwna pozycja na parze: nowa czy zamknąć część
    const r = await trader.onSignal({ ...args, src: 'manual' }).catch(e => ({ error: e.message }));
    return { ok: !!(r && r.ok), skip: r && r.skip || null, error: r && r.error || null, closed: null, pos: r && r.pos ? { price: r.pos.price, units: r.pos.units, sl: r.pos.sl, tp: r.pos.tp } : null };
  }
  if (name === 'set-extras') return setExtras(args && args.list);
  if (name === 'pa-manage') { if (trader) trader.paManage(args); return; }
  if (name === 'sx-manage') { if (trader) trader.sxManage(args).catch(() => {}); return; }
  if (name === 'dt-manage') { if (trader) trader.dtManage(args).catch(() => {}); return; }
  if (name === 'backtest-open') { const d = lastBacktest && lastBacktest.dir; if (d) shell.openPath(d); return; }
  return null;
});
// przełączenie konta z panelu Portfel: tylko konto z listy tokenu; handel wyłączany; LIVE wymaga potwierdzenia
async function switchAccount(id) {
  const a = broker.accounts.find(x => x.id === Number(id));
  if (!a) return { error: 'Nie ma takiego konta.' };
  if (broker.account && broker.account.id === a.id) return { ok: true };
  if (a.isLive) {
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Anuluj', 'Przełącz na LIVE'], defaultId: 0, cancelId: 0, message: `Przełączyć na konto LIVE ${a.login}?`, detail: 'To konto z prawdziwymi pieniędzmi. Handel aplikacji zostanie wyłączony; włączysz go ręcznie w oknie Konto i handel (⌥⌘T).' });
    if (r.response !== 1) return { error: 'Anulowano.' };
  }
  trader.setSettings({ enabled: false }); broker.setAccount(a.id); return { ok: true };
}
ipcMain.on('fx:signal', (e, sig) => {
  if (!fromMain(e) || !sig || typeof sig.sym !== 'string') return;
  notifySignal(sig);
  // wynik handlu dla sygnału (ślad decyzji na stronie): zlecenie, pominięcie z powodem albo błąd
  if (trader) trader.onSignal(sig).then(r => toPage({ type: 'sigres', id: sig.id, sym: sig.sym, t: Date.now(), ok: !!(r && r.ok), skip: r && r.skip || null, error: r && r.error || null,
    pos: r && r.pos ? { price: r.pos.price, units: r.pos.units, sl: r.pos.sl, tp: r.pos.tp } : null })).catch(err => log('trade', err.message));
});
ipcMain.handle('fx:history', async (e, sym, tf, from, to) => {
  if (!fromMain(e) || !broker.connected() || !['M1', 'M5', 'M15', 'H1', 'H4'].includes(tf)) return null;
  const bars = await broker.history(sym, tf, from, Math.min(to, Date.now()));
  return bars.filter(b => b.t + (tf === 'M1' ? 60e3 : 0) <= Date.now());
});

ipcMain.handle('fx:chart', async (e, sym, id, count) => {
  if (!fromMain(e) || !broker.connected()) return null;
  try { return await broker.chartBars(String(sym), String(id), Math.max(20, Math.min(3000, Number(count) || 200))); }
  catch (err) { log('chart', err.message); return null; }
});

function openTokenWindow() {
  if (tokenWin) return tokenWin.focus();
  tokenWin = new BrowserWindow({ width: 520, height: 330, resizable: false, minimizable: false, parent: win, title: 'Token GitHub', backgroundColor: '#0c1019',
    webPreferences: { preload: path.join(__dirname, 'preload-token.js'), contextIsolation: true, sandbox: true } });
  tokenWin.setMenu(null); tokenWin.loadFile(path.join(__dirname, 'token.html'));
  tokenWin.on('closed', () => { tokenWin = null; });
}
ipcMain.handle('sg:token:has', () => !!updater.getToken());
ipcMain.handle('sg:token:set', (e, t) => { const ok = updater.setToken(t); if (ok && t) setTimeout(() => updater.check({ manual: true }), 300); return ok; });
function showUpdate(U) {
  const v = app.getVersion();
  const m = { checking: ['busy', 'Sprawdzam aktualizacje…', 0], current: ['ok', `Masz najnowszą wersję (${v})`, 5000], available: ['info', `Dostępna wersja ${U.latest && U.latest.ver} — menu Aktualizacje`, 15000],
    downloading: ['busy', `Pobieram wersję ${U.latest && U.latest.ver}… ${U.pct ? U.pct + '%' : ''}`.trim(), 0], ready: ['ok', `Wersja ${U.staged && U.staged.ver} gotowa — zainstaluje się przy ponownym uruchomieniu`, 20000], error: ['err', 'Aktualizacje: ' + U.error, 12000] }[U.state];
  if (m) toPage({ type: 'update', k: m[0], text: m[1], ms: m[2] });
}
let updRetry = null;
updater.U.onchange = U => {
  buildMenu(); showUpdate(U);
  // po błędzie (np. zerwane pobieranie) kolejna próba za 15 min, a nie dopiero za 6 h
  if (U.state === 'error' && !updRetry) updRetry = setTimeout(() => { updRetry = null; updater.check({ auto: !!cfg.autoUpdate }); }, 15 * 60e3);
};

function create() {
  win = new BrowserWindow({ ...cfg.bounds, minWidth: 900, minHeight: 600, title: NAME, backgroundColor: '#07090f',
    webPreferences: { preload: path.join(__dirname, 'preload-main.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  win.on('page-title-updated', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https:/.test(url)) shell.openExternal(url); } });
  win.webContents.on('console-message', (...a) => {
    const msg = typeof a[0] === 'object' && a[0].message !== undefined ? a[0].message : a[2];
    if (typeof msg !== 'string') return;
    if (msg.startsWith('SG_FIT ')) { const v = msg.slice(7) === '1'; if (v !== fitPanels) { fitPanels = v; buildMenu(); } }
    else if (msg.startsWith('SG_LAYOUTS ')) { try { layouts = JSON.parse(msg.slice(11)); buildMenu(); } catch {} }
  });
  win.webContents.on('did-navigate-in-page', (e, url) => { const h = new URL(url).hash.slice(1); if ((h === 'ctrader' || h === 'symulacja') && h !== cfg.source) { cfg.source = h; save(); buildMenu(); } });
  win.on('close', () => { cfg.bounds = win.getBounds(); save(); });
  load();
  if (process.env.SG_SMOKE) smoke();
}
// test dymny: SG_SMOKE=plik.png → zrzut ekranu po kilkunastu sekundach, błędy na stdout, wyjście
function smoke() {
  setTimeout(async () => {
    if (process.env.SG_SMOKE_BT) { await backtest(false); console.log('BACKTEST', JSON.stringify({ state: lastBacktest.state, dir: lastBacktest.dir, rows: (lastBacktest.rows || []).length })); }
    if (process.env.SG_SMOKE_LAYOUT) { await page("Layout.close('sessions')"); await page('Layout.tidy()'); console.log('LAYOUT', await page('JSON.stringify(Layout.state.hidden)')); }
    if (process.env.SG_SMOKE_TRADEWIN) { openTradeWindow(); await new Promise(r => setTimeout(r, 2000)); fs.writeFileSync(process.env.SG_SMOKE_TRADEWIN, (await tradeWin.webContents.capturePage()).toPNG()); }
    const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.SG_SMOKE, img.toPNG());
    const r = await page('JSON.stringify({errs:window.__errs||[],mode:SIM.mode,sig:SIM.stats.signals,hash:location.hash,fx:!!window.fx,bt:document.querySelector(".bt")&&document.querySelector(".bt").innerText.slice(0,120)})');
    console.log('SMOKE', r, 'broker:', broker.state, broker.text, 'menu:', Menu.getApplicationMenu().items.map(i => i.label).join('|'));
    app.quit();
  }, Number(process.env.SG_SMOKE_MS || 15000));
}

// ===== harmonogram strategii w procesie głównym =====
// Strona też ma harmonogram (dla symulacji w przeglądarce), ale w aplikacji pilnuje go proces główny: działa niezależnie od
// zminimalizowanego/zasłoniętego okna i wymusza zmianę na stronie. Ręczny wybór obowiązuje do najbliższego przełączenia.
function schedTick() {
  if (cfg.schedule === false) return;
  const sl = SCHED.slotAt(Date.now()); if (cfg.schedApplied === sl.from) return;
  cfg.schedApplied = sl.from; const prev = cfg.strategy || STRAT.DEFAULT; cfg.strategy = sl.id; save(); buildMenuSoon();
  page(`window.SG_STRATEGY && SG_STRATEGY(${JSON.stringify(sl.id)}, 'harmonogram')`);
  log(`harmonogram: ${sl.step.label} → ${STRAT.get(sl.id).short}${prev === sl.id ? ' (bez zmiany)' : ''}`);
  if (prev !== sl.id && Notification.isSupported()) new Notification({ title: `Strategia: ${STRAT.get(sl.id).short}`, body: `Harmonogram (${sl.step.label}). Sieć decyzyjna przełączona. Otwarte pozycje zostają z własnym SL/TP.` }).show();
}

app.setAboutPanelOptions({ applicationName: NAME, applicationVersion: app.getVersion() });
app.whenReady().then(() => {
  initServices(); buildMenu(); create();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) create(); });
  const tick = () => updater.check({ auto: !!cfg.autoUpdate });
  // poprzednia aktualizacja się nie zainstalowała (np. brak uprawnień do folderu) — powiedz o tym zamiast próbować w kółko po cichu
  const fail = updater.failedInstall();
  if (fail) setTimeout(() => dialog.showMessageBox({ type: 'warning', message: `Nie udało się zainstalować wersji ${fail.to}`,
    detail: `Nadal działa wersja ${app.getVersion()}. Spróbuję jeszcze raz. Jeśli to się powtarza: pobierz paczkę ręcznie z GitHub Releases (K0V4L/SignalGridFX) i przeciągnij do folderu Aplikacje.` + (fail.log ? '\n\nDziennik:\n' + fail.log : '') }), 2500);
  if (win) win.webContents.once('did-finish-load', () => setTimeout(tick, 800)); else setTimeout(tick, 1500);
  setInterval(tick, 6 * 3600 * 1000);
  // harmonogram: sprawdzany co 10 s; macOS nie usypia aplikacji (App Nap), żeby przełączenie i handel działały przy schowanym oknie
  try { powerSaveBlocker.start('prevent-app-suspension'); } catch {}
  if (win) win.webContents.on('did-finish-load', () => { cfg.schedApplied = null; setTimeout(schedTick, 1500); });
  setInterval(schedTick, 10e3);
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { if (updater.U.state === 'ready') updater.install(false); });
