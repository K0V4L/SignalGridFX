/* Panel: Ślad decyzji — krok po kroku, dlaczego sygnał przeszedł albo odpadł:
   strategia i świeca → wskaźniki → ocena → filtr H4 → koszt → dane makro → rynek → werdykt → dziennik → handel → wynik.
   Zbiera sygnały wszystkich strategii (także tych w tle, które idą tylko do dziennika). Wynik handlu przychodzi z aplikacji
   (zdarzenie 'sigres' z procesu głównego: zlecenie, pominięcie z powodem albo błąd). Nad śladem: stan „teraz” dla wybranej pary
   (ocena Swing H4 względem progu, filtr H4, makro, koszt) — to, co wcześniej pokazywał panel Ocena. */
{
  UI.css('tr-css', `.trc{position:absolute;inset:0;display:flex;flex-direction:column;font:11px/1.45 var(--mono);overflow:hidden}
.trc .now{flex:none;padding:7px 10px 6px;border-bottom:1px solid #141b29;display:grid;gap:4px}
.trc .now .l{display:flex;flex-wrap:wrap;gap:2px 12px;color:var(--dim)}.trc .now .l b{color:var(--ink);font-weight:600}
.trc .g{position:relative;height:8px;background:linear-gradient(90deg,#ff5d7333,#141b29 31%,#141b29 69%,#37e2a633);border-radius:5px}
.trc .g i{position:absolute;top:-3px;bottom:-3px;width:3px;margin-left:-1.5px;background:#fff;border-radius:2px}.trc .g u{position:absolute;top:-3px;bottom:-3px;width:1px;background:var(--warn)}
.trc .chips{flex:none;display:flex;gap:5px;padding:6px 10px;overflow-x:auto;scrollbar-width:thin}
.trc .chips button{flex:none;font:600 10px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 7px;cursor:pointer;white-space:nowrap}
.trc .chips button.on{border-color:var(--acc);background:#8f7bff22}.trc .chips button:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
.trc .chips label{flex:none;display:flex;gap:4px;align-items:center;color:var(--dim);font-size:10px;margin-right:4px;cursor:pointer}
.trc .st{flex:1;min-height:0;overflow:auto;padding:2px 10px 8px;display:grid;gap:2px;align-content:start}
.trc .s{display:grid;grid-template-columns:30px 14px minmax(0,1fr);gap:6px;align-items:baseline}
.trc .s>span:first-child{color:#4b5873}.trc .s em{font-style:normal;color:var(--dim)}
.trc .ok{color:var(--buy)}.trc .no{color:var(--sell)}.trc .w{color:var(--warn)}.trc .m{color:var(--dim)}
.trc .fin{margin-top:6px;padding:6px 8px;border-radius:7px;border:1px solid var(--line);font-weight:700}
.trc .fin.ok{border-color:#37e2a655;background:#37e2a612}.trc .fin.no{border-color:#ff5d7355;background:#ff5d7312}.trc .fin.w{border-color:#ffcc4d55;background:#ffcc4d10}
.trc .e{color:var(--dim);padding:10px}`);
  const SIG = [], RES = {}, MAX = 40;
  let root, el = {}, pick = null, onlyFocus = true, need = true, last = 0;
  const pct = x => Math.round(x * 100) + '%', dec = (x, d = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d).replace('.', ',');
  const side = s => s === 'BUY' ? '<b class="ok">KUP</b>' : '<b class="no">SPRZEDAJ</b>';
  function keep(s) {
    const v = VERD.by[s.sym];
    SIG.unshift({ s, v: v ? { verdict: v.verdict, decision: v.decision, tp: v.probs.tp, sl: v.probs.sl } : null, at: Date.now() });
    if (SIG.length > MAX) SIG.pop();
    if (!pick || pick.s.sym === s.sym || !onlyFocus) pick = null; // pokaż najnowszy
    need = true;
  }
  const entryOf = s => (JOURNAL.data || JOURNAL.load()).entries.find(e => e.sym === s.sym && (e.strat || 'grid') === s.strat && Math.abs(e.t - s.ts) < 5000);
  // jeden ślad: lista kroków [stan, tekst] i werdykt końcowy
  function steps(x) {
    const s = x.s, st = STRAT.get(s.strat), a = SIM.asset(s.sym), L = []; let fail = null;
    const add = (k, t) => { L.push([k, t]); if (k === 'no' && !fail) fail = t.replace(/<[^>]+>/g, ''); };
    add('m', `${UI.esc(st.short)} · świeca ${s.tf} zamknięta ${UI.hhmm(s.barT || s.ts)} · ${s.sym} @ ${(+s.price).toFixed(a ? a.digits : 5)}`);
    add('m', `wskaźniki: ${s.reasons.map(r => `${UI.esc(r.name)} <span class="${r.value >= 0 ? 'ok' : 'no'}">${dec(r.value)}</span>`).join(' · ') || '–'}`);
    add('ok', `ocena ${dec(s.score)} → ${side(s.side)} · pewność ${pct(s.conf)} · SL ${s.slPips.toFixed(1)} / TP ${s.tpPips.toFixed(1)} pips`);
    if (!STRAT.usesH4(s.strat)) add('m', `filtr trendu H4: nie dotyczy tej strategii <em>(H4 ${s.trendH4 === true ? '▲' : s.trendH4 === false ? '▼' : '?'} tylko informacyjnie)</em>`);
    else add(s.passH4 ? 'ok' : 'no', s.passH4 ? `filtr H4: zgodny z trendem (${s.trendH4 ? '▲' : '▼'})` : s.trendH4 == null ? 'filtr H4: brak danych trendu H4' : `filtr H4: przeciw trendowi (H4 ${s.trendH4 ? '▲' : '▼'})`);
    const lim = st.maxCostShare;
    add(s.costly ? 'no' : 'ok', `koszt: spread ${(+s.spread).toFixed(1)} + prowizja ${(+s.comm).toFixed(2)} pips = ${pct(s.costShare || 0)} SL${lim ? ` <em>(limit ${pct(lim)})</em>` : ''}${s.costly ? ' — za drogo' : ''}`);
    add(s.muted ? 'no' : 'ok', s.muted ? `dane makro: wyciszony — ${UI.esc(s.muted)}` : 'dane makro: bez wyciszenia');
    add(s.closed ? 'no' : 'ok', s.closed ? 'rynek zamknięty' : 'rynek otwarty');
    if (x.v) add(x.v.decision === 'BLOKADA' ? 'w' : 'm', `werdykt w chwili sygnału: <b>${x.v.decision} ${x.v.verdict}</b> <em>(opis sytuacji, nie blokuje sygnału)</em>`);
    if (!s.live) add('no', 'dane z symulacji — nie trafia do dziennika ani do handlu');
    else {
      const e = entryOf(s);
      if (e) add(e.st === 'open' ? 'ok' : e.pips > 0 ? 'ok' : 'no', `dziennik: próbna transakcja #${e.id} — ${e.st === 'open' ? 'otwarta' : `${e.st} ${UI.pips(e.pips)} pips`}`);
      else add(s.muted || s.costly || s.closed ? 'm' : 'w', 'dziennik: nie zapisano' + (s.muted || s.costly || s.closed ? '' : ' <em>(para ma już otwartą próbną pozycję tej strategii)</em>'));
    }
    if (s.active === false) add('m', 'handel: strategia nie jest wybrana w nagłówku — sygnał tylko do dziennika');
    else if (!window.fx) add('m', 'handel: tylko w aplikacji na Macu');
    else { const r = RES[s.id];
      if (!r) add('m', 'handel: czeka na odpowiedź aplikacji…');
      else if (r.ok) add('ok', `handel: zlecenie złożone${r.pos ? ` · ${(+r.pos.units).toLocaleString('pl-PL')} jedn. @ ${r.pos.price} · SL ${r.pos.sl} · TP ${r.pos.tp}` : ''}`);
      else if (r.skip === 'handel wyłączony') add('m', 'handel: wyłączony (menu Handel albo ⌥⌘T)');
      else add('no', `handel: ${r.error ? 'błąd — ' + UI.esc(r.error) : 'pominięto — ' + UI.esc(r.skip || '?')}`); }
    const r = RES[s.id];
    const fin = r && r.ok ? ['ok', 'WESZŁO DO HANDLU'] : fail ? ['no', 'ODPADŁO: ' + UI.esc(fail.replace(/^[^:]+: /, ''))] : s.live ? ['w', 'PRZESZŁO FILTRY · próbna transakcja w dzienniku'] : ['w', 'PRZESZŁO FILTRY · symulacja'];
    return { L, fin };
  }
  function nowBlock() {
    const a = SIM.asset(UI.focus); if (!a) return '';
    const sc = a.score, thr = FX.CFG.threshold, x = v => ((clamp(v, -1, 1) + 1) / 2 * 100).toFixed(1) + '%', pip = a.cost.pip || a.pip, tr = a.trend;
    const sl = a.atr / pip * FX.CFG.slAtr, cost = a.spread + FX.commissionPips(a.sym, a.mid, a.cost);
    return `<div class="l"><span><b style="color:${a.color}">${a.sym}</b> teraz (Swing H4): ocena <b class="${sc >= 0 ? 'ok' : 'no'}">${dec(sc)}</b></span>`
      + `<span>${Math.abs(sc) > thr ? `<b class="${sc > 0 ? 'ok' : 'no'}">ponad progiem</b> — sygnał przy zamknięciu świecy` : `do progu ±${String(thr).replace('.', ',')}: <b>${(thr - Math.abs(sc)).toFixed(2).replace('.', ',')}</b>`}</span>`
      + `<span>H4 <b class="${tr ? (tr.up ? 'ok' : 'no') : ''}">${tr ? (tr.up ? '▲' : '▼') : '?'}</b></span><span>makro ${a.muted ? `<b class="w">wyciszone ${UI.hhmm(a.muted.t)}</b>` : '<b>ok</b>'}</span>`
      + `<span>koszt <b>${cost.toFixed(1)}</b> pips = ${sl > 0 ? pct(cost / sl) : '–'} SL</span></div>`
      + `<div class="g" title="ocena −1…+1 · żółte kreski: próg ±${thr}"><u style="left:${x(-thr)}"></u><u style="left:${x(thr)}"></u><i style="left:${x(sc)}"></i></div>`;
  }
  function render() {
    el.now.innerHTML = nowBlock();
    const list = onlyFocus ? SIG.filter(x => x.s.sym === UI.focus) : SIG;
    const cur = pick && list.includes(pick) ? pick : list[0];
    el.chips.innerHTML = `<label><input type="checkbox" ${onlyFocus ? 'checked' : ''} data-f> tylko ${UI.focus}</label>` + list.slice(0, 12).map((x, i) =>
      `<button data-i="${SIG.indexOf(x)}" class="${x === cur ? 'on' : ''}" title="${UI.esc(STRAT.get(x.s.strat).short)}">${UI.hhmm(x.s.ts)} ${onlyFocus ? '' : x.s.sym + ' '}${x.s.side === 'BUY' ? '▲' : '▼'} ${UI.esc(STRAT.get(x.s.strat).short.replace('Scalping ', 'Sc ').replace('London breakout', 'London'))}</button>`).join('');
    if (!cur) { el.st.innerHTML = `<div class="e">Jeszcze nie było sygnału${onlyFocus ? ' dla ' + UI.focus : ''} od uruchomienia. Ślad pojawi się przy pierwszym sygnale dowolnej strategii (na zamknięciu świecy). Wybierz parę na wykresie albo odznacz „tylko ${UI.focus}”.</div>`; return; }
    const { L, fin } = steps(cur), ic = { ok: '✓', no: '✗', w: '!', m: '·' };
    el.st.innerHTML = L.map(([k, t], i) => `<div class="s"><span>[${String(i + 1).padStart(2, '0')}]</span><span class="${k}">${ic[k]}</span><span>${t}</span></div>`).join('') + `<div class="fin ${fin[0]}">${fin[1]}</div>`;
  }
  Panels.register('trace', {
    init(body) {
      root = document.createElement('div'); root.className = 'trc';
      root.innerHTML = '<div class="now"></div><div class="chips"></div><div class="st"></div>'; body.appendChild(root);
      el = { now: root.querySelector('.now'), chips: root.querySelector('.chips'), st: root.querySelector('.st') };
      el.chips.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { pick = SIG[+b.dataset.i] || null; need = true; } });
      el.chips.addEventListener('change', e => { if (e.target.dataset.f != null) { onlyFocus = e.target.checked; pick = null; need = true; } });
      SIM.on('signal', keep); SIM.on('signal-bg', keep);
      SIM.on('sigres', m => { RES[m.id] = m; need = true; });
      UI.onFocus(() => { pick = null; need = true; });
      render();
    },
    frame(now) { if (need || now - last > 1000) { need = false; last = now; render(); } }
  });
}
