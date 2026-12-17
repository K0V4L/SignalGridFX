// Signal Grid FX bez okna (serwer, np. VPS z Linuxem): to samo połączenie z cTraderem, ta sama strategia i ten sam handel co w aplikacji,
// tylko bez interfejsu. Odpowiednik macos/main.js: broker (macos/broker.js), kalendarz, handel (macos/trader.js) i logika strony (server/page.js).
// Różnice wobec aplikacji:
//   - nie ma okienek potwierdzenia, więc zlecenia idą tylko w trybie „automat”; tryb z potwierdzeniem niczego nie składa,
//   - handel tylko na koncie demo (konto live na serwerze jest zablokowane do osobnej decyzji),
//   - tokeny i Client Secret szyfrowane kluczem z pliku (server/crypt.js) zamiast pęku kluczy macOS,
//   - powiadomienia i dziennik zdarzeń trafiają do logu usługi (journalctl).
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');

// kod w macos/ wczytuje ./shared/*.js (w aplikacji kopiuje je npm run prepare-shared) — tu kopiujemy przy starcie
function syncShared() {
  const dst = path.join(ROOT, 'macos', 'shared');
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'shared'), dst, { recursive: true });
}

function createServer({ dir, crypt, WebSocketImpl = globalThis.WebSocket, fetchImpl, log = console.log, sync = true }) {
  if (sync) syncShared();
  const { createBroker } = require('../macos/broker');
  const { createTrader } = require('../macos/trader');
  const { createCalendar } = require('../macos/calendar');
  const FX = require('../shared/fx.js'), STRAT = require('../shared/strategies.js');
  const { loadPage } = require('./page');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const cfgFile = path.join(dir, 'serwer.json');
  let cfg = { extras: [] }; try { Object.assign(cfg, JSON.parse(fs.readFileSync(cfgFile, 'utf8'))); } catch {}
  const save = () => { try { fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2)); } catch {} };
  const extras = () => FX.extrasFrom(cfg.extras || []);

  const R = { loginUrl: null, loginErr: null, signals: [], events: [], live: false, strategy: null, started: Date.now() };
  const note = (title, body) => { log(`● ${title}${body ? ': ' + body : ''}`); R.events.unshift({ t: Date.now(), title, body: body || '' }); if (R.events.length > 100) R.events.pop(); };

  const brokerOpts = { dir, crypt, WebSocketImpl, log: (...a) => log('[cTrader]', ...a), extras,
    openExternal: url => { R.loginUrl = url; log('Logowanie: otwórz ten adres w przeglądarce (z tunelem SSH na port 5718):\n' + url); } };
  if (fetchImpl) brokerOpts.fetchImpl = fetchImpl;
  const broker = createBroker(brokerOpts);
  const calendar = createCalendar({ dir, log: (...a) => log('[kalendarz]', ...a), ...(fetchImpl ? { fetchImpl } : {}), onChange: c => page && page.emit({ type: 'calendar', ...c }) });
  const trader = createTrader({ dir, broker, origin: 'VPS', log: (...a) => log('[handel]', ...a), calendar: () => calendar.get().events, notify: note,
    confirm: async sig => { note('Pominięto', `${sig.sym}: tryb z potwierdzeniem nie działa na serwerze — włącz automat (sgfx automat on)`); return false; },
    onChange: () => { clearTimeout(pushT); pushT = setTimeout(pushTrade, 150); } });
  let pushT = null, page = null;

  function pushTrade() {
    if (!page) return;
    page.emit({ type: 'wallet', data: trader.wallet() });
    page.emit({ type: 'trail', data: trader.trailCfg() });
  }
  // zabezpieczenie: na serwerze handel tylko na demo
  function liveGuard() {
    const a = broker.account, s = trader.status().settings;
    if (a && a.isLive && s.enabled) { trader.setSettings({ enabled: false }); note('Handel wyłączony', `Konto ${a.login} jest LIVE. Na serwerze handel działa tylko na demo.`); }
  }
  // włączony automat serwer pamięta w serwer.json (cfg.auto = id konta demo): wraca po restarcie usługi, aktualizacji i ponownym logowaniu.
  // Czyszczą go: sgfx automat off, STOP, wylogowanie i ręczna zmiana konta. Konto live nigdy (liveGuard + warunek niżej).
  const remember = id => { if ((cfg.auto || null) !== (id || null)) { cfg.auto = id || null; save(); } };
  R.reAuto = cfg.auto || null; R.reWhy = 'Po restarcie usługi';
  // po przełączeniu konta z aplikacji (albo po restarcie / logowaniu) automat wraca, gdy serwer połączy się z tym kontem demo
  function reAuto() {
    const a = broker.account; if (!R.reAuto || !a || a.id !== R.reAuto || !broker.connected()) return;
    R.reAuto = null; if (a.isLive) return;
    const s = trader.status().settings; if (s.enabled && s.exec === 'auto') return;
    const r = trader.setSettings({ enabled: true, exec: 'auto' });
    if (r && r.ok) note('Automat włączony', `${R.reWhy || 'Po zmianie konta'}: demo ${a.login}.`);
  }

  broker.on('status', s => { page && page.emit({ type: 'status', ...s }); liveGuard(); reAuto(); pushTrade(); if (s.state !== R.lastState) { R.lastState = s.state; log(`cTrader: ${s.state}${s.text ? ' — ' + s.text : ''}`); } });
  broker.on('tick', t => page && page.emit({ type: 'tick', ...t }));
  broker.on('bars', b => page && page.emit({ type: 'bars', ...b }));
  broker.on('symbols', list => page && page.emit({ type: 'symbols', list }));
  broker.on('orders', list => page && page.emit({ type: 'orders', list }));
  broker.on('account', () => { page && page.emit({ type: 'status', ...broker.status() }); liveGuard(); reAuto(); pushTrade(); });

  const keepSig = (sig, r) => {
    const x = { t: Date.now(), sym: sig.sym, side: sig.side, strat: sig.stratName || sig.strat || (sig.net ? 'sieć' : ''), price: sig.price, verdict: sig.verdict, muted: sig.muted || null, ok: !!(r && r.ok), skip: r && r.skip || null, error: r && r.error || null };
    R.signals.unshift(x); if (R.signals.length > 100) R.signals.pop();
    log(`Sygnał ${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym} @ ${sig.price}${x.strat ? ' · ' + x.strat : ''}${sig.verdict != null ? ' · werdykt ' + sig.verdict : ''} → ${x.ok ? 'ZLECENIE' : x.error ? 'błąd: ' + x.error : 'pominięty: ' + (x.skip || '—')}`);
  };

  const bridge = {
    async cmd(name, args) {
      if (name === 'hello') { setTimeout(() => { broker.replay(); page.emit({ type: 'calendar', ...calendar.get() }); pushTrade(); }, 50); return broker.status(); }
      if (name === 'strategy') { if (args && STRAT.BY[args.id] && R.strategy !== args.id) { R.strategy = args.id; log(`Strategia: ${STRAT.get(args.id).short}${args.by ? ' (' + args.by + ')' : ''}`); } return; }
      if (name === 'schedule') return;
      if (name === 'live') { R.live = true; log(`Strona na żywo: sygnały liczone na prawdziwych świecach (strategia ${STRAT.get(args && args.strategy).short}).`); return; }
      if (name === 'pa-manage') { trader.paManage(args); return; }
      if (name === 'sx-manage') { trader.sxManage(args).catch(() => {}); return; }
      if (name === 'dt-manage') { trader.dtManage(args).catch(() => {}); return; }
      return null;
    },
    async signal(sig) {
      if (!sig || typeof sig.sym !== 'string') return;
      const r = await trader.onSignal(sig).catch(e => ({ error: e.message }));
      if (r && (r.ok || r.error || (r.skip && trader.status().settings.enabled))) keepSig(sig, r);
      page.emit({ type: 'sigres', id: sig.id, sym: sig.sym, t: Date.now(), ok: !!(r && r.ok), skip: r && r.skip || null, error: r && r.error || null,
        pos: r && r.pos ? { price: r.pos.price, units: r.pos.units, sl: r.pos.sl, tp: r.pos.tp } : null });
    },
    async history(sym, tf, from, to) {
      if (!broker.connected() || !['M1', 'M5', 'M15', 'H1', 'H4'].includes(tf)) return null;
      const bars = await broker.history(sym, tf, from, Math.min(to, Date.now()));
      return bars.filter(b => b.t + (tf === 'M1' ? 60e3 : 0) <= Date.now());
    }
  };

  const timers = [];
  function start() {
    page = loadPage({ dir, extras: extras(), bridge, log });
    calendar.start();
    timers.push(setInterval(() => trader.poll().catch(() => {}), 10000));
    timers.push(setInterval(() => { if (broker.connected() && broker.positions.length) page.emit({ type: 'wallet', data: trader.wallet() }); }, 2000));
    broker.start();
  }
  function stop() { timers.forEach(clearInterval); try { broker.stop(); } catch {} try { calendar.stop && calendar.stop(); } catch {} if (page) page.storage.flush(); }

  // ===== sterowanie (sgfx …) =====
  const ERR = e => ({ error: e });
  async function control(cmd, a = {}) {
    const st = () => trader.status();
    switch (cmd) {
      case 'status': {
        const s = st(), w = trader.wallet(), P = page ? page.call('SG_STATE') : null;
        return { ok: true, uptime: Date.now() - R.started, ct: broker.status(), live: R.live, page: P,
          trade: { enabled: s.settings.enabled, exec: s.settings.exec, source: s.settings.source, riskPct: s.settings.riskPct, dailyLossPct: s.settings.dailyLossPct, maxOpen: s.settings.maxOpen, trailOn: s.settings.trailOn, halted: s.day.halted, pnl: s.day.pnl },
          wallet: w.connected ? { ccy: w.ccy, balance: w.balance, equity: w.equity, open: w.open } : null,
          positions: s.positions.map(p => ({ id: p.id, sym: p.sym, side: p.side, units: p.units, price: p.price, sl: p.sl, tp: p.tp, upnl: p.upnl })), others: s.others };
      }
      case 'keys': { const r = broker.setApp(a.id, a.secret); if (r.ok) log('Zapisano Client ID i Client Secret.'); return r; }
      case 'login': {
        if (!broker.app()) return ERR('Najpierw zapisz Client ID i Client Secret: sgfx klucze');
        R.loginUrl = null; R.loginErr = null; if (cfg.auto) { R.reAuto = cfg.auto; R.reWhy = 'Po ponownym logowaniu'; }
        broker.login().then(r => { if (r && r.error) R.loginErr = r.error; }).catch(e => { R.loginErr = e.message; });
        for (let i = 0; i < 50 && !R.loginUrl && !R.loginErr; i++) await new Promise(r => setTimeout(r, 100));
        return R.loginErr ? ERR(R.loginErr) : { ok: true, url: R.loginUrl };
      }
      case 'login-state': return { ok: true, state: broker.state, text: broker.text, error: R.loginErr, account: broker.status().account };
      case 'logout': remember(null); await trader.kill({ close: false }); broker.logout(); return { ok: true };
      case 'accounts': return { ok: true, accounts: broker.status().accounts, current: broker.account ? broker.account.id : null };
      case 'account': {
        // a.keep = wywołanie z aplikacji na Macu (synchronizacja konta): automat, jeśli był włączony, wraca po połączeniu z nowym kontem
        const x = broker.accounts.find(q => q.id === Number(a.id));
        if (!x) return ERR(a.keep ? `Serwer nie ma dostępu do konta aplikacji (${a.id}). Zaloguj serwer ponownie (sgfx zaloguj) i przy zgodzie zaznacz też to konto.` : 'Nie ma takiego konta. Lista: sgfx konta');
        if (x.isLive) return ERR('Na serwerze handel działa tylko na koncie demo. Konto live wymaga osobnej decyzji.');
        if (broker.account && broker.account.id === x.id) return { ok: true, same: true, login: x.login };
        const wasOn = !!trader.status().settings.enabled;
        trader.setSettings({ enabled: false }); R.reAuto = a.keep && wasOn ? x.id : null; R.reWhy = 'Po zmianie konta'; remember(R.reAuto);
        note('Zmiana konta', `Demo ${x.login}${a.keep ? ' (z aplikacji)' : ''}.${R.reAuto ? ' Automat wróci po połączeniu.' : ''}`);
        broker.setAccount(x.id); return { ok: true, login: x.login, auto: !!R.reAuto };
      }
      case 'auto': {
        if (a.on === false) { remember(null); R.reAuto = null; const r = trader.setSettings({ enabled: false }); pushTrade(); return r; }
        const acc = broker.account;
        if (!broker.connected() || !acc) return ERR('Brak połączenia z kontem cTrader. Sprawdź: sgfx status');
        if (acc.isLive) return ERR('Na serwerze automat działa tylko na koncie demo.');
        const r = trader.setSettings({ enabled: true, exec: 'auto' });
        if (r && r.ok) { remember(acc.id); note('Automat włączony', `Konto demo ${acc.login}. Ryzyko ${r.settings.riskPct}% na transakcję, dzienna strata ${r.settings.dailyLossPct}%, maks. ${r.settings.maxOpen} pozycji. Wróci sam po restarcie usługi.`); }
        pushTrade(); return r;
      }
      case 'kill': remember(null); R.reAuto = null; await trader.kill({ close: !!a.close }); pushTrade(); note('STOP', a.close ? 'Handel wyłączony, pozycje aplikacji zamknięte.' : 'Handel wyłączony. Pozycje zostają z SL/TP u brokera.'); return { ok: true };
      case 'set': {
        const allowed = ['riskPct', 'dailyLossPct', 'maxOpen', 'maxLeverage', 'minConf', 'maxSlipPips', 'trailOn', 'trailBeR', 'trailAtr', 'useH4', 'source'];
        if (!allowed.includes(a.key)) return ERR('Dozwolone: ' + allowed.join(', '));
        let v = a.value; if (['trailOn', 'useH4'].includes(a.key)) v = /^(1|on|tak|true|wl)$/i.test(String(v)); else if (a.key !== 'source') v = Number(String(v).replace(',', '.'));
        const r = trader.setSettings({ [a.key]: v }); pushTrade(); return r && r.ok ? { ok: true, value: r.settings[a.key] } : r;
      }
      case 'strategy': {
        if (!STRAT.BY[a.id]) return ERR('Nieznana strategia. Dostępne: ' + STRAT.LIST.map(s => `${s.id} (${s.short})`).join(', '));
        page.call('SG_STRATEGY', a.id, 'ręcznie (sgfx)'); return { ok: true, strategy: a.id, note: 'Harmonogram (jeśli włączony) przełączy strategię w następnym oknie czasowym.' };
      }
      case 'strategies': return { ok: true, list: STRAT.LIST.map(s => ({ id: s.id, short: s.short, name: s.name })), current: R.strategy };
      case 'schedule': page.call('SG_SCHEDULE', !!a.on); return { ok: true, on: !!a.on };
      case 'extras': {
        const next = FX.extrasFrom(Array.isArray(a.list) ? a.list : []); cfg.extras = next; save();
        return { ok: true, list: next, note: 'Zmiana zadziała po restarcie usługi: sudo systemctl restart sgfx' };
      }
      case 'history': return { ok: true, history: st().history.slice(0, Number(a.n) || 30), events: R.events.slice(0, 30) };
      case 'signals': return { ok: true, signals: R.signals.slice(0, Number(a.n) || 30) };
      default: return ERR('Nieznane polecenie: ' + cmd);
    }
  }

  return { start, stop, control, broker, trader, calendar, page: () => page, R };
}

module.exports = { createServer, syncShared };
