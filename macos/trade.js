const $ = id => document.getElementById(id), T = window.trade;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null, formDirty = false;
const msg = (t, ms = 5000) => { const m = $('msg'); m.textContent = t; m.style.display = 'block'; clearTimeout(m._t); m._t = setTimeout(() => m.style.display = 'none', ms); };
const LIM = ['riskPct', 'dailyLossPct', 'maxOpen', 'maxLeverage', 'minConf', 'maxSlipPips', 'confirmSec', 'useH4', 'trailOn', 'trailBeR', 'trailAtr', 'source'];
document.querySelectorAll('.grid input, .grid select').forEach(el => el.addEventListener('input', () => { if (LIM.includes(el.id)) formDirty = true; }));

function render(s) {
  S = s; const ct = s.ct || {}, st = s.settings, g = s.gates, a = s.account;
  $('redir').textContent = ct.redirect || 'http://localhost:5718/callback';
  if (!$('cid').value && ct.clientId) $('cid').value = ct.clientId;
  $('appSt').textContent = ct.hasApp ? 'Zapisano (sekret zaszyfrowany).' : 'Brak zapisanych danych aplikacji.';
  const cls = ct.state === 'live' ? 'ok' : ct.state === 'error' ? 'err' : 'warn';
  $('ctSt').className = 'st ' + cls; $('ctSt').textContent = ct.state === 'live' ? ct.text : (ct.text || ct.state);
  $('login').disabled = !ct.hasApp; $('logout').disabled = !ct.hasToken;
  $('accs').innerHTML = (ct.accounts || []).map(x => `<label><input type="radio" name="acc" value="${x.id}" ${ct.account && ct.account.id === x.id ? 'checked' : ''}> <span class="tag ${x.isLive ? 'live' : 'demo'}">${x.isLive ? 'LIVE' : 'DEMO'}</span> ${esc(x.login)} <span class="m">${esc(x.broker)}</span></label>`).join('');
  // kroki: demo → potwierdzanie → automat
  const isLive = a && a.isLive;
  $('steps').innerHTML = `<div class="${a && !isLive && st.enabled ? 'on' : ''}"><b>1. Konto demo</b>${g.demoClosed}/${g.need.demoClosed} zamkniętych transakcji na demo${g.liveUnlocked ? ' · konto live odblokowane' : ''}</div>`
    + `<div class="${st.enabled && st.exec === 'confirm' ? 'on' : ''}"><b>2. Z potwierdzeniem</b>${g.confirmedHere}/${g.need.confirmed} potwierdzonych zleceń na tym koncie</div>`
    + `<div class="${st.exec === 'auto' ? 'on' : g.autoUnlocked ? '' : 'lock'}"><b>3. Automat</b>${g.autoFree ? 'dostępny od razu (demo)' : g.autoUnlocked ? 'odblokowany' : 'zablokowany do 5 potwierdzeń'}</div>`;
  const canAuto = ct.state === 'live' && a && !isLive;
  $('autoSw').checked = !!(st.enabled && st.exec === 'auto'); $('autoSw').disabled = !canAuto; $('autoRow').classList.toggle('off', !canAuto);
  $('autoNote').textContent = isLive ? 'na koncie LIVE: przez 5 potwierdzeń i listę poniżej' : canAuto ? 'konto demo · zlecenia bez pytania, limity zostają' : 'najpierw połącz konto demo';
  $('manualNc').checked = !!st.manualNoConfirm; $('manualNc').disabled = !!isLive; $('ncRow').classList.toggle('off', !!isLive);
  $('enable').textContent = st.enabled ? 'Wyłącz handel' : 'Włącz handel'; $('enable').disabled = !st.enabled && ct.state !== 'live';
  $('exec').value = st.exec; $('exec').disabled = !st.enabled;
  $('trSt').innerHTML = st.enabled ? `<span class="${isLive ? 'd' : 'w'}">Włączony na koncie ${isLive ? 'LIVE' : 'demo'}</span>${s.asking ? ' · czeka na potwierdzenie' : ''}` : 'Wyłączony';
  if (!formDirty) { for (const k of LIM) { const el = $(k); if (k === 'useH4' || k === 'trailOn') el.value = st[k] ? '1' : '0'; else if (k === 'minConf') el.value = Math.round(st.minConf * 100); else el.value = st[k]; } }
  const ccy = (a && a.ccy) || '';
  $('day').innerHTML = `dziś ${(s.day.pnl >= 0 ? '+' : '') + s.day.pnl.toFixed(2)} ${esc(ccy)} (limit −${s.day.limit.toFixed(2)})${s.day.halted ? ' · <span class="d">BLOKADA do północy</span>' : ''}${a ? ` · saldo ${a.balance != null ? a.balance.toFixed(2) : '–'} ${esc(ccy)}` : ''}`;
  $('pos').innerHTML = s.positions.length ? `<table><tr><th>para</th><th>kierunek</th><th>jednostki</th><th>wejście</th><th>SL</th><th>TP</th><th>wynik</th></tr>${s.positions.map(p => `<tr><td>${esc(p.sym)}</td><td class="${p.side === 'BUY' ? 'u' : 'd'}">${p.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'}</td><td>${p.units}</td><td>${p.price}</td><td>${p.sl || '<span class="d">brak!</span>'}${p.trail && p.trail.manual ? ' <span class="m" title="SL przesunięty ręcznie z wykresu — trailing stop tej pozycji wyłączony">ręcznie</span>' : p.trail && p.trail.be ? ' <span class="u" title="Trailing stop prowadzi SL za ceną">↗ trailing</span>' : p.trail && st.trailOn ? ' <span class="m" title="Trailing ruszy po zysku ' + st.trailBeR + ' × SL">czeka</span>' : ''}</td><td>${p.tp || '<span class="d">brak!</span>'}</td><td class="${p.upnl >= 0 ? 'u' : 'd'}">${p.upnl.toFixed(2)} ${esc(ccy)}</td></tr>`).join('')}</table>`
    : `<p>Brak otwartych pozycji aplikacji.${s.others ? ` Na koncie są inne pozycje (${s.others}), których aplikacja nie dotyka.` : ''}</p>`;
  $('log').innerHTML = s.history.length ? `<table>${s.history.map(h => `<tr><td class="m">${new Date(h.t).toLocaleString('pl-PL')}</td><td class="${h.kind === 'błąd' || h.kind === 'STOP' || h.kind === 'blokada' ? 'd' : h.kind === 'zlecenie' ? 'u' : h.kind === 'pominięto' ? 'm' : ''}">${esc(h.kind)}</td><td style="white-space:normal">${esc(h.text)}</td></tr>`).join('')}</table>` : '<p>Pusto.</p>';
}
const refresh = async () => render(await T.status());
T.onStatus(s => render(s));
$('saveApp').onclick = async () => { const r = await T.saveApp($('cid').value, $('csec').value); $('csec').value = ''; msg(r && r.error ? r.error : 'Zapisano. Teraz zaloguj się przez cTrader.'); refresh(); };
$('login').onclick = async () => { msg('Otwieram stronę logowania cTrader w przeglądarce…', 8000); const r = await T.login(); msg(r && r.error ? 'Logowanie: ' + r.error : 'Zalogowano. Łączę z kontem…'); refresh(); };
$('logout').onclick = async () => { await T.logout(); msg('Wylogowano.'); refresh(); };
$('accs').addEventListener('change', async e => { if (e.target.name === 'acc') { await T.setAccount(Number(e.target.value)); msg('Przełączam konto… Handel został wyłączony.'); } });
$('enable').onclick = async () => { const r = await T.set({ enabled: !S.settings.enabled }); if (r && r.error) msg(r.error, 9000); refresh(); };
$('autoSw').onchange = async e => { const on = e.target.checked; const r = await T.set(on ? { enabled: true, exec: 'auto' } : { enabled: false }); if (r && r.error) msg(r.error, 9000); else msg(on ? 'Handel automatyczny włączony (demo).' : 'Handel wyłączony.'); refresh(); };
$('exec').onchange = async e => { const r = await T.set({ exec: e.target.value }); if (r && r.error) msg(r.error, 9000); refresh(); };
$('saveLim').onclick = async () => { const p = {}; for (const k of LIM) { const v = $(k).value; p[k] = k === 'useH4' || k === 'trailOn' ? v === '1' : k === 'minConf' ? Number(v) / 100 : k === 'source' ? v : Number(v); }
  formDirty = false; const r = await T.set(p); msg(r && r.error ? r.error : 'Limity zapisane.'); refresh(); };
$('manualNc').onchange = async e => { const on = e.target.checked; const r = await T.set({ manualNoConfirm: on }); msg(r && r.error ? r.error : on ? 'Zlecenia ręczne bez potwierdzenia (konto demo).' : 'Zlecenia ręczne z potwierdzeniem.'); refresh(); };
$('kill').onclick = () => T.kill();
document.querySelectorAll('[data-url]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); T.open(a.dataset.url); }));
// serwer VPS (macos/vps.js)
const V = T.vps, vpsDraw = v => { if (!v) return; if (document.activeElement !== $('vpsTarget')) $('vpsTarget').value = v.target || ''; if (document.activeElement !== $('vpsPort')) $('vpsPort').value = v.port || 22;
  $('vpsTest').disabled = $('vpsPush').disabled = !v.target;
  $('vpsSt').innerHTML = !v.target ? 'Wysyłanie wyłączone.' : v.last ? `Ostatnio ${new Date(v.last.t).toLocaleTimeString('pl-PL')}: sgfx ${esc(v.last.cmd)} → <span class="${v.last.ok ? 'u' : 'd'}">${esc(v.last.ok ? 'OK' : v.last.text)}</span>` : 'Jeszcze nic nie wysłano.'; };
const vpsOut = t => { const o = $('vpsOut'); o.textContent = t || ''; o.style.display = t ? 'block' : 'none'; };
$('vpsSave').onclick = async () => { const r = await V.set($('vpsTarget').value, $('vpsPort').value); if (r && r.error) return msg(r.error, 9000); vpsDraw(r); msg(r.target ? 'Zapisano. Sprawdź połączenie.' : 'Wysyłanie na serwer wyłączone.'); };
$('vpsTest').onclick = async () => { $('vpsTest').disabled = true; vpsOut('Łączę…'); const r = await V.test(); $('vpsTest').disabled = false; vpsOut(r && r.error ? 'Błąd: ' + r.error : r.out); };
$('vpsPush').onclick = async () => { const r = await V.push(); msg(r && r.error ? r.error : 'Wysyłam strategię, harmonogram, konto i limity na serwer…'); };
V.onState(vpsDraw); V.get().then(vpsDraw);
// wyjście z okna (prośba użytkownika 17.12.2026): przycisk, Esc i ⌘W zamykają tylko to okno i wracają do dashboardu
$('close').onclick = () => T.close();
document.addEventListener('keydown', e => { if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'w')) { e.preventDefault(); T.close(); } });
refresh(); setInterval(refresh, 5000);
