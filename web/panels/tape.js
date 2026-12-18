/* Panel: Taśma transakcji — lista transakcji z czasem, parą, kierunkiem, wejściem, SL, TP i wynikiem, a na dole kafelki dnia.
   Dwa źródła do wyboru: „Konto” = wszystkie OTWARTE pozycje na koncie cTrader (aplikacji i ręczne, kolumna „kto”; Portfel ich nie powtarza) (z procesu głównego), przycisk ✕ zamknij = close-position z potwierdzeniem,
   „Dziennik” = zamknięte zlecenia konta (prawdziwe, osobna tabela) + próbne transakcje (bez pieniędzy) wszystkich strategii na prawdziwych cenach. Symulacja nie trafia ani tu, ani tu.
   Zamknięte na koncie mają kolumnę „strategia” (znacznik „ S:<id>” w komentarzu zlecenia automatu, macos/trader.js); szerokość kolumn każdej tabeli zmienia się przeciąganiem krawędzi nagłówka. */
{
  UI.css('tp-css', `.tpe{position:absolute;inset:0;display:flex;flex-direction:column;font:11px/1.4 var(--mono);overflow:hidden}
.tpe .hd{flex:none;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:6px 10px;color:var(--dim);font-size:10.5px}
.tpe .seg{display:inline-flex;border:1px solid var(--line);border-radius:7px;overflow:hidden}
.tpe .seg button{font:600 11px var(--mono);color:var(--dim);background:#111827;border:0;padding:4px 10px;cursor:pointer;min-height:26px}
.tpe .seg button.on{color:var(--ink);background:#8f7bff2e}.tpe .seg button:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
.tpe .ls{flex:1;min-height:0;overflow:auto;padding:0 10px}
.tpe table{width:100%;border-collapse:collapse;font-size:10.5px}
.tpe th{position:sticky;top:0;background:#0c1019;color:var(--dim);font-weight:400;text-align:right;padding:3px 4px;white-space:nowrap}
.tpe td{padding:3px 4px;border-top:1px solid #141b29;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}
.tpe th:nth-child(-n+3),.tpe td:nth-child(-n+3){text-align:left}
.tpe .u{color:var(--buy)}.tpe .d{color:var(--sell)}.tpe .o{color:#aab6cc}.tpe .m{color:var(--dim)}
.tpe .tiles{flex:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:6px;padding:6px 10px 8px;border-top:1px solid #141b29}
.tpe .t{border:1px solid #1d2840;border-radius:7px;padding:4px 8px;background:#0b101a}.tpe .t>span{display:block;color:var(--dim);font-size:9.5px}.tpe .t b{font:700 13px var(--mono)}
.tpe .e{color:var(--dim);padding:10px 0}
.tpe .x{font:600 10px var(--mono);color:var(--sell);background:#2a1119;border:1px solid #5a2030;border-radius:5px;padding:2px 7px;cursor:pointer}.tpe .x:hover{background:#3a1520}.tpe .x:disabled{opacity:.5;cursor:default}.tpe .x:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
.tpe .sh{color:var(--dim);font-size:10px;padding:8px 0 3px;position:sticky;left:0}
.tpe th{user-select:none}.tpe table.fix{table-layout:fixed}.tpe table.fix td,.tpe table.fix th{overflow:hidden;text-overflow:ellipsis}
.tpe .rz{position:absolute;top:0;bottom:0;right:0;width:6px;cursor:col-resize;z-index:2}.tpe .rz:hover,.tpe .rz.on{background:linear-gradient(90deg,transparent 4px,var(--acc) 4px,var(--acc) 5px,transparent 5px)}`);
  let root, el = {}, closing = new Set(), src = null, auto = true, W = null, need = true, last = 0, sizing = false;
  const today = t => new Date(t).toDateString() === new Date().toDateString();
  const hm = t => { const d = new Date(t); return (today(t) ? '' : d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' }) + ' ') + d.toTimeString().slice(0, 8); };
  const fpx = (sym, v) => v == null ? '–' : (+v).toFixed(FX.pair(sym) ? FX.pair(sym).digits : 5);
  const money = (x, c) => x == null ? '–' : (x >= 0 ? '+' : '−') + Math.abs(x).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (c ? ' ' + UI.esc(c) : '');
  const dur = (a, b) => { const m = Math.round(((b || Date.now()) - a) / 60e3); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
  // Wynik zawsze w USD (prośba użytkownika). Konto: przeliczenie z waluty konta po bieżących kursach (FX.convert).
  // Dziennik (próbne, bez pieniędzy): USD = wynik w pipsach / SL w pipsach × kwota ryzyka (saldo konta × ryzyko % z ustawień Handlu),
  // czyli tyle, ile dałaby ta transakcja przy wielkości liczonej przez aplikację; bez konta zakładamy saldo 10 000 USD.
  const mids = () => { const m = {}; for (const x of SIM.assets || []) if (x.bid > 0 && x.ask > 0) m[x.sym] = (x.bid + x.ask) / 2; return m; };
  const usd = (x, ccy) => x == null ? null : !ccy || ccy === 'USD' ? x : FX.convert(x, ccy, 'USD', mids());
  const riskPct = () => { const T = window.SG_TRADE_ST || {}; return T.settings && T.settings.riskPct || T.riskPct || 1; };
  const riskUsd = () => { const b = W && W.connected && W.balance ? usd(W.balance, W.ccy) : null; return { amt: (b || 10000) * riskPct() / 100, real: !!b }; };
  const jUsd = (e, pips, R) => pips == null || !(e.slPips > 0) ? null : pips / e.slPips * R.amt;
  const sd = s => `<td class="${s === 'BUY' ? 'u' : 'd'}">${s === 'BUY' ? '▲ KUP' : '▼ SPRZ'}</td>`;
  const tile = (k, v, t = '') => `<div class="t" title="${t}"><span>${k}</span><b>${v}</b></div>`;
  function tiles(closedToday, nOpen, val, unit) {
    const n = closedToday.length, w = closedToday.filter(x => val(x) > 0).length, sum = closedToday.reduce((s, x) => s + (val(x) || 0), 0);
    return tile('Dziś rozliczone', n) + tile('Otwarte', nOpen) + tile('Trafność dziś', n ? `<span class="${w / n >= 0.5 ? 'u' : 'd'}">${Math.round(w / n * 100)}%</span>` : '–', 'odsetek transakcji na plusie po kosztach')
      + tile('Średnio', n ? `<span class="${sum >= 0 ? 'u' : 'd'}">${unit === 'pips' ? UI.pips(sum / n) : money(sum / n)}</span>` : '–', 'średni wynik rozliczonej transakcji dziś')
      + tile('Suma dziś', n ? `<span class="${sum >= 0 ? 'u' : 'd'}">${unit === 'pips' ? UI.pips(sum) + ' pips' : money(sum, unit)}</span>` : '–');
  }
  const conn = () => window.fx && W && W.connected;
  function account() {
    if (!window.fx) return { note: 'Zlecenia konta widać tylko w aplikacji na Macu.', html: '', tiles: '' };
    if (!W || !W.connected) return { note: 'Konto cTrader nie jest połączone (⌥⌘L).', html: '', tiles: '' };
    const open = W.positions || [], ccy = W.ccy, sum = open.reduce((s, p) => s + (usd(p.pnl, ccy) || 0), 0);
    const rows = open.map(p => `<tr><td>${hm(p.openT || Date.now())}</td><td>${UI.esc(p.sym || '?')}</td>${sd(p.side)}<td>${(+p.units).toLocaleString('pl-PL')}</td><td>${fpx(p.sym, p.price)}</td><td>${p.sl ? fpx(p.sym, p.sl) : '<span class="d">brak</span>'}</td><td>${p.tp ? fpx(p.sym, p.tp) : '–'}</td><td class="o">${fpx(p.sym, p.now)}</td><td class="${p.pnl >= 0 ? 'u' : 'd'}">${money(usd(p.pnl, ccy), 'USD')}</td><td>${p.openT ? dur(p.openT) : '–'}</td><td class="m">${UI.esc(p.by || (p.app ? 'aplikacja' : 'ręcznie'))}</td><td><button class="x" data-id="${UI.esc(String(p.id))}" ${closing.has(String(p.id)) ? 'disabled' : ''} title="Zamknij całą pozycję po cenie rynkowej (zapyta o potwierdzenie)" aria-label="Zamknij pozycję ${UI.esc(p.sym || '')}">${closing.has(String(p.id)) ? '…' : '✕ zamknij'}</button></td></tr>`);
    return { note: `${W.account.isLive ? '<b class="d">LIVE</b>' : '<b style="color:var(--warn)">DEMO</b>'} ${UI.esc(String(W.account.login))} · OTWARTE pozycje konta, aplikacji i ręczne (zamknięte zlecenia aplikacji są w zakładce Dziennik)`,
      html: rows.length ? `<table data-k="acc-open"><thead><tr><th>czas</th><th>para</th><th>kier.</th><th>jedn.</th><th>wejście</th><th>SL</th><th>TP</th><th>teraz</th><th>wynik USD</th><th>trwa</th><th>kto</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table>` : '',
      tiles: tile('Otwarte', open.length) + tile('Wynik otwartych', open.length ? `<span class="${sum >= 0 ? 'u' : 'd'}">${money(sum, 'USD')}</span>` : '–', 'niezrealizowany wynik z prowizją i swapem (wszystkie otwarte pozycje konta)'),
      empty: 'Brak otwartych pozycji na tym koncie. Zamknięte znajdziesz w zakładce Dziennik.' };
  }
  function journal() {
    const E = (JOURNAL.data || JOURNAL.load()).entries.slice(0, 150), live = SIM.mode === 'live', R = riskUsd();
    const AC = conn() ? (W.closed || []) : [], ccy = conn() ? W.ccy : '';
    const crow = AC.map(c => `<tr><td>${hm(c.t)}</td><td>${UI.esc(c.sym)}</td>${sd(c.side)}<td>${c.units ? (+c.units).toLocaleString('pl-PL') : '–'}</td><td>${fpx(c.sym, c.entry)}</td><td>${fpx(c.sym, c.exit)}</td><td class="${c.pips > 0 ? 'u' : 'd'}">${c.pips == null ? '–' : UI.pips(c.pips)}</td><td class="${c.pnl >= 0 ? 'u' : 'd'}">${money(usd(c.pnl, ccy), 'USD')}</td><td>${c.openT ? dur(c.openT, c.t) : '–'}</td><td class="m">${UI.esc(c.by || 'aplikacja')}</td><td class="m" title="${c.strat ? 'strategia, przy której automat otworzył pozycję' : 'brak: zlecenie ręczne albo otwarte przed zapisem strategii w komentarzu'}">${c.strat ? UI.esc(c.strat) : '–'}</td></tr>`);
    const accHtml = crow.length ? `<div class="sh">Zamknięte na koncie ${W.account.isLive ? '<b class="d">LIVE</b>' : '<b style="color:var(--warn)">DEMO</b>'} ${UI.esc(String(W.account.login))} · prawdziwe pieniądze konta (historia z cTradera: aplikacja, serwer VPS i ręczne), wynik w USD z prowizją i swapem</div><table data-k="acc-closed"><thead><tr><th>zamknięta</th><th>para</th><th>kier.</th><th>jedn.</th><th>wejście</th><th>wyjście</th><th>pips</th><th>wynik USD</th><th>trwało</th><th>kto</th><th>strategia</th></tr></thead><tbody>${crow.join('')}</tbody></table>` : '';
    const rows = E.map(e => { const a = SIM.asset(e.sym), px = e.st === 'open' && live && a ? (e.side === 'BUY' ? a.bid : a.ask) : null, cur = px ? JOURNAL.net(e, px) : null;
      return `<tr><td>${hm(e.t)}</td><td><span style="color:${C.asset[e.sym] || 'inherit'}">${e.sym}</span> <span class="m">${UI.esc(STRAT.get(e.strat || 'grid').short)}</span></td>${sd(e.side)}<td>${e.slPips} / ${e.tpPips}</td><td>${fpx(e.sym, e.px)}</td><td>${fpx(e.sym, e.sl)}</td><td>${fpx(e.sym, e.tp)}</td>`
        + `<td class="${e.st === 'open' ? 'o' : ''}">${e.st === 'open' ? (px ? fpx(e.sym, px) : '–') : fpx(e.sym, e.exitPx)}</td><td class="${e.st === 'open' ? 'o' : e.pips > 0 ? 'u' : 'd'}">${e.st === 'open' ? 'otwarta' + (cur != null ? ' ' + money(jUsd(e, cur, R)) : '') : e.st + ' ' + money(jUsd(e, e.pips, R))}</td><td class="m">${e.st === 'open' ? (cur != null ? UI.pips(cur) : '–') : UI.pips(e.pips)}</td><td>${dur(e.t, e.exitT)}</td></tr>`; });
    const jnHtml = rows.length ? `${accHtml ? '<div class="sh">Próbne transakcje (bez pieniędzy)</div>' : ''}<table data-k="journal"><thead><tr><th>czas</th><th>para · strategia</th><th>kier.</th><th>SL / TP pips</th><th>wejście</th><th>SL</th><th>TP</th><th>wyjście / teraz</th><th>wynik USD</th><th>pips</th><th>trwało</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : '';
    const accTiles = AC.length ? tiles(AC.filter(c => today(c.t)), (W.positions || []).filter(p => p.app).length, c => usd(c.pnl, ccy), 'USD').replace('Dziś rozliczone', 'Konto: dziś zamknięte') : '';
    return { note: `${AC.length ? 'zamknięte transakcje konta (prawdziwe) + ' : ''}próbne transakcje wszystkich strategii, wynik próbnych w USD netto (spread + prowizja) przy ryzyku ${String(riskPct()).replace('.', ',')}% z ${R.real ? 'salda konta' : 'założonych 10 000 USD'} na transakcję · ${live ? '<span class="u">prawdziwe ceny</span>' : '<span style="color:var(--warn)">symulacja nie trafia do dziennika</span>'}`,
      html: accHtml + jnHtml,
      tiles: accTiles || tiles(E.filter(e => e.st !== 'open' && today(e.exitT)), E.filter(e => e.st === 'open').length, e => jUsd(e, e.pips, R), 'USD'), empty: 'Dziennik jest pusty. Każdy niewyciszony sygnał na prawdziwych cenach trafi tu jako próbna transakcja, a zamknięte zlecenia konta pojawią się tu po zamknięciu.' };
  }
  // ===== szerokość kolumn (prośba użytkownika 18.12.2026, jak w Kwotowaniach) =====
  // przeciągnij krawędź nagłówka; dwuklik na krawędzi = szerokość automatyczna. Osobno dla każdej tabeli, zapis w localStorage.
  // Tabela jest przerysowywana co 2 s, więc szerokości nakładamy po każdym przerysowaniu, a podczas przeciągania przerysowanie czeka.
  const COLS_KEY = k => 'sgfx-tasma-kolumny-' + k, MIN_W = 28;
  function resizable(table) {
    const key = COLS_KEY(table.dataset.k), ths = [...table.querySelectorAll('thead th')];
    const cg = document.createElement('colgroup'), cols = ths.map(() => cg.appendChild(document.createElement('col')));
    table.insertBefore(cg, table.firstChild);
    const apply = ws => { ws.forEach((w, i) => cols[i].style.width = w + 'px'); table.style.width = ws.reduce((x, y) => x + y, 0) + 'px'; table.classList.add('fix'); };
    const reset = () => { cols.forEach(c => c.style.width = ''); table.style.width = ''; table.classList.remove('fix'); try { localStorage.removeItem(key); } catch (e) {} };
    try { const ws = JSON.parse(localStorage.getItem(key) || 'null'); if (Array.isArray(ws) && ws.length === ths.length && ws.every(w => w >= MIN_W)) apply(ws); } catch (e) {}
    ths.forEach((th, i) => {
      const h = th.appendChild(document.createElement('span')); h.className = 'rz'; h.title = 'przeciągnij, aby zmienić szerokość · dwuklik = automatycznie';
      h.addEventListener('click', e => e.stopPropagation());
      h.addEventListener('dblclick', e => { e.preventDefault(); e.stopPropagation(); reset(); });
      h.addEventListener('pointerdown', e => {
        if (e.button !== 0) return; e.preventDefault(); e.stopPropagation();
        const ws = ths.map(t => Math.round(t.getBoundingClientRect().width)), x0 = e.clientX, w0 = ws[i];
        apply(ws); h.classList.add('on'); h.setPointerCapture(e.pointerId); sizing = true;
        const mv = ev => { ws[i] = Math.max(MIN_W, Math.round(w0 + ev.clientX - x0)); apply(ws); };
        const up = () => { h.classList.remove('on'); h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
          sizing = false; need = true; try { localStorage.setItem(key, JSON.stringify(ws)); } catch (err) {} };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
      });
    });
  }
  function render() {
    if (auto) src = conn() && (W.positions || []).length ? 'acc' : 'jn';
    el.seg.forEach(b => b.classList.toggle('on', b.dataset.s === src));
    const r = src === 'acc' ? account() : journal();
    el.note.innerHTML = r.note; el.ls.innerHTML = r.html || `<div class="e">${r.empty || ''}</div>`; el.tiles.innerHTML = r.tiles; el.tiles.hidden = !r.tiles;
    el.ls.querySelectorAll('table[data-k]').forEach(resizable);
  }
  Panels.register('tape', {
    init(body) {
      root = document.createElement('div'); root.className = 'tpe';
      root.innerHTML = '<div class="hd"><span class="seg" role="group" aria-label="Źródło transakcji"><button data-s="acc" title="Prawdziwe zlecenia aplikacji na koncie cTrader">Konto</button><button data-s="jn" title="Próbne transakcje z dziennika (bez pieniędzy)">Dziennik</button></span><span class="nt"></span></div><div class="ls"></div><div class="tiles"></div>';
      body.appendChild(root);
      el = { seg: [...root.querySelectorAll('.seg button')], note: root.querySelector('.nt'), ls: root.querySelector('.ls'), tiles: root.querySelector('.tiles') };
      root.querySelector('.seg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { src = b.dataset.s; auto = false; need = true; } });
      el.ls.addEventListener('click', async e => { const b = e.target.closest('button.x'); if (!b || !window.fx) return; const id = b.dataset.id; if (closing.has(id)) return;
        closing.add(id); need = true; let r = null; try { r = await window.fx.cmd('close-position', { id: isNaN(+id) ? id : +id }); } catch (err) { r = { error: err && err.message }; }
        closing.delete(id); need = true; }); // anulowane albo błąd: komunikat w pasku u góry; po sukcesie wiersz znika z listą pozycji
      SIM.on('wallet', w => { W = w; need = true; });
      const prev = JOURNAL.onchange; JOURNAL.onchange = j => { need = true; prev && prev(j); };
      W = SIM.W || null; render();
    },
    frame(now) { if (sizing) return; if (need || now - last > 2000) { need = false; last = now; const sc = el.ls.scrollTop; render(); el.ls.scrollTop = sc; } }
  });
}
