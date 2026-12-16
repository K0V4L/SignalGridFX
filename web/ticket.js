/* Panel „Handel” na belce obok Legendy (prośba użytkownika 16.12.2026): ręczne otwarcie pozycji rynkowej.
   Para (domyślnie wybrana na wykresie), kierunek KUP po ask / SPRZEDAJ po bid, SL i TP w pipsach — podpowiedź wg profilu
   aktywnej strategii (VERD.levels), można zmienić. Wielkość pozycji liczy proces główny z ryzyka % w ustawieniach handlu,
   limitów i dźwigni; zawsze systemowe okienko potwierdzenia (fx.cmd('manual-trade') → trader.onSignal, src 'manual', via 'ticket').
   Bez wyjścia po czasie; trailing stop wg ustawień (ATR z podpowiedzi). Działa tylko w aplikacji, na prawdziwych cenach z cTradera. */
{
  UI.css('tk-css', `
.tk{position:relative}
.tk .tkp{position:absolute;left:0;top:calc(100% + 6px);z-index:30;width:320px;background:#0e1320;border:1px solid var(--line);border-radius:10px;padding:12px;box-shadow:0 18px 50px #000a;display:grid;gap:9px;font:12px/1.35 var(--mono)}
.tk .tkp[hidden]{display:none}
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
.tk .nt{color:var(--dim);font-size:10.5px;margin:0}`);
  const wrap = document.getElementById('tk'), btn = document.getElementById('tkbtn');
  const pop = document.createElement('div'); pop.className = 'tkp'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Otwarcie pozycji');
  pop.innerHTML = `<h3>Otwórz pozycję <small id="tkacc"></small></h3>
<label>Para <select id="tksym"></select></label>
<div class="sd"><button type="button" class="s" data-side="SELL">SPRZEDAJ<b id="tkbid">—</b></button><i id="tksp">—</i><button type="button" class="b" data-side="BUY">KUP<b id="tkask">—</b></button></div>
<div class="row"><label>SL (pips) <input id="tksl" type="number" min="0.1" step="0.1" inputmode="decimal"></label><label>TP (pips) <input id="tktp" type="number" min="0.1" step="0.1" inputmode="decimal"></label></div>
<button type="button" class="def" id="tkdef">↺ SL/TP wg strategii</button>
<div class="lv" id="tklv"></div>
<div class="msg" id="tkmsg"></div>
<button type="button" class="go" id="tkgo" disabled>Wybierz kierunek</button>
<p class="nt">Wielkość pozycji z ryzyka w ustawieniach handlu (⌥⌘T). Przed zleceniem zawsze okienko potwierdzenia. To nie jest porada inwestycyjna.</p>`;
  wrap.appendChild(pop);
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
    if (!T.enabled) return 'Handel wyłączony — włącz: menu Handel → Handel włączony.';
    if (T.halted) return 'Dzienny limit straty — blokada do północy.';
    if (!a || !a.open) return `${sym}: rynek zamknięty.`;
    if (a.muted) return `${sym}: wyciszony (${a.muted.title}).`;
    const p = ((SIM.W && SIM.W.connected && SIM.W.positions) || []).find(x => x.sym === sym);
    if (p) return `${sym}: pozycja ${pl(p.side)} już otwarta (zamknij ją na wykresie ✕).`;
    if (T.open >= T.maxOpen) return `Otwartych pozycji ${T.open}/${T.maxOpen} — zamknij którąś.`;
    return '';
  }
  function upd() {
    if (pop.hidden || !sym) return;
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
    go.textContent = side ? `${pl(side)} ${sym}${side ? ' @ ' + UI.px(a, e) : ''}` : 'Wybierz kierunek';
  }
  const open = () => { if (!pop.hidden) return; pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); setSym(UI.focus); clearInterval(t); t = setInterval(upd, 300); sel.focus(); };
  const close = () => { if (pop.hidden) return; pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); clearInterval(t); side = null; };
  window.SG_TICKET = () => pop.hidden ? open() : close();
  for (const a of SIM.assets) { const o = document.createElement('option'); o.value = o.textContent = a.sym; sel.appendChild(o); }
  btn.addEventListener('click', () => pop.hidden ? open() : close());
  document.addEventListener('click', e => { if (!wrap.contains(e.target)) close(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { close(); btn.focus(); }
    if (!window.fx && e.altKey && e.metaKey && e.code === 'KeyO') { e.preventDefault(); window.SG_TICKET(); } });
  sel.addEventListener('change', () => { setSym(sel.value); UI.setFocus(sel.value); });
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
      if (r.ok) { say('ok', `${sym}: ${pl(side)} ${r.pos ? r.pos.units + ' jedn. @ ' + r.pos.price + ' · SL ' + r.pos.sl + ' · TP ' + r.pos.tp : ''}`); close(); }
      else say('err', `${sym}: zlecenie nie zostało złożone — ${r.skip || r.error || 'brak odpowiedzi'}${r.skip === 'handel wyłączony' ? ' (włącz: menu Handel → Handel włączony)' : ''}`);
    } catch (e) { say('err', `${sym}: ${e && e.message || e}`); }
    finally { busy = false; upd(); }
  });
}
