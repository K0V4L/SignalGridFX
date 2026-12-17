/* Panel transakcyjny (prośba użytkownika 17.12.2026: wyodrębniony z okienka „⇅ Handel” na belce jako osobny panel układu).
   Ręczne otwarcie pozycji rynkowej (od 16.12.2026).
   Para (domyślnie wybrana na wykresie), kierunek KUP po ask / SPRZEDAJ po bid, SL i TP w pipsach — podpowiedź wg profilu
   aktywnej strategii (VERD.levels), można zmienić. Wielkość pozycji liczy proces główny z ryzyka % w ustawieniach handlu,
   limitów i dźwigni; okienko potwierdzenia, chyba że włączono „bez potwierdzenia” na demo (fx.cmd('manual-trade') → trader.onSignal, src 'manual', via 'ticket').
   Otwarta pozycja na parze nie blokuje: ta sama strona = dobranie (osobna pozycja), przeciwna = proces główny pyta: nowa czy zamknąć część.
   Pod przyciskiem lista otwartych pozycji wybranej pary z ✕ (zamknięcie jak na wykresie). ⌥⌘O otwiera panel, jeśli był zamknięty.
   Bez wyjścia po czasie; trailing stop wg ustawień (ATR z podpowiedzi). Działa tylko w aplikacji, na prawdziwych cenach z cTradera. */
{
  UI.css('tk-css', `
.tk{position:absolute;inset:0;overflow:auto;padding:10px 12px;display:grid;gap:9px;align-content:start;font:12px/1.35 var(--mono)}
.tk h3{margin:0;font:700 14px var(--sans);display:flex;align-items:center;gap:8px}.tk h3 small{margin-left:auto;color:var(--dim);font:400 11px var(--mono)}
.tk select,.tk input{font:600 13px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:8px;padding:7px 9px;min-height:34px;width:100%}
.tk select:focus-visible,.tk input:focus-visible,.tk button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.tk .sd{display:grid;grid-template-columns:1fr auto 1fr;gap:6px;align-items:stretch}
.tk .sd button{font:700 12px var(--mono);border-radius:8px;padding:7px 6px;cursor:pointer;background:#111827;border:1px solid var(--line);color:var(--ink);display:grid;gap:2px}
.tk .sd button b{font-size:14px}.tk .sd .s{color:var(--sell)}.tk .sd .b{color:var(--buy)}
.tk .sd .s.on{background:#ff5d7322;border-color:var(--sell)}.tk .sd .b.on{background:#37e2a622;border-color:var(--buy)}
.tk .sd i{font-style:normal;color:var(--dim);font-size:11px;align-self:center;text-align:center}
.tk .row{display:grid;grid-template-columns:1fr 1fr;gap:8px}.tk label{display:grid;gap:3px;color:var(--dim);font-size:11px}
.tk .lv{color:var(--dim);font-size:11px;display:flex;flex-wrap:wrap;gap:4px 12px}.tk .lv b{color:var(--ink);font-weight:600}
.tk .def{background:none;border:0;color:var(--acc);font:11px var(--mono);cursor:pointer;padding:0;text-align:left}
.tk .msg{font-size:11px;color:var(--warn);min-height:14px}.tk .msg.ok{color:var(--dim)}
.tk .go{font:700 13px var(--mono);border-radius:8px;padding:9px;min-height:38px;cursor:pointer;border:0;color:#07090f;background:var(--acc)}
.tk .go.b{background:var(--buy)}.tk .go.s{background:var(--sell)}.tk .go:disabled{opacity:.45;cursor:default}
.tk .nt{color:var(--dim);font-size:10.5px;margin:0}
.tk .ps{display:grid;gap:4px}.tk .ps div{display:flex;gap:8px;align-items:center;border-top:1px solid #141b29;padding-top:4px;font-size:11px}.tk .ps .u{color:var(--buy)}.tk .ps .d{color:var(--sell)}.tk .ps .m{color:var(--dim)}
.tk .ps button{margin-left:auto;background:none;border:1px solid var(--line);border-radius:6px;color:var(--sell);font:600 11px var(--mono);padding:2px 8px;cursor:pointer}`);
  let pop, tick = () => {}, lastFocus = null;
  function build(body) {
  pop = document.createElement('div'); pop.className = 'tk'; pop.setAttribute('aria-label', 'Panel transakcyjny');
  pop.innerHTML = `<h3>Otwórz pozycję <small id="tkacc"></small></h3>
<label>Para <select id="tksym"></select></label>
<div class="sd"><button type="button" class="s" data-side="SELL">SPRZEDAJ<b id="tkbid">—</b></button><i id="tksp">—</i><button type="button" class="b" data-side="BUY">KUP<b id="tkask">—</b></button></div>
<div class="row"><label>SL (pips) <input id="tksl" type="number" min="0.1" step="0.1" inputmode="decimal"></label><label>TP (pips) <input id="tktp" type="number" min="0.1" step="0.1" inputmode="decimal"></label></div>
<button type="button" class="def" id="tkdef">↺ SL/TP wg strategii</button>
<div class="lv" id="tklv"></div>
<div class="msg" id="tkmsg"></div>
<button type="button" class="go" id="tkgo" disabled>Wybierz kierunek</button>
<div class="ps" id="tkps"></div>
<p class="nt">Wielkość pozycji z ryzyka w ustawieniach handlu (⌥⌘T). Przed zleceniem okienko potwierdzenia (bez niego tylko na demo, gdy włączysz to w ⌥⌘T). To nie jest porada inwestycyjna.</p>`;
  body.appendChild(pop);
  const $ = id => pop.querySelector('#' + id), sel = $('tksym'), slI = $('tksl'), tpI = $('tktp'), go = $('tkgo'), msg = $('tkmsg');
  let side = null, sym = null, touched = false, busy = false, t = null;
  const pl = s => s === 'BUY' ? 'KUP' : 'SPRZEDAJ', num = x => Number(String(x).replace(',', '.'));
  const fmt1 = x => x.toFixed(1).replace('.', ',');
  function fill() { // podpowiedź SL/TP wg strategii (nie nadpisuje zmian użytkownika, dopóki nie kliknie ↺)
    const L = VERD.levels(sym, side || 'BUY'); if (!L) { if (!touched) { slI.value = ''; tpI.value = ''; } return; }
    slI.value = L.slPips.toFixed(1); tpI.value = L.tpPips.toFixed(1); touched = false;
    $('tkdef').textContent = `↺ SL/TP wg strategii (${L.from})`;
  }
  function setSym(s) { sym = s; sel.value = s; touched = false; fill(); upd(); }
  function why() { // powód, dla którego nie można złożyć zlecenia (albo '')
    const T = window.SG_TRADE_ST || {}, a = SIM.asset(sym);
    if (!window.fx) return 'Zlecenia działają tylko w aplikacji macOS po zalogowaniu do cTradera.';
    if (SIM.mode !== 'live') return 'Teraz działa symulacja — zlecenia tylko na prawdziwych cenach z cTradera.';
    if (T.halted) return 'Dzienny limit straty — blokada do północy.';
    if (!a || !a.open) return `${sym}: rynek zamknięty.`;
    if (a.muted) return `${sym}: wyciszony (${a.muted.title}).`;
    if (T.enabled && T.open >= T.maxOpen) return `Otwartych pozycji ${T.open}/${T.maxOpen} — zamknij którąś.`;
    return '';
  }
  const posAt = () => ((SIM.W && SIM.W.connected && SIM.W.positions) || []).filter(x => x.sym === sym);
  let psKey = '';
  function plist(a) { // otwarte pozycje wybranej pary
    const P = posAt(), k = P.map(p => p.id + ':' + p.units + ':' + (p.pnl != null ? p.pnl.toFixed(2) : '')).join('|') + side;
    if (k === psKey) return; psKey = k;
    const opp = side && P.some(p => p.side !== side), same = side && P.some(p => p.side === side);
    $('tkps').innerHTML = !P.length ? '' : `<span class="m">Otwarte na ${sym}${opp ? ` · ${pl(side)} zapyta: nowa pozycja czy zamknąć część przeciwnej` : same ? ` · ${pl(side)} dobierze osobną pozycję` : ''}</span>`
      + P.map(p => `<div><b class="${p.side === 'BUY' ? 'u' : 'd'}">${pl(p.side)}</b> ${Math.round(p.units).toLocaleString('pl-PL')} @ ${UI.px(a, p.price)}${p.pnl != null ? ` <span class="${p.pnl >= 0 ? 'u' : 'd'}">${p.pnl >= 0 ? '+' : '−'}${Math.abs(p.pnl).toFixed(2)}</span>` : ''} <span class="m">${UI.esc(p.by || '')}</span><button type="button" data-close="${p.id}" title="Zamknij całą pozycję nr ${p.id}">✕</button></div>`).join('');
  }
  function upd() {
    if (!sym) return;
    const a = SIM.asset(sym); if (!a) return;
    const T = window.SG_TRADE_ST || {};
    $('tkbid').textContent = UI.px(a, a.bid); $('tkask').textContent = UI.px(a, a.ask); $('tksp').textContent = fmt1(a.spread);
    $('tkacc').textContent = SIM.mode !== 'live' ? 'symulacja' : T.isLive ? '⚠︎ KONTO LIVE' : 'konto demo';
    pop.querySelectorAll('.sd button').forEach(b => b.classList.toggle('on', b.dataset.side === side));
    const sl = num(slI.value), tp = num(tpI.value), pip = a.cost.pip || a.pip, d = side === 'SELL' ? -1 : 1, e = side === 'SELL' ? a.bid : a.ask;
    $('tklv').innerHTML = side && sl > 0 && tp > 0 ? `<span>wejście <b>${UI.px(a, e)}</b></span><span>SL <b>${UI.px(a, e - d * sl * pip)}</b></span><span>TP <b>${UI.px(a, e + d * tp * pip)}</b></span><span>R:R <b>1:${fmt1(tp / sl)}</b></span><span>koszt <b>${Math.round((a.spread + FX.commissionPips(a.sym, e, a.cost)) / sl * 100)}%</b> SL</span>${T.riskPct ? `<span>ryzyko <b>${String(T.riskPct).replace('.', ',')}%</b> konta</span>` : ''}` : '';
    const w = busy ? '' : why(), bad = !side ? '' : !(sl > 0 && tp > 0) ? 'Podaj SL i TP w pipsach.' : '';
    msg.textContent = busy ? 'Czeka na potwierdzenie w okienku…' : w || bad; msg.className = 'msg';
    go.disabled = busy || !side || !!w || !!bad;
    go.className = 'go' + (side === 'BUY' ? ' b' : side === 'SELL' ? ' s' : '');
    go.textContent = side ? `${posAt().some(p => p.side === side) ? '＋ ' : ''}${pl(side)} ${sym}${side ? ' @ ' + UI.px(a, e) : ''}` : 'Wybierz kierunek';
    plist(a);
  }
  window.SG_TICKET = () => { if (typeof Layout !== 'undefined') Layout.open('ticket'); pop.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); sel.focus(); };
  for (const a of SIM.assets) { const o = document.createElement('option'); o.value = o.textContent = a.sym; sel.appendChild(o); }
  addEventListener('keydown', e => { if (!window.fx && e.altKey && e.metaKey && e.code === 'KeyO') { e.preventDefault(); window.SG_TICKET(); } });
  $('tkps').addEventListener('click', async e => { const b = e.target.closest('[data-close]'); if (!b || !window.fx) return; b.disabled = true; try { await window.fx.cmd('close-position', { id: +b.dataset.close }); } finally { psKey = ''; upd(); } });
  sel.addEventListener('change', () => { lastFocus = sel.value; setSym(sel.value); UI.setFocus(sel.value); });
  pop.querySelectorAll('.sd button').forEach(b => b.addEventListener('click', () => { side = b.dataset.side; if (!touched) fill(); upd(); }));
  [slI, tpI].forEach(i => i.addEventListener('input', () => { touched = true; upd(); }));
  $('tkdef').addEventListener('click', () => { touched = false; fill(); upd(); });
  go.addEventListener('click', async () => {
    if (go.disabled) return;
    const say = (k, x) => window.SG_UPD ? SG_UPD(k, x, k === 'err' ? 10000 : 6000) : alert(x);
    const m = VERD.ticket({ sym, side, slPips: num(slI.value), tpPips: num(tpI.value) }); if (m.error) return say('err', m.error);
    busy = true; upd();
    try {
      const r = await window.fx.cmd('manual-trade', m.sig) || {};
      if (r.ok && r.closed) say('ok', `${sym}: zamknięto ${r.closed}`);
      else if (r.ok) { say('ok', `${sym}: ${pl(side)} ${r.pos ? r.pos.units + ' jedn. @ ' + r.pos.price + ' · SL ' + r.pos.sl + ' · TP ' + r.pos.tp : ''}`); side = null; }
      else say('err', `${sym}: zlecenie nie zostało złożone — ${r.skip || r.error || 'brak odpowiedzi'}${r.skip === 'handel wyłączony' ? ' (włącz: menu Handel → Handel włączony)' : ''}`);
    } catch (e) { say('err', `${sym}: ${e && e.message || e}`); }
    finally { busy = false; psKey = ''; upd(); }
  });
  setSym(UI.focus); lastFocus = UI.focus;
  tick = () => { if (UI.focus !== lastFocus) { lastFocus = UI.focus; if (!busy && UI.focus !== sym) { side = null; setSym(UI.focus); } } upd(); };
  }
  let last = 0;
  Panels.register('ticket', { init(body) { build(body); }, frame(now) { if (now - last > 300) { last = now; tick(); } } });
}
