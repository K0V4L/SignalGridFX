/* ===== START STRONY: wybór źródła, połączenie z aplikacją macOS (window.fx), nagłówek, pasek sygnałów ===== */
{
  const $ = id => document.getElementById(id), fx = window.fx;
  const kp = $('kpis'), mode = $('mode'), sub = $('sub'), note = $('note'), sel = $('src'), acct = $('acct'), sess = $('sess');
  // źródło: #ctrader / #symulacja w adresie (ustawia je aplikacja), potem zapamiętany wybór; domyślnie cTrader w aplikacji
  let saved = null; try { saved = localStorage.getItem('sgfx-zrodlo'); } catch (e) {}
  const h = location.hash.slice(1), want = h === 'symulacja' || h === 'ctrader' ? h : saved || (fx ? 'ctrader' : 'symulacja');
  sel.value = want;
  // strategia: wybór w nagłówku (i w menu aplikacji: Sygnały → Strategia)
  const ss = $('strat');
  ss.innerHTML = STRAT.LIST.map(s => `<option value="${s.id}">${UI.esc(s.name)}</option>`).join(''); ss.value = SIM.strategy; ss.title = STRAT.get(SIM.strategy).desc;
  ss.addEventListener('change', () => SIM.setStrategy(ss.value));
  SIM.on('strategy', id => { ss.value = id; ss.title = STRAT.get(id).desc; if (fx) fx.cmd('strategy', { id, by: SIM.strategyBy }); });
  window.SG_STRATEGY = (id, by) => SIM.setStrategy(id, by);
  // harmonogram strategii: przełącznik w nagłówku (i w menu aplikacji: Sygnały → Harmonogram strategii)
  const sch = $('sched'), schN = $('schednext');
  const schDraw = () => { const H = SIM.sched, n = H.slot && H.slot.next; sch.checked = H.on;
    schN.textContent = H.on && n ? `→ ${STRAT.get(n.id).short} ${UI.hhmm(n.t)}` : ''; };
  sch.addEventListener('change', () => SIM.setSchedule(sch.checked));
  SIM.on('schedule', () => { schDraw(); if (fx) fx.cmd('schedule', { on: SIM.sched.on }); });
  window.SG_SCHEDULE = on => SIM.setSchedule(on);
  SIM.schedTick(); schDraw();
  sel.addEventListener('change', () => { try { localStorage.setItem('sgfx-zrodlo', sel.value); } catch (e) {} history.replaceState(null, '', '#' + sel.value); location.reload(); });
  addEventListener('hashchange', () => { const k = location.hash.slice(1); if ((k === 'ctrader' || k === 'symulacja') && k !== want) location.reload(); });

  const money = (x, c) => (x == null ? '–' : x.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (c || ''));
  function draw() {
    const B = JOURNAL.stats('inB', SIM.strategy), act = MARKET.activeSessions(Date.now()), a = SIM.account;
    kp.innerHTML = [['Sygnały', SIM.stats.signals], ['Wyciszone', SIM.stats.muted], ['Dziennik (H4)', B.n ? `${Math.round(B.hit * 100)}% z ${B.n}` : '0 rozl.'],
      ...(a && a.balance != null ? [['Saldo', money(a.balance, a.ccy)]] : [])].map(([k, v]) => `<div class="kpi"><span>${k}</span><b>${v}</b></div>`).join('');
    $('clock').textContent = UI.time(new Date());
    const open = MARKET.isOpen('EUR/USD', Date.now());
    sess.innerHTML = open ? (act.length ? 'sesja: <b>' + act.map(s => s.name.split(' ')[0]).join(' + ') + '</b>' : 'między sesjami · <b class="c">automat wstrzymany</b>') : 'rynek: <b class="c">zamknięty (weekend)</b>';
  }
  setInterval(draw, 1000);
  const rail = $('rail');
  const tape = () => { rail.innerHTML = SIM.signals.slice(0, 14).map(s => `<span><span class="${s.side === 'BUY' ? 'b' : 's'}">${s.side === 'BUY' ? '▲ KUP' : '▼ SPRZEDAJ'}</span> ${s.sym} @ ${s.price.toFixed(FX.pair(s.sym).digits)} <i>SL ${s.slPips.toFixed(1)} / TP ${s.tpPips.toFixed(1)} pips · pewność ${Math.round(s.conf * 100)}% · H4 ${s.trendH4 === true ? '▲' : s.trendH4 === false ? '▼' : '?'}${s.muted ? ' · wyciszony' : ''}</i></span>`).join('') || '<span><i>oczekiwanie na pierwszy sygnał…</i></span>'; };
  let x = innerWidth; tape();
  const run = () => { x -= matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.2 : 1.1; if (x < -rail.scrollWidth) { x = rail.parentElement.clientWidth; tape(); } rail.style.transform = `translateX(${x}px)`; requestAnimationFrame(run); };
  requestAnimationFrame(run);
  Layout.init();

  // ===== most z aplikacją macOS =====
  let started = false, fallback = false;
  function showAccount(st) {
    if (!fx) return; acct.hidden = false;
    const a = st.account;
    acct.className = 'acct' + (a ? (a.isLive ? ' live' : ' demo') : '');
    acct.innerHTML = a ? `cTrader <b>${a.isLive ? 'LIVE' : 'DEMO'}</b> ${UI.esc(String(a.login || ''))}` : st.state === 'need-login' ? 'cTrader: <b>zaloguj się</b>' : st.state === 'need-app' ? 'cTrader: <b>podaj Client ID</b>' : 'cTrader: <b>' + UI.esc(st.text || st.state) + '</b>';
  }
  if (fx) {
    fx.onEvent(m => {
      if (!m) return;
      if (m.type === 'backtest') return BTVIEW.set(m.data);
      if (m.type === 'update') return window.SG_UPD && SG_UPD(m.k, m.text, m.ms);
      if (m.type === 'trade') return window.SG_TRADE && SG_TRADE(m.data);
      if (m.type === 'vps') return window.SG_VPS && SG_VPS(m.data);
      if (m.type === 'wallet') { SIM.W = m.data; SIM.emit('wallet', m.data); return window.SG_WALLET && SG_WALLET(m.data); }
      if (m.type === 'orders') return window.SG_ORDERS && SG_ORDERS(m.list);
      if (m.type === 'sigres') return SIM.emit('sigres', m);
      if (m.type === 'trail') { if (typeof JOURNAL !== 'undefined') JOURNAL.trail = m.data; return; }
      if (m.type === 'status') { showAccount(m); if (m.state === 'live' && fallback && want === 'ctrader') location.reload(); if (started && SIM.mode === 'live') mode.textContent = m.state === 'live' ? 'NA ŻYWO · CTRADER' : 'PONOWNE ŁĄCZENIE…'; }
      SIM.onFx(m);
      if ((m.type === 'bars' || m.type === 'status') && want === 'ctrader' && !started && SIM.conn.state === 'live') maybeLive();
    });
    acct.addEventListener('click', () => fx.cmd('account'));
    fx.cmd('strategy', { id: SIM.strategy });
    SIM.on('signal', s => fx.signal({ id: s.id, strat: s.strat, stratName: s.stratName, exp: s.exp, costly: s.costly, costShare: s.costShare, sym: s.sym, side: s.side, price: s.price, bid: s.bid, ask: s.ask, conf: s.conf, score: s.score, sl: s.sl, tp: s.tp, slPips: s.slPips, tpPips: s.tpPips,
      atr: s.atr, pa: s.pa, dt: s.dt, riskMult: s.riskMult, trendH4: s.trendH4, passH4: s.passH4, muted: s.muted, closed: s.closed, live: s.live, ts: s.ts, decision: VERD.by[s.sym] ? VERD.by[s.sym].decision : null, verdict: VERD.by[s.sym] && VERD.by[s.sym].dir === (s.side === 'BUY' ? 1 : -1) ? VERD.by[s.sym].verdict : VERD.by[s.sym] ? Math.min(50, 100 - VERD.by[s.sym].verdict) : null, reasons: s.reasons.map(r => r.name), strengths: VERD.strengths() }));
    // wejście z sieci decyzyjnej (ALERT) → handel składa zlecenie rynkowe (verdict.js: netEntry)
    SIM.on('net-signal', s => fx.signal({ ...s, time: undefined, strengths: VERD.strengths() }));
    // Price Action: struktura H1 i formacje przeciwne → zarządzanie wyjściem w procesie głównym (trader.paManage)
    SIM.on('pa-manage', m => { if (SIM.mode === 'live') fx.cmd('pa-manage', m); });
    // Scalping M1: dane wyjścia z każdej zamkniętej świecy M1 → macierz wyjścia w procesie głównym (trader.sxManage)
    SIM.on('sx-manage', m => { if (SIM.mode === 'live') fx.cmd('sx-manage', m); });
    SIM.on('dt-manage', m => { if (SIM.mode === 'live') fx.cmd('dt-manage', m); });
  }
  function maybeLive() { // na żywo, gdy każda para ma historię świec (sygnałowych i H4)
    if (started || !SIM.assets.every(a => a.extra || (a.bars.length > 60 && a.h4.length > 0))) return; // instrumenty dodatkowe nie wstrzymują startu (np. krótka historia indeksu)
    started = true; SIM.startLive();
    const a = SIM.account || {};
    mode.textContent = 'NA ŻYWO · CTRADER'; mode.classList.remove('sim');
    sub.textContent = `prawdziwe ceny: cTrader ${a.isLive ? 'live' : 'demo'} · sygnały na zamknięciu świecy (strategia: ${STRAT.get(SIM.strategy).short})`;
    begin();
  }
  function startSim(reason) {
    if (started) return; started = true; fallback = want === 'ctrader';
    SIM.startSim(); mode.textContent = 'SYMULACJA'; mode.classList.add('sim');
    sub.textContent = 'dane symulowane · świeca trwa 3 s · ' + (reason || 'bez sieci');
    if (fallback) note.textContent = fx ? 'Brak połączenia z cTraderem (' + reason + '). Zaloguj się w menu Konto (⌥⌘L). Do tego czasu działa symulacja i nic nie trafia do dziennika ani do handlu.' : note.textContent;
    begin();
  }
  function begin() { draw(); tape(); SIM.on('signal', tape); Panels.start(); }
  if (want === 'symulacja' || !fx) { startSim(fx ? 'wybrana symulacja' : 'otwarte poza aplikacją'); if (fx) fx.cmd('hello').then(st => { if (st) { SIM.onFx({ type: 'status', ...st }); showAccount(st); } }); } // portfel i konto działają też przy symulacji
  else {
    mode.textContent = 'ŁĄCZENIE: CTRADER…';
    fx.cmd('hello').then(st => { if (st) { SIM.onFx({ type: 'status', ...st }); showAccount(st); } if (st && st.state !== 'live' && st.state !== 'connecting') startSim(st.text || 'nie zalogowano'); });
    setTimeout(() => { if (!started) startSim(SIM.conn.text || 'brak odpowiedzi'); }, 30000);
  }
  setTimeout(() => { if (window.__errs && window.__errs.length) { $('errs').style.display = 'block'; $('errs').textContent = window.__errs.join('\n'); } }, 3000);
}
// status aktualizacji: SG_UPD('busy'|'ok'|'err'|'info', tekst, ms do ukrycia)
window.SG_UPD = (k, t, ms) => { const e = document.getElementById('upd'); if (!e) return; clearTimeout(e._t); e.className = 'on ' + k; e.lastChild.textContent = t; if (ms) e._t = setTimeout(() => e.className = '', ms); };
// status handlu: SG_TRADE({enabled, isLive, exec, open, maxOpen, pnl, ccy, halted, asking, blocked})
{
  const el = document.getElementById('trade'), tx = document.getElementById('tradetxt');
  const m = x => (x >= 0 ? '+' : '') + x.toFixed(2);
  window.SG_TRADE = t => {
    window.SG_TRADE_ST = t; // stan dla panelu Handel na belce
    window.SG_AUTO && SG_AUTO(t);
    const on = t.enabled || t.open > 0; el.className = (on ? 'on ' : '') + (t.isLive ? 'live' : 'demo') + (t.halted ? ' halted' : ''); if (!on) return;
    tx.innerHTML = `HANDEL · ${t.isLive ? 'KONTO LIVE' : 'KONTO DEMO'} · ${t.enabled ? (t.exec === 'auto' ? 'AUTOMAT' : 'POTWIERDZANIE') : 'WYŁĄCZONY'}${t.halted ? ' · BLOKADA' : ''} <i>poz. ${t.open}/${t.maxOpen} · dziś ${m(t.pnl)} ${t.ccy || ''}${t.asking ? ' · czeka na decyzję' : ''}${t.enabled && typeof SIM !== 'undefined' && SIM.mode !== 'live' ? ' · symulacja: zlecenia wstrzymane' : ''}</i>`;
  };
  el.addEventListener('click', e => { if (!window.fx) return; if (e.target.id === 'tradestop') { e.stopPropagation(); window.fx.cmd('kill'); } else window.fx.cmd('trade-open'); });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === el && window.fx) window.fx.cmd('trade-open'); });
}
// przycisk „Serwer” na belce (prośba użytkownika 17.12.2026): automat na serwerze VPS on/off przez SSH (`sgfx automat`);
// widoczny tylko, gdy w oknie Handel (⌥⌘T, sekcja 4) jest adres serwera. Stan odświeżany co minutę.
{
  const b = document.getElementById('vpsbtn'); let last = {};
  const paint = () => { const v = last; b.hidden = !v.configured; if (!v.configured) return;
    b.classList.toggle('on', !!v.auto); b.classList.toggle('err', !!v.error); b.setAttribute('aria-pressed', !!v.auto);
    b.textContent = v.busy ? '… Serwer' : v.error ? '⚠︎ Serwer' : v.t == null ? '○ Serwer …' : (v.auto ? '● Serwer' : '○ Serwer') + (v.halted ? ' · blokada' : '');
    b.title = v.error ? `Serwer VPS: ${v.error}. Kliknij, aby spróbować ponownie.` : v.t == null ? 'Serwer VPS: sprawdzam stan…'
      : `Serwer VPS: automat ${v.auto ? 'włączony' : 'wyłączony'}${v.account ? ' · ' + v.account : ''}${v.strategy ? ' · strategia ' + v.strategy : ''}${v.halted ? ' · blokada dziennej straty' : ''}. Stan z ${new Date(v.t).toLocaleTimeString('pl-PL')}. Kliknij, aby ${v.auto ? 'wyłączyć' : 'włączyć'} automat na serwerze.`;
    b.disabled = !!v.busy || !window.fx; };
  window.SG_VPS = v => { last = v || {}; paint(); };
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    try { const r = await window.fx.cmd('vps-auto') || {};
      if (r.error && r.error !== 'Anulowano.') window.SG_UPD && SG_UPD('err', 'Serwer VPS: ' + r.error, 10000);
      else if (r.ok) window.SG_UPD && SG_UPD(r.on ? 'ok' : 'info', r.on ? 'Automat na serwerze włączony.' : 'Automat na serwerze wyłączony.', 5000);
    } catch (e) { window.SG_UPD && SG_UPD('err', String(e && e.message || e), 10000); }
  });
  paint();
}
// przycisk „Automat” na belce (prośba użytkownika 16.12.2026): włącza / wyłącza handel automatyczny bez menu Handel
{
  const b = document.getElementById('autobtn'); let busy = false, last = {};
  const paint = () => { const t = last, on = !!(t.enabled && t.exec === 'auto');
    b.classList.toggle('on', on); b.classList.toggle('live', !!t.isLive); b.setAttribute('aria-pressed', on);
    b.textContent = (on ? '● Automat' : '○ Automat') + (on && t.isLive ? ' LIVE' : '');
    b.disabled = busy || !window.fx || !t.connected || !t.hasAccount; };
  window.SG_AUTO = t => { last = t || {}; paint(); };
  b.addEventListener('click', async () => {
    if (b.disabled) return; busy = true; paint();
    try { const r = await window.fx.cmd('auto') || {};
      if (r.error && r.error !== 'Anulowano.') window.SG_UPD && SG_UPD('err', r.error, 10000);
      else if (r.ok) window.SG_UPD && SG_UPD(r.on ? 'ok' : 'info', r.on ? 'Handel automatyczny włączony.' : 'Handel wyłączony.', 5000);
    } catch (e) { window.SG_UPD && SG_UPD('err', String(e && e.message || e), 10000); }
    finally { busy = false; paint(); }
  });
  paint();
}
