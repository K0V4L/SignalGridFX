// Synchronizacja z serwerem VPS (server/, prośba użytkownika 17.12.2026): ręczna zmiana strategii i włączenie/wyłączenie harmonogramu
// w aplikacji wysyła to samo polecenie do usługi na serwerze przez SSH (`ssh login@host sgfx strategia <id>`).
// Serwer nie otwiera żadnego portu; potrzebne jest tylko logowanie SSH kluczem (bez hasła), jak przy zwykłym `ssh` z Terminala.
// Konto: aplikacja wysyła `sgfx konto <id> auto` przy każdej zmianie konta, serwer musi mieć zgodę OAuth także na to konto.
// Limity handlu (ryzyko, dzienna strata, maks. pozycji, dźwignia, trailing…, prośba użytkownika 17.12.2026): każda zmiana w aplikacji
// idzie jako `sgfx ustaw <klucz> <wartość>` (po chwili, żeby suwak nie wysyłał każdego kroku). Serwer przycina wartości tak samo jak aplikacja.
// Przełączenia z harmonogramu nie są wysyłane — serwer ma ten sam harmonogram i przełącza się sam.
'use strict';
const { execFile } = require('child_process');

const TARGET = /^[A-Za-z0-9._][A-Za-z0-9._-]*@[A-Za-z0-9.-]+$/; // login@host — bez spacji i bez znaku „-” na początku (żadnych opcji ssh)
const ID = /^[a-z0-9]{1,16}$/, ACC = /^\d{1,15}$/;

function normCfg(c) {
  const target = String((c && c.target) || '').trim(), port = Math.round(Number((c && c.port) || 22));
  if (!target) return { target: '', port: 22 };
  if (!TARGET.test(target)) throw new Error('Adres w formie login@adres-serwera, np. ubuntu@57.129.200.236');
  if (!(port >= 1 && port <= 65535)) throw new Error('Port SSH 1–65535');
  return { target, port };
}

// ustawienia handlu wysyłane na serwer (wszystkie są na liście dozwolonych `sgfx ustaw` w server/core.js)
const LIMIT_KEYS = ['riskPct', 'dailyLossPct', 'maxOpen', 'maxLeverage', 'minConf', 'maxSlipPips', 'trailOn', 'trailBeR', 'trailAtr', 'useH4', 'source'];
const BOOL_KEYS = new Set(['trailOn', 'useH4']), SOURCES = new Set(['net', 'strat']);
function limitArg(k, v) { // wartość jako bezpieczny tekst (bez spacji i znaków powłoki) albo null
  if (!LIMIT_KEYS.includes(k) || v == null) return null;
  if (BOOL_KEYS.has(k)) return v ? 'on' : 'off';
  if (k === 'source') return SOURCES.has(v) ? v : null;
  const n = Number(v); return isFinite(n) ? String(Math.round(n * 1e6) / 1e6) : null;
}
// które limity różnią się między dwoma stanami ustawień
function limitDiff(before = {}, after = {}) { const d = {}; for (const k of LIMIT_KEYS) if (after[k] != null && after[k] !== before[k]) d[k] = after[k]; return d; }

function createVpsSync({ getCfg, execFileImpl = execFile, log = () => {}, onResult = () => {}, ssh = '/usr/bin/ssh', limitDelayMs = 1500 }) {
  const V = { last: null, busy: false };
  const queue = new Map(); // ostatnie polecenie każdego rodzaju (strategia, harmonogram)
  function run(args, timeoutMs = 20000) {
    const c = getCfg();
    return new Promise(resolve => {
      if (!c || !c.target) return resolve({ error: 'Nie podano serwera.' });
      const a = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=accept-new', '-p', String(c.port || 22), c.target, 'sgfx', ...args];
      execFileImpl(ssh, a, { timeout: timeoutMs }, (err, out, errOut) => {
        const text = String(out || '').trim(), etext = String(errOut || '').trim();
        if (err) {
          const why = /Permission denied/i.test(etext) ? 'SSH nie wpuścił bez hasła — dodaj klucz z Maca na serwer (ssh-copy-id)'
            : /command not found|sgfx: not found/i.test(etext) ? 'na serwerze nie ma polecenia sgfx'
            : /Could not resolve|timed out|Connection refused|No route/i.test(etext) ? 'brak połączenia z serwerem'
            : (etext || text || err.message).split('\n').pop();
          return resolve({ error: why, out: text });
        }
        resolve({ ok: true, out: text });
      });
    });
  }
  async function pump() {
    if (V.busy) return; V.busy = true;
    try {
      while (queue.size) {
        const [kind, args] = queue.entries().next().value; queue.delete(kind);
        const r = await run(args);
        V.last = { t: Date.now(), cmd: args.join(' '), ok: !!r.ok, text: r.ok ? (r.out.split('\n')[0] || 'OK') : r.error };
        log(`VPS: sgfx ${args.join(' ')} → ${V.last.ok ? 'OK' : 'błąd: ' + V.last.text}`);
        onResult(V.last);
      }
    } finally { V.busy = false; }
  }
  V.enabled = () => { const c = getCfg(); return !!(c && c.target); };
  V.strategy = id => { if (!V.enabled() || !ID.test(String(id))) return false; queue.set('strategia', ['strategia', String(id)]); pump(); return true; };
  V.schedule = on => { if (!V.enabled()) return false; queue.set('harmonogram', ['harmonogram', on ? 'on' : 'off']); pump(); return true; };
  // konto cTrader wybrane w aplikacji (ctidTraderAccountId) — serwer przełącza się na nie; „auto” = włączony automat wraca po połączeniu
  V.account = id => { if (!V.enabled() || !ACC.test(String(id))) return false; queue.set('konto', ['konto', String(id), 'auto']); pump(); return true; };
  // limity: zapisuje ostatnią wartość każdego klucza i wysyła po chwili ciszy (suwaki)
  let limitTimer = null; const pending = new Map();
  V.limits = obj => {
    if (!V.enabled()) return false; let n = 0;
    for (const [k, v] of Object.entries(obj || {})) { const a = limitArg(k, v); if (a == null) continue; queue.delete('ustaw ' + k); pending.set(k, a); n++; }
    if (!n) return false;
    clearTimeout(limitTimer);
    limitTimer = setTimeout(() => { for (const [k, a] of pending) queue.set('ustaw ' + k, ['ustaw', k, a]); pending.clear(); pump(); }, limitDelayMs);
    if (limitTimer.unref) limitTimer.unref();
    return true;
  };
  V.test = () => run(['status']);
  // stan automatu na serwerze (przycisk „Serwer” na belce, prośba użytkownika 17.12.2026) — z wyjścia `sgfx status`
  V.serverState = null;
  V.status = async () => {
    if (!V.enabled()) { V.serverState = null; return null; }
    const r = await run(['status'], 15000);
    V.serverState = r.ok ? { t: Date.now(), ...parseStatus(r.out) } : { t: Date.now(), error: r.error };
    return V.serverState;
  };
  // włącza / wyłącza automat na serwerze (`sgfx automat on|off`), potem odświeża stan
  V.auto = async on => {
    if (!V.enabled()) return { error: 'Najpierw podaj adres serwera (⌥⌘T, sekcja 4).' };
    const r = await run(['automat', on ? 'on' : 'off']);
    V.last = { t: Date.now(), cmd: 'automat ' + (on ? 'on' : 'off'), ok: !!r.ok, text: r.ok ? (r.out.split('\n')[0] || 'OK') : r.error };
    log(`VPS: sgfx automat ${on ? 'on' : 'off'} → ${V.last.ok ? 'OK' : 'błąd: ' + V.last.text}`);
    await V.status();
    return r.ok ? { ok: true, on: !!on, state: V.serverState } : { error: r.error, state: V.serverState };
  };
  return V;
}

// z tekstu `sgfx status` (server/sgfx.js, printStatus): czy automat działa, blokada, konto, strategia
function parseStatus(out) {
  const line = k => { const m = new RegExp('^' + k + ':\\s*(.*)$', 'm').exec(String(out || '')); return m ? m[1].trim() : ''; };
  const h = line('Handel'), konto = line('Konto'), strat = line('Strategia');
  return { auto: /^AUTOMAT włączony/.test(h), enabled: !!h && !/^wyłączony/.test(h), halted: /BLOKADA/.test(h),
    account: (/(demo|LIVE) (\d+)/.exec(konto) || [])[0] || '', strategy: (strat.split(' ·')[0] || '').replace('–', ''), connected: /^live/.test(line('cTrader')) };
}

// czytelny opis polecenia do powiadomienia w aplikacji
const LIMIT_NAMES = { riskPct: ['ryzyko', '%'], dailyLossPct: ['dzienna strata', '%'], maxOpen: ['maks. pozycji', ''], maxLeverage: ['dźwignia 1:', ''], minConf: ['min. pewność', ''], maxSlipPips: ['maks. poślizg', ' pips'],
  trailOn: ['trailing', ''], trailBeR: ['break-even po', ' × SL'], trailAtr: ['trailing', ' × ATR'], useH4: ['filtr H4', ''], source: ['źródło', ''] };
function describe(cmd) {
  const m = /^ustaw (\w+) (\S+)$/.exec(cmd || '');
  if (m && LIMIT_NAMES[m[1]]) { const [n, u] = LIMIT_NAMES[m[1]], v = m[2] === 'on' ? 'tak' : m[2] === 'off' ? 'nie' : m[2] === 'net' ? 'sieć decyzyjna' : m[2] === 'strat' ? 'sygnały strategii' : m[2].replace('.', ',');
    return n.endsWith(':') ? n + v : `${n} → ${v}${u}`; }
  if (/^automat (on|off)$/.test(cmd)) return cmd.endsWith('on') ? 'automat włączony' : 'automat wyłączony';
  return String(cmd || '').replace('strategia ', 'strategia → ').replace('harmonogram ', 'harmonogram → ').replace(/^konto (\d+) auto$/, 'konto → $1');
}

module.exports = { createVpsSync, normCfg, limitDiff, LIMIT_KEYS, describe, parseStatus };
