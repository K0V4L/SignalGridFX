// Synchronizacja z serwerem VPS (server/, prośba użytkownika 17.12.2026): ręczna zmiana strategii i włączenie/wyłączenie harmonogramu
// w aplikacji wysyła to samo polecenie do usługi na serwerze przez SSH (`ssh login@host sgfx strategia <id>`).
// Serwer nie otwiera żadnego portu; potrzebne jest tylko logowanie SSH kluczem (bez hasła), jak przy zwykłym `ssh` z Terminala.
// Konto: aplikacja wysyła `sgfx konto <id> auto` przy każdej zmianie konta, serwer musi mieć zgodę OAuth także na to konto.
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

function createVpsSync({ getCfg, execFileImpl = execFile, log = () => {}, onResult = () => {}, ssh = '/usr/bin/ssh' }) {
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
  V.test = () => run(['status']);
  return V;
}

module.exports = { createVpsSync, normCfg };
