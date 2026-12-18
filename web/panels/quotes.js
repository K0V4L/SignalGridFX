/* Panel: Kwotowania — szerokość kolumn zmieniana przeciąganiem krawędzi nagłówka (zapamiętana); w tabeli same symbole, bez opisów (opis w podpowiedzi).
   8 par: bid / ask, spread w pipsach, zmiana od otwarcia dnia, ocena −1…+1, trend H4, stan.
   Stan (prośba użytkownika 16.12.2026): werdykt sieci decyzyjnej w profilu aktywnej strategii (VERD.by, liczony co sekundę):
   decyzja (ALERT / POMIŃ / BLOKADA), kierunek i werdykt 0–100; OBSERWUJ bez etykiety, ALERT zamiast informacji o pozycji,
   w Price Action przy ALERCIE także setup A+ albo B.
   Pierwszeństwo mają: rynek zamknięty i wyciszenie przed danymi makro. Wcześniej był tu podgląd oceny Swing H4 z M15 (próg ±0,38).
   Przycisk KUP / SPRZEDAJ (od 18.12.2026 tylko przy ALERCIE ≥ 70 pkt; setup B 70–84 = wyłącznie ręcznie, automat otwiera tylko A+ ≥ 85): otwiera pozycję z SL/TP wg profilu aktywnej strategii
   (VERD.manual → fx.cmd('manual-trade'); okienko potwierdzenia, chyba że włączono „bez potwierdzenia” na demo). Przy pozycji w tę samą
   stronę „＋” dobiera nową; przy przeciwnej proces główny pyta: otworzyć nową czy zamknąć część (50% / całość) otwartej (17.12.2026).
   Kliknięcie w napis ALERT (18.12.2026) = to samo co przycisk: ręczne otwarcie wg zasad; gdy automat (serwer / aplikacja) już otworzył pozycję w tym kierunku — napis „otwarte: serwer” i brak przycisków.
   Kliknięcie wiersza wybiera parę dla wykresu i panelu oceny. Przeciągnięcie wiersza w górę / w dół zmienia kolejność par (zapamiętana, 18.12.2026).
   ＋ instrumenty (prośba użytkownika 16.12.2026): wybór instrumentów dodatkowych (inne pary walutowe, ropa WTI/Brent, gaz, srebro, indeksy)
   z katalogu FX.EXTRA. Działają tylko w strategiach Swing H4, Scalping M1, Price Action i Daytrading; w pozostałych wiersz pokazuje „tylko Swing / M1 / PA / DT”.
   Zapis: w aplikacji fx.cmd('set-extras') → proces główny łączy się ponownie z cTraderem i przeładowuje stronę; poza aplikacją localStorage. */
{
  let root, rows = {}, last = 0;
  UI.css('qt-css', `
.qt{position:absolute;inset:0;overflow:auto;font:11.5px/1.3 var(--mono);scrollbar-width:thin}
.qt table{width:100%;border-collapse:collapse}
.qt th{position:sticky;top:0;background:#0c1019;color:var(--dim);font-weight:400;text-align:right;padding:6px 8px;font-size:10.5px;z-index:1}
.qt th:first-child,.qt td:first-child{text-align:left}
.qt td{padding:6px 8px;border-top:1px solid #141b29;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.qt tr{cursor:pointer}.qt tr.drag td{background:#8f7bff22}.qt tr.drag{opacity:.85}.qt tbody.dg tr{cursor:grabbing}.qt tbody{user-select:none}.qt tr:hover td{background:#ffffff06}.qt tr.f td{background:#8f7bff14}
.qt .sym{font-weight:700;display:flex;gap:6px;align-items:center}.qt .sym i{width:7px;height:7px;border-radius:50%}
.qt .bar{display:inline-block;width:58px;height:8px;border-radius:4px;background:#141b29;position:relative;vertical-align:middle}
.qt .bar b{position:absolute;top:0;bottom:0;border-radius:4px}.qt .bar s{position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#3a4660}
.qt .qb{font:inherit;font-size:10.5px;padding:2px 7px;border-radius:5px;border:1px solid currentColor;background:transparent;cursor:pointer;color:inherit}.qt .qb:hover{background:#ffffff10}.qt .qb.qal{border-color:transparent;padding:2px 3px;text-decoration:underline dotted}.qt .qb:disabled{opacity:.5;cursor:default}.qt .qb.x{color:var(--warn)}
.qtb{position:absolute;left:0;right:0;top:0;height:28px;display:flex;align-items:center;gap:8px;padding:0 8px;font:11px var(--mono);color:var(--dim);border-bottom:1px solid #141b29}
.qtb button{margin-left:auto;font:600 11px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 9px;cursor:pointer}.qtb button:hover{border-color:var(--acc)}
.qtb button:focus-visible,.qpk button:focus-visible,.qpk input:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.qt.wt{top:28px}
.qt th{user-select:none}.qt table.fix{table-layout:fixed}.qt table.fix td,.qt table.fix th{overflow:hidden;text-overflow:ellipsis}
.qt .rz{position:absolute;top:0;bottom:0;right:-3px;width:7px;cursor:col-resize;z-index:2}.qt .rz:hover,.qt .rz.on{background:linear-gradient(90deg,transparent 3px,var(--acc) 3px,var(--acc) 4px,transparent 4px)}
.qpk-bg{position:fixed;inset:0;z-index:200;background:#000a;display:flex;align-items:center;justify-content:center;padding:20px}.qpk-bg[hidden]{display:none}
.qpk{position:relative;width:min(640px,100%);max-height:min(720px,calc(100vh - 40px));border:1px solid var(--line);border-radius:12px;box-shadow:0 18px 50px #000a;background:#0c1019;overflow:auto;padding:12px 14px 0;font:11.5px/1.35 var(--mono);display:grid;gap:10px;align-content:start}
.qpk[hidden]{display:none}
.qpk h4{margin:0;font:700 12px var(--sans);color:var(--ink);display:flex;gap:8px;align-items:baseline}.qpk h4 small{color:var(--dim);font:400 10.5px var(--mono)}
.qpk .g{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:4px 10px}
.qpk label{display:flex;gap:6px;align-items:center;cursor:pointer;color:var(--ink);min-height:22px}.qpk label i{width:7px;height:7px;border-radius:50%;flex:none}.qpk label small{color:var(--dim)}
.qpk label.miss{color:var(--warn)}
.qpk p{margin:0;color:var(--dim);font-size:10.5px}
.qpk .qx-bt{position:sticky;bottom:0;display:flex;gap:8px;flex-wrap:wrap;align-items:center;background:#0c1019;border-top:1px solid var(--line);margin:0 -14px;padding:10px 14px}.qpk .qx-bt button{font:600 11.5px var(--mono);border-radius:6px;padding:5px 12px;cursor:pointer;border:1px solid var(--line);background:#111827;color:var(--ink);min-height:28px}
.qpk .qx-bt .qx-ok{background:var(--acc);border-color:var(--acc);color:#07090f}.qpk .qx-bt .qx-ln{background:none;border:0;color:var(--dim);padding:5px 4px}
.qmn{position:fixed;z-index:210;min-width:170px;background:#0e1320;border:1px solid var(--line);border-radius:8px;padding:4px;box-shadow:0 12px 34px #000a}.qmn[hidden]{display:none}
.qmn button{display:block;width:100%;text-align:left;font:600 12px var(--mono);color:var(--sell);background:none;border:0;border-radius:6px;padding:7px 10px;cursor:pointer}.qmn button:hover,.qmn button:focus-visible{background:#ff5d7318;outline:none}.qmn button:disabled{color:var(--dim);cursor:default;background:none}
.qt .u{color:var(--buy)}.qt .d{color:var(--sell)}.qt .w{color:var(--warn)}.qt .m{color:var(--dim)}`);
  // werdykt sieci decyzyjnej aktywnej strategii
  function netState(sym) {
    const o = typeof VERD !== 'undefined' && VERD.by ? VERD.by[sym] : null;
    if (o && o.offProfile) return [`<span class="m" title="${UI.esc(o.reason || '')}">tylko Swing / M1 / PA / DT</span>`, ''];
    if (!o || !o.agents) return ['<span class="m">czeka</span>', ''];
    const up = o.dir > 0, side = up ? '▲ KUP' : '▼ SPRZ.', dec = o.decision, tip = UI.esc(`Sieć decyzyjna · ${VERD.profile().name}: ${dec === 'OBSERWUJ' ? '' : dec + ' '}${o.verdict} · ${up ? 'KUP' : 'SPRZEDAJ'} — ${o.reason || ''}`);
    const pos = posOf(sym), want = up ? 'BUY' : 'SELL', pl = s => s === 'BUY' ? 'KUP' : 'SPRZEDAJ';
    const btn = (cls, txt, t) => `<button class="qb ${cls}" data-sym="${sym}" title="${t}"${busy[sym] ? ' disabled' : ''}>${txt}</button>`;
    // prośba użytkownika 18.12.2026: jeśli automat (serwer albo aplikacja) już otworzył pozycję w kierunku ALERTU, nic nie podsuwamy;
    // w przeciwnym razie kliknięcie w napis ALERT otwiera pozycję ręcznie wg zasad strategii (klasa A+/B → ryzyko, SL/TP z sygnału) — to samo co przycisk
    const autoPos = ((SIM.W && SIM.W.connected && SIM.W.positions) || []).find(p => p.sym === sym && p.side === want && (p.by === 'serwer' || p.by === 'aplikacja'));
    if (dec === 'ALERT' && autoPos) return [`<span class="${up ? 'u' : 'd'}" title="${tip}"><b>ALERT</b> ${o.verdict}${o.grade ? ' ' + o.grade : ''}</span> <span class="m" title="Pozycję ${pl(want)} ${sym} otworzył automat (${UI.esc(autoPos.by)}).">· otwarte: ${UI.esc(autoPos.by)}</span>`, ''];
    let act = '';
    if (dec === 'ALERT') { // przyciski tylko przy ALERCIE (od 70 pkt); setup B (70–84) otwiera się wyłącznie stąd, automat go pomija (decyzja użytkownika 18.12.2026)
      // przy otwartej pozycji też wolno: ta sama strona = dobranie (osobna pozycja), przeciwna = pytanie w okienku: nowa czy zamknąć część (prośba użytkownika 17.12.2026)
      if (pos && pos.side !== want) act = btn(up ? 'u' : 'd', `${up ? '▲ KUP' : '▼ SPRZEDAJ'}`, UI.esc(`Na ${sym} jest pozycja ${pl(pos.side)}: zapytam, czy otworzyć nową ${pl(want)}, czy zamknąć część otwartej.`));
      else if (pos) act = btn(up ? 'u' : 'd', `＋ ${up ? 'KUP' : 'SPRZEDAJ'}`, UI.esc(`Dobierz ${pl(want)} ${sym}: nowa pozycja obok otwartej, SL/TP wg strategii.`));
      else act = btn(up ? 'u' : 'd', `${up ? '▲ KUP' : '▼ SPRZEDAJ'}`, UI.esc(`Kliknij, aby otworzyć ${pl(want)} ${sym} z SL/TP wg strategii.`));
    }
    if (dec === 'ALERT') return [`<button class="qb qal ${up ? 'u' : 'd'}" data-sym="${sym}" title="${tip} · kliknij, aby otworzyć ${pl(want)} ${sym} ręcznie wg zasad strategii (${o.grade === 'B' ? 'setup B: połowa ryzyka' : o.grade === 'A+' ? 'setup A+: pełne ryzyko' : 'SL/TP z sygnału'})"${busy[sym] ? ' disabled' : ''}><b>ALERT</b> ${o.verdict}${o.grade ? ' ' + o.grade : ''}</button> `, act];
    if (dec === 'OBSERWUJ') return ['', ''];
    if (dec === 'BLOKADA') return [`<span class="w" title="${tip}">blokada</span>`, ''];
    return [`<span class="m" title="${tip}">pomiń ${o.verdict}</span>`, ''];
  }
  const busy = {};
  const posOf = sym => ((SIM.W && SIM.W.connected && SIM.W.positions) || []).find(p => p.sym === sym) || null;
  async function act(sym) {
    const say = (k, t) => window.SG_UPD ? SG_UPD(k, t, k === 'err' ? 10000 : 6000) : alert(t);
    if (!window.fx) return say('err', 'Zlecenia z Kwotowań działają tylko w aplikacji macOS po zalogowaniu do cTradera.');
    if (SIM.mode !== 'live') return say('err', 'Teraz działa symulacja — zlecenia tylko na prawdziwych cenach z cTradera.');
    const o = VERD.by[sym]; if (!o) return;
    const want = o.dir > 0 ? 'BUY' : 'SELL', pos = posOf(sym);
    busy[sym] = true; render();
    try {
      const m = VERD.manual(sym); if (m.error) return say('err', m.error);
      const r = await window.fx.cmd('manual-trade', m.sig) || {};
      if (r.ok && r.closed) say('ok', `${sym}: zamknięto ${r.closed}`);
      else if (r.ok) say('ok', `${sym}: ${want === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${r.pos ? r.pos.units + ' jedn. @ ' + r.pos.price + ' · SL ' + r.pos.sl + ' · TP ' + r.pos.tp : ''}`);
      else say('err', `${sym}: zlecenie nie zostało złożone — ${r.skip || r.error || 'brak odpowiedzi'}${r.skip === 'handel wyłączony' ? ' (włącz: menu Handel → Handel włączony)' : ''}`);
    } catch (e) { say('err', `${sym}: ${e && e.message || e}`); }
    finally { busy[sym] = false; render(); }
  }
  function render() {
    for (const a of SIM.assets) {
      const r = rows[a.sym], pip = a.cost.pip || a.pip, ch = (a.mid - a.dayOpen) / pip, sc = a.score, w = Math.min(1, Math.abs(sc)) * 50;
      const st = SIM.mode === 'live' && !a.open ? ['<span class="m">zamknięty</span>', ''] : a.muted ? [`<span class="w" title="${UI.esc(a.muted.title)}">wyciszony</span>`, ''] : netState(a.sym);
      r.className = UI.focus === a.sym ? 'f' : '';
      // komórki tworzone raz i aktualizowane tylko przy zmianie — przycisk w kolumnie stan nie znika pod kursorem
      const cells = [[`<span class="sym"><i style="background:${a.color}"></i>${a.sym}</span>`, '', a.extra ? `${a.label ? a.label + ' · ' : ''}instrument dodatkowy: sygnały tylko w strategiach Swing H4, Scalping M1, Price Action i Daytrading` : ''], [UI.px(a, a.bid), ''], [UI.px(a, a.ask), ''],
        [a.spread.toFixed(1).replace('.', ','), a.spread > FX.pair(a.sym).spread * 3 ? 'w' : ''], [UI.pips(ch), ch >= 0 ? 'u' : 'd'],
        [`<span class="bar"><s></s><b style="${sc >= 0 ? 'left:50%' : 'right:50%'};width:${w}%;background:${sc >= 0 ? C.buy : C.sell}"></b></span>`, '', `ocena ${sc.toFixed(2)} (próg ±${FX.CFG.threshold})`],
        [a.trend ? (a.trend.up ? '▲' : '▼') : '?', a.trend ? (a.trend.up ? 'u' : 'd') : 'm']];
      if (!r._td) { r._td = cells.map(() => r.appendChild(document.createElement('td'))); const td = r.appendChild(document.createElement('td')); r._lab = td.appendChild(document.createElement('span')); r._btn = td.appendChild(document.createElement('span')); }
      if (r._lab._h !== st[0]) { r._lab._h = st[0]; r._lab.innerHTML = st[0]; }
      if (r._btn._h !== st[1]) { r._btn._h = st[1]; r._btn.innerHTML = st[1]; }
      cells.forEach(([h, cls, title], k) => { const td = r._td[k]; if (td._h !== h) { td._h = h; td.innerHTML = h; } if (td.className !== cls) td.className = cls; if (title && td.title !== title) td.title = title; });
    }
  }
  // ===== wybór instrumentów dodatkowych =====
  // zapis listy: w aplikacji proces główny (nowe połączenie z cTraderem + przeładowanie), poza aplikacją localStorage + przeładowanie
  async function saveExtras(list) {
    if (!window.fx) { try { localStorage.setItem('sgfx-instrumenty', FX.extrasFrom(list).join(',')); } catch (err) {} location.reload(); return { ok: true }; }
    const r = await window.fx.cmd('set-extras', { list }).catch(err => ({ error: err.message }));
    if (!r || r.error) { if (window.SG_UPD) SG_UPD('err', 'Nie zapisano instrumentów: ' + ((r && r.error) || 'brak odpowiedzi'), 8000); }
    return r;
  }
  // menu pod prawym przyciskiem na nazwie instrumentu (prośba użytkownika 16.12.2026): „Usuń” dla instrumentów dodatkowych;
  // 8 par podstawowych nie da się usunąć (na nich działają wszystkie strategie)
  let menu = null;
  const hideMenu = () => { if (menu) menu.hidden = true; };
  function rowMenu(e, a) {
    e.preventDefault();
    if (!menu) { menu = document.createElement('div'); menu.className = 'qmn'; menu.setAttribute('role', 'menu'); document.body.appendChild(menu);
      addEventListener('click', e2 => { if (menu && !menu.contains(e2.target)) hideMenu(); }, true); addEventListener('keydown', e2 => { if (e2.key === 'Escape') hideMenu(); }); addEventListener('blur', hideMenu); addEventListener('scroll', hideMenu, true); }
    menu.innerHTML = a.extra
      ? `<button type="button" role="menuitem" data-rm="${UI.esc(a.sym)}">✕ Usuń ${UI.esc(a.sym)}${a.label ? ' (' + UI.esc(a.label) + ')' : ''}</button>`
      : `<button type="button" role="menuitem" disabled title="Na 8 parach podstawowych działają wszystkie strategie">Pary podstawowej nie można usunąć</button>`;
    menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight; menu.style.left = Math.min(e.clientX, innerWidth - w - 6) + 'px'; menu.style.top = Math.min(e.clientY, innerHeight - h - 6) + 'px';
    const b = menu.querySelector('button[data-rm]');
    if (b) { b.focus(); b.onclick = async () => { b.disabled = true; b.textContent = 'Usuwam…'; const r = await saveExtras((SIM.extras || []).filter(x => x !== a.sym)); if (!r || r.error) hideMenu(); }; }
  }
  const KIND = { metal: 'commodity', energy: 'commodity' };
  function picker(body) {
    const bar = document.createElement('div'); bar.className = 'qtb';
    // okno wyboru nad całą stroną (w małym panelu przycisk Zapisz bywał poza widokiem); pasek Zapisz / Anuluj zawsze widoczny na dole
    const bg = document.createElement('div'); bg.className = 'qpk-bg'; bg.hidden = true;
    const pk = document.createElement('div'); pk.className = 'qpk'; pk.setAttribute('role', 'dialog'); pk.setAttribute('aria-modal', 'true'); pk.setAttribute('aria-label', 'Instrumenty dodatkowe'); bg.appendChild(pk);
    const close = () => { bg.hidden = true; };
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    const miss = () => new Set([...(SIM.missing || []), ...((SIM.conn && SIM.conn.missing) || [])]);
    const info = () => { const n = SIM.assets.filter(a => a.extra).length, m = miss();
      bar.innerHTML = `<span>${FX.PAIRS.length} par${n ? ` + ${n} dodatkowych <span title="instrumenty dodatkowe działają tylko w strategiach Swing H4, Scalping M1, Price Action i Daytrading">(Swing H4 / M1 / PA / Daytrading)</span>` : ''}${m.size ? ` · <span class="w" title="cTrader nie ma tych symboli na tym koncie">brak u brokera: ${UI.esc([...m].join(', '))}</span>` : ''}</span><button type="button" aria-haspopup="dialog">＋ instrumenty</button>`;
      const em = body.parentElement && body.parentElement.querySelector('header em'); if (em) em.textContent = `${FX.PAIRS.length + n} instr.`;
      bar.querySelector('button').onclick = open; };
    function open() {
      const on = new Set(SIM.extras || []), m = miss();
      pk.innerHTML = `<h4>Instrumenty dodatkowe <small>tylko strategie Swing H4, Scalping M1, Price Action i Daytrading</small></h4>` +
        FX.GROUPS.map(g => { const list = FX.EXTRA.filter(p => (KIND[p.kind] || p.kind) === g.id); if (!list.length) return '';
          return `<div><h4>${UI.esc(g.name)} <small><button type="button" class="qx-all" data-all="${g.id}" style="font:inherit;background:none;border:0;color:var(--acc);cursor:pointer;padding:0">zaznacz wszystkie</button></small></h4><div class="g">` +
            list.map(p => `<label${m.has(p.sym) ? ' class="miss" title="cTrader nie ma tego symbolu na tym koncie"' : ''}><input type="checkbox" value="${UI.esc(p.sym)}" data-g="${g.id}"${on.has(p.sym) ? ' checked' : ''}><i style="background:${p.color}"></i>${UI.esc(p.sym)}${p.label ? ` <small>${UI.esc(p.label)}</small>` : ''}</label>`).join('') + '</div></div>'; }).join('') +
        `<p>Podstawowe 8 par działa jak dotąd we wszystkich strategiach. Instrumenty dodatkowe dostają sygnały, werdykt sieci i handel tylko w Swing H4, Scalping M1, Price Action i Daytrading (także z harmonogramu, gdy wybierze Swing H4). Zlecenie ręczne z panelu Handel działa na każdym. Wielkość pozycji liczona jest z ryzyka % i waluty kwotowania instrumentu (np. DAX w EUR).</p>` +
        `<p>${window.fx ? 'Po zapisaniu aplikacja połączy się ponownie z cTraderem i przeładuje widok. Otwarte pozycje zostają u brokera z SL/TP.' : 'Poza aplikacją: dane symulowane, wybór zapamiętuje przeglądarka.'}</p>` +
        `<div class="qx-bt"><button type="button" class="qx-ok">Zapisz</button><button type="button" class="qx-cn">Anuluj</button><button type="button" class="qx-ln" data-none>wyczyść</button></div>`;
      bg.hidden = false; const f = pk.querySelector('input'); if (f) f.focus();
    }
    pk.addEventListener('click', async e => {
      const t = e.target;
      if (t.dataset.all) { e.preventDefault(); const bs = [...pk.querySelectorAll(`input[data-g="${t.dataset.all}"]`)], all = bs.every(b => b.checked); bs.forEach(b => b.checked = !all); return; }
      if (t.hasAttribute('data-none')) { pk.querySelectorAll('input').forEach(b => b.checked = false); return; }
      if (t.classList.contains('qx-cn')) { close(); return; }
      if (t.classList.contains('qx-ok')) {
        const list = [...pk.querySelectorAll('input:checked')].map(b => b.value);
        t.disabled = true; t.textContent = 'Zapisuję…'; const r = await saveExtras(list);
        if (r && r.same) close(); else if (!r || r.error) { t.disabled = false; t.textContent = 'Zapisz'; }
      }
    });
    pk.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    body.appendChild(bar); document.body.appendChild(bg); info();
    SIM.on('instruments', info); SIM.on('status', info);
  }
  // ===== szerokość kolumn (prośba użytkownika 16.12.2026) =====
  // przeciągnij krawędź nagłówka; dwuklik na krawędzi = szerokość automatyczna dla wszystkich kolumn. Zapis w localStorage.
  const COLS_KEY = 'sgfx-kwotowania-kolumny', MIN_W = 28;
  function resizable(table) {
    const ths = [...table.querySelectorAll('thead th')];
    const cg = document.createElement('colgroup'), cols = ths.map(() => cg.appendChild(document.createElement('col')));
    table.insertBefore(cg, table.firstChild);
    const apply = ws => { ws.forEach((w, i) => cols[i].style.width = w + 'px'); table.style.width = ws.reduce((x, y) => x + y, 0) + 'px'; table.classList.add('fix'); };
    const reset = () => { cols.forEach(c => c.style.width = ''); table.style.width = ''; table.classList.remove('fix'); try { localStorage.removeItem(COLS_KEY); } catch (e) {} };
    try { const ws = JSON.parse(localStorage.getItem(COLS_KEY) || 'null'); if (Array.isArray(ws) && ws.length === ths.length && ws.every(w => w >= MIN_W)) apply(ws); } catch (e) {}
    ths.forEach((th, i) => {
      const h = th.appendChild(document.createElement('span')); h.className = 'rz'; h.title = 'przeciągnij, aby zmienić szerokość · dwuklik = automatycznie';
      h.addEventListener('click', e => e.stopPropagation());
      h.addEventListener('dblclick', e => { e.preventDefault(); e.stopPropagation(); reset(); });
      h.addEventListener('pointerdown', e => {
        if (e.button !== 0) return; e.preventDefault(); e.stopPropagation();
        const ws = ths.map(t => t.getBoundingClientRect().width), x0 = e.clientX, w0 = ws[i];
        apply(ws); h.classList.add('on'); h.setPointerCapture(e.pointerId);
        const mv = ev => { ws[i] = Math.max(MIN_W, Math.round(w0 + ev.clientX - x0)); apply(ws); };
        const up = () => { h.classList.remove('on'); h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
          try { localStorage.setItem(COLS_KEY, JSON.stringify(ws)); } catch (err) {} };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
      });
    });
  }
  // ===== kolejność par (prośba użytkownika 18.12.2026) =====
  // przeciągnij wiersz w górę / w dół (od ~5 px ruchu; zwykłe kliknięcie dalej wybiera parę). Przy krawędzi listy panel sam się przewija.
  // Kolejność zapamiętana w localStorage; nowe instrumenty trafiają na koniec. Dwuklik nagłówka „para” = kolejność domyślna.
  const ORDER_KEY = 'sgfx-kwotowania-kolejnosc';
  function sortRows(tb) {
    let ord = []; try { ord = JSON.parse(localStorage.getItem(ORDER_KEY) || '[]'); } catch (e) {}
    if (!Array.isArray(ord)) ord = [];
    const syms = SIM.assets.map(a => a.sym), pos = s => { const i = ord.indexOf(s); return i < 0 ? ord.length + syms.indexOf(s) : i; };
    syms.slice().sort((x, y) => pos(x) - pos(y)).forEach(s => tb.appendChild(rows[s]));
  }
  function saveOrder(tb) { try { localStorage.setItem(ORDER_KEY, JSON.stringify([...tb.children].map(r => r.dataset.sym))); } catch (e) {} }
  let dragged = false;
  function draggable(tb) {
    tb.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('.qb')) return;
      const r = e.target.closest('tr'); if (!r || r.parentElement !== tb) return;
      const y0 = e.clientY; let on = false, raf = 0, lastY = y0;
      const place = () => {
        for (const o of tb.children) { if (o === r) continue; const b = o.getBoundingClientRect();
          if (lastY < b.top + b.height / 2) { if (o.previousElementSibling !== r) tb.insertBefore(r, o); return; } }
        if (tb.lastElementChild !== r) tb.appendChild(r);
      };
      const scroll = () => { // przewijanie przy krawędzi panelu podczas przeciągania
        const b = root.getBoundingClientRect(), top = b.top + 28, m = 26;
        const v = lastY < top + m ? -Math.ceil((top + m - lastY) / 3) : lastY > b.bottom - m ? Math.ceil((lastY - b.bottom + m) / 3) : 0;
        if (v) { root.scrollTop += v; place(); } raf = requestAnimationFrame(scroll);
      };
      const mv = ev => { lastY = ev.clientY;
        if (!on) { if (Math.abs(lastY - y0) < 5) return; on = true; r.classList.add('drag'); tb.classList.add('dg'); try { tb.setPointerCapture(e.pointerId); } catch (err) {} raf = requestAnimationFrame(scroll); }
        ev.preventDefault(); place(); };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
        if (!on) return; cancelAnimationFrame(raf); r.classList.remove('drag'); tb.classList.remove('dg'); saveOrder(tb);
        dragged = true; setTimeout(() => dragged = false, 0); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    });
  }
  Panels.register('quotes', {
    init(body) {
      picker(body);
      root = document.createElement('div'); root.className = 'qt wt';
      root.innerHTML = '<table><thead><tr><th>para</th><th>bid</th><th>ask</th><th title="spread w pipsach">spread</th><th title="zmiana od otwarcia dnia, w pipsach">dzień</th><th>ocena</th><th title="trend H4: EMA20 vs EMA50">H4</th><th title="werdykt sieci decyzyjnej aktywnej strategii: decyzja, kierunek, werdykt 0–100">stan (sieć)</th></tr></thead><tbody></tbody></table>';
      const tb = root.querySelector('tbody'); resizable(root.querySelector('table'));
      for (const a of SIM.assets) { const r = document.createElement('tr'); r.dataset.sym = a.sym; r.title = 'przeciągnij w górę / w dół, aby zmienić kolejność'; r.addEventListener('click', e => { if (dragged) return; const b = e.target.closest('.qb'); if (b) { e.stopPropagation(); if (!b.disabled) act(a.sym); return; } UI.setFocus(a.sym); }); r.addEventListener('contextmenu', e => rowMenu(e, a)); tb.appendChild(r); rows[a.sym] = r; }
      sortRows(tb); draggable(tb);
      const th0 = root.querySelector('thead th'); th0.title = 'dwuklik = domyślna kolejność par'; th0.addEventListener('dblclick', e => { if (e.target.closest('.rz')) return; try { localStorage.removeItem(ORDER_KEY); } catch (err) {} sortRows(tb); });
      body.appendChild(root); render(); UI.onFocus(render);
    },
    frame(now) { if (now - last > 400) { last = now; render(); } }
  });
}
