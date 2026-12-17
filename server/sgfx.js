#!/usr/bin/env node
// Signal Grid FX na serwerze. Uruchomienie usługi: node server/sgfx.js serwer (robi to systemd, plik server/sgfx.service).
// Sterowanie działającą usługą przez gniazdo w katalogu danych: node server/sgfx.js <polecenie> (skrót: sgfx <polecenie>).
'use strict';
const net = require('net'), fs = require('fs'), path = require('path'), os = require('os');

const DIR = process.env.SGFX_DIR || path.join(os.homedir(), '.signal-grid-fx');
// gniazdo sterowania: w usłudze /run/sgfx/sterowanie.sock (grupa sgfx może sterować bez sudo — też przez ssh z aplikacji na Macu)
const SOCK = process.env.SGFX_SOCK || path.join(DIR, 'sterowanie.sock');

const HELP = `Signal Grid FX — serwer (handel tylko na koncie demo)

  sgfx status                 stan połączenia, strategii, handlu i pozycji
  sgfx klucze                 zapisz Client ID i Client Secret z openapi.ctrader.com
  sgfx zaloguj                logowanie do cTradera (przez tunel SSH, opis w server/README.md)
  sgfx konta                  lista kont z tokenu
  sgfx konto <id> [auto]      wybór konta (tylko demo); auto = automat zostaje (z aplikacji)
  sgfx automat on|off         handel automatyczny na demo: włącz / wyłącz
  sgfx stop [zamknij]         wyłącznik awaryjny; z "zamknij" zamyka też pozycje aplikacji
  sgfx strategie              lista strategii
  sgfx strategia <id>         ręczny wybór strategii
  sgfx harmonogram on|off     harmonogram strategii
  sgfx ustaw <klucz> <wart.>  np. riskPct 0.5, dailyLossPct 2, maxOpen 3, trailOn on
  sgfx instrumenty [lista]    instrumenty dodatkowe, np. US500,XTI/USD (po zmianie restart usługi)
  sgfx historia [n]           dziennik zdarzeń handlu
  sgfx sygnaly [n]            ostatnie sygnały i co z nimi zrobił handel
  sgfx wyloguj                usuń token cTradera z serwera

To nie jest porada inwestycyjna. Reguły nie mają potwierdzonej przewagi.`;

const ts = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const log = (...a) => console.log(ts(), ...a);

// ===== usługa =====
function serve() {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(DIR, 0o700); } catch {}
  process.umask(0o077);
  if (typeof globalThis.WebSocket !== 'function') { console.error('Potrzebny Node.js 22 lub nowszy (wbudowany WebSocket).'); process.exit(1); }
  const { createCrypt } = require('./crypt'), { createServer } = require('./core');
  const S = createServer({ dir: DIR, crypt: createCrypt(DIR), log });
  try { fs.rmSync(SOCK, { force: true }); } catch {}
  const srv = net.createServer(c => {
    let buf = '';
    c.on('data', d => { buf += d; const i = buf.indexOf('\n'); if (i < 0) return;
      let m; try { m = JSON.parse(buf.slice(0, i)); } catch { return c.end(JSON.stringify({ error: 'zły format' }) + '\n'); }
      S.control(m.cmd, m.args || {}).then(r => c.end(JSON.stringify(r == null ? { ok: true } : r) + '\n'), e => c.end(JSON.stringify({ error: e.message }) + '\n')); });
    c.on('error', () => {});
  });
  srv.listen(SOCK, () => { try { fs.chmodSync(SOCK, process.env.SGFX_SOCK ? 0o660 : 0o600); } catch {} });
  log(`Signal Grid FX (serwer) start · dane: ${DIR}`);
  S.start();
  const bye = sig => { log(`Zatrzymanie (${sig}). Pozycje zostają u brokera z SL/TP.`); S.stop(); srv.close(); try { fs.rmSync(SOCK, { force: true }); } catch {} setTimeout(() => process.exit(0), 300); };
  process.on('SIGTERM', () => bye('SIGTERM')); process.on('SIGINT', () => bye('SIGINT'));
  process.on('unhandledRejection', e => log('błąd (promise):', e && e.message || e));
}

// ===== klient =====
function call(cmd, args) {
  return new Promise((res, rej) => {
    const c = net.connect(SOCK); let buf = '';
    c.on('connect', () => c.write(JSON.stringify({ cmd, args }) + '\n'));
    c.on('data', d => { buf += d; });
    c.on('end', () => { try { res(JSON.parse(buf)); } catch { rej(new Error('Brak odpowiedzi usługi.')); } });
    c.on('error', e => rej(new Error(e.code === 'ENOENT' || e.code === 'ECONNREFUSED' ? `Usługa nie działa (brak ${SOCK}). Uruchom: sudo systemctl start sgfx` : e.code === 'EACCES' ? 'Brak dostępu do usługi. Twój użytkownik musi być w grupie sgfx (sudo bash /opt/sgfx/server/install.sh, potem wyloguj się i zaloguj ponownie).' : e.message)));
  });
}
const ask = (q, hidden) => new Promise(res => {
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) { rl._writeToOutput = s => { if (s.includes(q)) process.stdout.write(s); }; }
  rl.question(q, v => { rl.close(); if (hidden) process.stdout.write('\n'); res(v.trim()); });
});
const money = (x, c) => x == null ? '–' : `${Number(x).toFixed(2)} ${c || ''}`.trim();
const time = t => new Date(t).toLocaleString('pl-PL', { timeZone: process.env.TZ || 'Europe/Warsaw' });
const on = v => /^(on|wl|wł|tak|1|true)$/i.test(String(v || ''));

function printStatus(r) {
  const c = r.ct || {}, a = c.account, t = r.trade || {}, p = r.page || {};
  console.log(`cTrader:     ${c.state}${c.text ? ' — ' + c.text : ''}`);
  console.log(`Konto:       ${a ? `${a.isLive ? 'LIVE' : 'demo'} ${a.login} (${a.broker || ''})` : 'brak'}${r.wallet ? ` · saldo ${money(r.wallet.balance, r.wallet.ccy)} · kapitał ${money(r.wallet.equity, r.wallet.ccy)}` : ''}`);
  console.log(`Dane:        ${r.live ? 'na żywo (prawdziwe ceny z cTradera)' : 'czekam na historię świec'} · działa od ${Math.round(r.uptime / 60000)} min`);
  console.log(`Strategia:   ${p.strategy || '–'} · harmonogram ${p.schedule ? 'włączony' : 'wyłączony'}${p.next ? ` (dalej ${p.next.id} o ${time(p.next.t)})` : ''}`);
  console.log(`Handel:      ${t.enabled ? (t.exec === 'auto' ? 'AUTOMAT włączony' : 'włączony z potwierdzeniem (na serwerze nic nie złoży — użyj: sgfx automat on)') : 'wyłączony'}${t.halted ? ' · BLOKADA dziennej straty' : ''}`);
  console.log(`Limity:      ryzyko ${t.riskPct}% · dzienna strata ${t.dailyLossPct}% · maks. ${t.maxOpen} pozycji · trailing ${t.trailOn ? 'tak' : 'nie'} · źródło ${t.source === 'net' ? 'sieć decyzyjna' : 'sygnały strategii'}`);
  console.log(`Dziś:        wynik ${money(t.pnl, r.wallet && r.wallet.ccy)} · sygnałów ${p.stats ? p.stats.signals : 0} · wpisów w dzienniku ${p.journal ? p.journal.n : 0}`);
  console.log(`Pozycje aplikacji (${(r.positions || []).length})${r.others ? `, inne na koncie: ${r.others}` : ''}:`);
  for (const x of r.positions || []) console.log(`  ${x.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${x.sym} ${x.units} jedn. @ ${x.price} · SL ${x.sl} · TP ${x.tp} · wynik ${money(x.upnl)}`);
  if (p.assets) { console.log('Werdykty sieci:'); console.log('  ' + p.assets.map(x => `${x.sym} ${x.verdict == null ? '–' : x.verdict}${x.dir > 0 ? '▲' : x.dir < 0 ? '▼' : ''}${x.muted ? ' (wycisz.)' : ''}`).join(' · ')); }
  console.log('Wyniki to dane z konta demo, nie gwarancja na przyszłość.');
}

async function client(argv) {
  const [cmd, ...rest] = argv;
  const out = r => { if (r && r.error) { console.error('Błąd: ' + r.error); process.exitCode = 1; return false; } return true; };
  switch ((cmd || '').toLowerCase()) {
    case 'status': { const r = await call('status'); if (out(r)) printStatus(r); return; }
    case 'klucze': {
      console.log('Client ID i Client Secret znajdziesz na openapi.ctrader.com → Applications. Sekret nie jest wyświetlany.');
      const id = await ask('Client ID: '), secret = await ask('Client Secret: ', true);
      const r = await call('keys', { id, secret }); if (out(r)) console.log('Zapisano (zaszyfrowane na serwerze). Dalej: sgfx zaloguj'); return;
    }
    case 'zaloguj': {
      const r = await call('login'); if (!out(r)) return;
      console.log('\n1. Na swoim komputerze musi być otwarty tunel SSH (osobne okno terminala):');
      console.log(`     ssh -N -L 5718:127.0.0.1:5718 ${os.userInfo().username === 'sgfx' ? '<twój-użytkownik>' : os.userInfo().username}@<adres-VPS>`);
      console.log('2. Otwórz w przeglądarce na komputerze ten adres i zgódź się (zakres "trading"):\n');
      console.log('   ' + r.url + '\n');
      console.log('Czekam na zgodę (do 5 minut)…');
      for (let i = 0; i < 160; i++) {
        await new Promise(r => setTimeout(r, 2000)); const s = await call('login-state');
        if (s.error) { console.error('Błąd: ' + s.error); process.exitCode = 1; return; }
        if (s.state === 'live') { console.log(`Zalogowano. Konto: ${s.account ? `${s.account.isLive ? 'LIVE' : 'demo'} ${s.account.login}` : '–'}. Dalej: sgfx status, potem sgfx automat on`); return; }
      }
      console.error('Nie doczekałem się logowania.'); process.exitCode = 1; return;
    }
    case 'konta': { const r = await call('accounts'); if (out(r)) for (const a of r.accounts) console.log(`${a.id === r.current ? '*' : ' '} ${a.id}  ${a.isLive ? 'LIVE' : 'demo'}  ${a.login}  ${a.broker || ''}`); return; }
    case 'konto': {
      const keep = /^auto$/i.test(rest[1] || ''); // „auto” = z aplikacji na Macu: automat zostaje, jeśli był włączony
      const r = await call('account', { id: rest[0], keep });
      if (out(r)) console.log(r.same ? `Konto bez zmian: demo ${r.login}.` : `Przełączono na demo ${r.login}. ` + (r.auto ? 'Automat wróci po połączeniu.' : 'Handel wyłączony — włącz ponownie: sgfx automat on'));
      return;
    }
    case 'automat': {
      if (!rest[0]) return console.log('Użycie: sgfx automat on|off');
      const r = await call('auto', { on: on(rest[0]) }); if (out(r)) console.log(on(rest[0]) ? 'Automat włączony na koncie demo.' : 'Handel wyłączony.'); return;
    }
    case 'stop': { const r = await call('kill', { close: /^zamknij$/i.test(rest[0] || '') }); if (out(r)) console.log('Handel wyłączony.' + (/^zamknij$/i.test(rest[0] || '') ? ' Pozycje aplikacji zamknięte.' : ' Pozycje zostają z SL/TP.')); return; }
    case 'strategie': { const r = await call('strategies'); if (out(r)) for (const s of r.list) console.log(`${s.id === r.current ? '*' : ' '} ${s.id.padEnd(8)} ${s.short}`); return; }
    case 'strategia': { const r = await call('strategy', { id: rest[0] }); if (out(r)) console.log(`Strategia: ${r.strategy}. ${r.note}`); return; }
    case 'harmonogram': { const r = await call('schedule', { on: on(rest[0]) }); if (out(r)) console.log('Harmonogram ' + (r.on ? 'włączony.' : 'wyłączony.')); return; }
    case 'ustaw': { const r = await call('set', { key: rest[0], value: rest[1] }); if (out(r)) console.log(`${rest[0]} = ${r.value}`); return; }
    case 'instrumenty': { const r = await call('extras', { list: (rest.join(',') || '').split(',').map(s => s.trim()).filter(Boolean) }); if (out(r)) console.log(`Instrumenty dodatkowe: ${r.list.join(', ') || 'brak'}. ${r.note}`); return; }
    case 'historia': { const r = await call('history', { n: rest[0] }); if (out(r)) for (const h of r.history) console.log(`${time(h.t)}  [${h.kind || h.k || ''}] ${h.text || h.msg || JSON.stringify(h)}`); return; }
    case 'sygnaly': case 'sygnały': { const r = await call('signals', { n: rest[0] }); if (out(r)) for (const s of r.signals) console.log(`${time(s.t)}  ${s.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${s.sym} @ ${s.price} · ${s.strat}${s.verdict != null ? ' · werdykt ' + s.verdict : ''} → ${s.ok ? 'zlecenie' : s.error ? 'błąd: ' + s.error : 'pominięty: ' + s.skip}`); return; }
    case 'wyloguj': { const r = await call('logout'); if (out(r)) console.log('Token usunięty, handel wyłączony.'); return; }
    default: console.log(HELP);
  }
}

if (require.main === module) {
  const a = process.argv.slice(2);
  if (a[0] === 'serwer') serve();
  else client(a).catch(e => { console.error('Błąd: ' + e.message); process.exitCode = 1; });
}
module.exports = { DIR, SOCK };
