/* Panel: Portfel — stan konta cTrader: saldo, kapitał, wynik otwartych pozycji, depozyt, wolne środki i lista pozycji.
   Dane przychodzą z procesu głównego (SG_WALLET). Bez połączenia z kontem panel mówi, czego brakuje, i ma przycisk do okna „Konto i handel”. */
{
  let root, W = null, conn = null, last = 0;
  UI.css('wl-css', `.wl{position:absolute;inset:0;overflow:auto;container-type:inline-size;padding:8px 12px;font:11px/1.45 var(--mono);display:grid;gap:8px;align-content:start}
.wl .hd{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.wl .hd b{font:700 13px var(--sans)}
.wl .tag{font:700 10px var(--mono);padding:2px 6px;border-radius:5px;border:1px solid}.wl .tag.demo{color:var(--warn);border-color:#ffcc4d66}.wl .tag.live{color:var(--sell);border-color:#ff5d7366}
.wl .g{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:6px}
.wl .k{background:#0b101a;border:1px solid #141b29;border-radius:8px;padding:6px 8px}.wl .k>span{display:block;color:var(--dim);font-size:10px}.wl .k b{font:700 14px var(--mono)}
.wl .u{color:var(--buy)}.wl .d{color:var(--sell)}.wl .w{color:var(--warn)}.wl .m{color:var(--dim)}
.wl table{width:100%;border-collapse:collapse}.wl th{color:var(--dim);font-weight:500;text-align:right;padding:2px 4px;border-bottom:1px solid #1a2130}.wl td{text-align:right;padding:3px 4px;border-bottom:1px solid #111827;white-space:nowrap}
.wl th:first-child,.wl td:first-child{text-align:left}
.wl .msg{display:grid;gap:8px;padding:6px 2px}.wl .msg b{font:700 14px var(--sans)}.wl ol{margin:0;padding-left:18px;display:grid;gap:3px}
.wl .acc{font:600 11px var(--mono);color:var(--ink);background:#111827;border:1px solid #1a2130;border-radius:6px;padding:2px 6px;cursor:pointer}
.wl .pl{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:8px;align-items:stretch;border:1px solid #1d2840;border-radius:9px;padding:8px 10px;background:linear-gradient(135deg,#0d1424,#0a0f19)}
.wl .pl>div:first-child>span{display:block;color:var(--dim);font-size:10px}.wl .pl>div:first-child b{display:block;font:800 30px/1.1 var(--sans);letter-spacing:-.01em}.wl .pl small{color:var(--dim);font-size:10px}
.wl .pr{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;align-content:center}.wl .pr>div>span{display:block;color:var(--dim);font-size:9.5px}.wl .pr b{font:700 13px var(--mono)}
@container (max-width:430px){.wl .pl{grid-template-columns:1fr}}
.wl button{justify-self:start;font:600 12px var(--sans);color:#07090f;background:var(--cyan);border:0;border-radius:7px;padding:6px 12px;cursor:pointer}`);
  const money = (x, c) => x == null ? '–' : x.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (c ? ' ' + UI.esc(c) : '');
  const signed = (x, c) => x == null ? '–' : `<span class="${x >= 0 ? 'u' : 'd'}">${x >= 0 ? '+' : ''}${money(x, c)}</span>`;
  const fmtPx = (sym, v) => v == null ? '–' : sym && typeof SIM !== 'undefined' && SIM.asset(sym) ? UI.px(SIM.asset(sym), v) : String(v);
  // wybór konta: lista kont, na które dano zgodę przy logowaniu do cTradera (te same co w menu Konto)
  const accSel = a => {
    const L = (conn && conn.accounts) || [];
    if (!window.fx || L.length < 2) return `<b>${UI.esc(String(a.login || ''))}</b>`;
    return `<select class="acc" data-act="pick" title="Przełącz konto (wyłącza handel)" aria-label="Konto cTrader">${L.map(x => `<option value="${UI.esc(String(x.id))}"${x.id === a.id ? ' selected' : ''}>${x.isLive ? 'LIVE' : 'Demo'} ${UI.esc(String(x.login))}${x.broker ? ' · ' + UI.esc(x.broker) : ''}</option>`).join('')}</select>`;
  };
  const button = '<button type="button" data-act="account">Połącz konto cTrader (⌥⌘L)</button>';

  function notConnected() {
    if (!window.fx) return `<div class="msg"><b>Portfel jest dostępny tylko w aplikacji na Macu</b><div class="m">Ta strona działa w przeglądarce, bez połączenia z kontem. Saldo i pozycje zobaczysz w aplikacji Signal Grid FX po zalogowaniu do cTradera.</div></div>`;
    const st = conn && conn.state;
    if (st === 'connecting') return `<div class="msg"><b>Łączę z kontem cTrader…</b><div class="m">Saldo i pozycje pojawią się tu za chwilę.</div></div>`;
    if (st === 'live' && !W) return `<div class="msg"><b>Pobieram stan konta…</b></div>`;
    const steps = `<ol><li class="${conn && conn.hasApp ? 'm' : ''}">${conn && conn.hasApp ? '✓ ' : ''}Wpisz Client ID i Client Secret z openapi.ctrader.com (okno „Konto i handel”).</li><li>Kliknij „Zaloguj przez cTrader” i zatwierdź dostęp w przeglądarce.</li><li>Wybierz konto, najlepiej najpierw demo.</li></ol>`;
    const why = st === 'need-app' ? 'Aplikacja nie ma jeszcze danych dostępu do cTradera.' : st === 'need-login' ? 'Dane aplikacji są wpisane, brakuje logowania do cTradera.' : st === 'error' ? 'Połączenie z cTraderem nie działa: ' + UI.esc(conn.text || 'błąd') : '';
    return `<div class="msg"><b>Nie widać portfela, bo konto nie jest połączone</b>${why ? `<div class="m">${why}</div>` : ''}${steps}${button}<div class="m">Do tego czasu wykresy i sygnały mogą działać na symulacji, ale to nie są Twoje pieniądze ani pozycje.</div></div>`;
  }

  function render() {
    if (!root) return;
    if (document.activeElement && document.activeElement.dataset && document.activeElement.dataset.act === 'pick' && root.contains(document.activeElement)) return; // nie zamykaj otwartej listy
    if (!W || !W.connected) { root.innerHTML = notConnected(); return; }
    const c = W.ccy, a = W.account, P = W.positions || [];
    const pk = (k, v, t = '') => `<div title="${t}"><span>${k}</span><b>${v}</b></div>`;
    const tile = (k, v, t = '') => `<div class="k" title="${t}"><span>${k}</span><b>${v}</b></div>`;
    const lvl = W.level == null ? '–' : `<span class="${W.level < 150 ? 'd' : W.level < 300 ? 'w' : ''}">${Math.round(W.level).toLocaleString('pl-PL')}%</span>`;
    let h = `<div class="hd"><span class="tag ${a.isLive ? 'live' : 'demo'}">${a.isLive ? 'LIVE · prawdziwe pieniądze' : 'DEMO · wirtualne pieniądze'}</span>${accSel(a)}<span class="m">${UI.esc(a.broker || '')}${W.leverage ? ' · dźwignia konta 1:' + Math.round(W.leverage) : ''}</span></div>`;
    // wynik transakcji aplikacji: duża liczba „dziś” (zamknięte + otwarte), obok od początku zapisu, liczba i skuteczność
    const S = W.stats;
    if (S) { const all = S.all, td = S.today, big = td.pnl, since = all.since ? new Date(all.since).toLocaleDateString('pl-PL') : null;
      h += `<div class="pl"><div><span>Wynik dziś · transakcje aplikacji</span><b class="${big >= 0 ? 'u' : 'd'}">${big >= 0 ? '+' : '−'}${money(Math.abs(big), c)}</b><small>zamknięte ${signed(td.pnl - td.upnl, c)} · otwarte ${signed(td.upnl, c)}</small></div>`
        + `<div class="pr">${pk('Od początku', all.n ? signed(all.pnl, c) : '–', since ? 'zamknięte transakcje aplikacji na tym koncie od ' + since : 'brak zamkniętych transakcji aplikacji')}`
        + `${pk('Transakcje', `${all.n}${td.n ? ` <small>(dziś ${td.n})</small>` : ''}`, 'zamknięte transakcje aplikacji')}${pk('Skuteczność', all.n ? `${Math.round(all.wins / all.n * 100)}%` : '–', 'odsetek zamkniętych na plusie (z prowizją i swapem)')}${pk('Otwarte', td.open, 'otwarte pozycje aplikacji')}</div></div>`
        + `<div class="m">${a.isLive ? 'Konto LIVE: prawdziwe pieniądze.' : 'Konto DEMO: wirtualne pieniądze, wynik nie przenosi się na live.'} Liczone tylko transakcje otwarte przez aplikację${since ? `, zapis od ${since}` : ''}; pozycje ręczne są w tabeli niżej.</div>`; }
    h += `<div class="g">${tile('Saldo', money(W.balance, c), 'Pieniądze na koncie bez wyniku otwartych pozycji')}${tile('Kapitał (equity)', money(W.equity, c), 'Saldo plus wynik otwartych pozycji, gdyby zamknąć je teraz')}${tile('Wynik otwartych', signed(W.open, c), 'Z prowizją i swapem')}${tile('Depozyt zajęty', money(W.margin, c), 'Kwota zablokowana przez broker pod otwarte pozycje')}${tile('Wolne środki', money(W.free, c), 'Kapitał minus zajęty depozyt')}${tile('Poziom depozytu', lvl, 'Kapitał / depozyt. Poniżej ok. 50% broker może zamykać pozycje')}${tile('Dziś (pozycje aplikacji)', signed(W.day.pnl, c), 'Wynik transakcji zawartych przez aplikację dzisiaj')}</div>`;
    if (W.day.halted) h += `<div class="d">Dzienny limit straty przekroczony: nowe zlecenia aplikacji wstrzymane do północy.</div>`;
    if (!P.length) h += `<div class="m">Brak otwartych pozycji.</div>`;
    else h += `<table><tr><th>para</th><th>kierunek</th><th>jednostki</th><th>wejście</th><th>teraz</th><th>SL</th><th>TP</th><th>wynik</th><th>kto</th></tr>${P.map(p => `<tr><td>${UI.esc(p.sym || 'symbol #' + p.symbolId)}</td><td class="${p.side === 'BUY' ? 'u' : 'd'}">${p.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'}</td><td>${Math.round(p.units).toLocaleString('pl-PL')}</td><td>${fmtPx(p.sym, p.price)}</td><td>${fmtPx(p.sym, p.now)}</td><td>${p.sl ? fmtPx(p.sym, p.sl) : '<span class="d">brak</span>'}</td><td>${p.tp ? fmtPx(p.sym, p.tp) : '<span class="m">brak</span>'}</td><td>${signed(p.pnl, '')}</td><td class="m">${p.app ? 'aplikacja' : 'ręcznie'}</td></tr>`).join('')}</table>`;
    if (W.missing) h += `<div class="w">${W.missing} poz. na instrumentach spoza listy 8 par: aplikacja nie ma ich kursów, więc kapitał i wynik nie obejmują ich zmian. Dokładne kwoty widać w cTraderze.</div>`;
    h += `<div class="m">Dane z Twojego konta cTrader (prawdziwe, nie symulacja). Saldo i depozyt podaje broker; wynik otwartych pozycji aplikacja liczy z bieżących kursów, więc może się minimalnie różnić od cTradera. Odświeżenie: ${UI.hhmm(W.t)}.</div>`;
    root.innerHTML = h;
  }
  window.SG_WALLET = w => { W = w; render(); };
  Panels.register('wallet', {
    init(body) {
      root = document.createElement('div'); root.className = 'wl'; body.appendChild(root);
      root.addEventListener('click', e => { if (e.target.dataset.act === 'account' && window.fx) window.fx.cmd('account'); });
      root.addEventListener('change', e => {
        if (e.target.dataset.act !== 'pick' || !window.fx) return;
        const id = Number(e.target.value); e.target.blur();
        window.fx.cmd('set-account', { id }).then(r => { if (!r || !r.ok) render(); });
      });
      SIM.on('status', m => { conn = m; if (m.state !== 'live') W = null; render(); });
      conn = SIM.conn; render();
    },
    frame(now) { if (now - last > 30000) { last = now; render(); } }
  });
}
