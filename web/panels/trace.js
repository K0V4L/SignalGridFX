/* Panel: Ślad decyzji — krok po kroku, dlaczego sygnał przeszedł albo odpadł:
   strategia i świeca → wskaźniki → ocena → filtr H4 → koszt → dane makro → rynek → werdykt → dziennik → handel → wynik.
   Zbiera sygnały wszystkich strategii (także tych w tle, które idą tylko do dziennika). Wynik handlu przychodzi z aplikacji
   (zdarzenie 'sigres' z procesu głównego: zlecenie, pominięcie z powodem albo błąd). Nad śladem: stan „teraz” dla wybranej pary
   według strategii wybranej w nagłówku (ręcznie albo z harmonogramu): Swing H4 = ocena vs próg i H4; Scalping M1 i Price Action = macierz wejścia; London breakout = zakres nocy i okno 07–10. Lista śladów
   domyślnie tylko dla tej strategii (pole „tylko …” pokazuje też strategie w tle). */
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
  let root, el = {}, pick = null, onlyFocus = true, onlyStrat = true, need = true, last = 0;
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
    if (s.strat === 'dt') add('m', 'kierunek H1 i H4: sprawdzany w macierzy Daytradingu (EMA20/50)');
    else if (!STRAT.usesH4(s.strat)) add('m', `filtr trendu H4: nie dotyczy tej strategii <em>(H4 ${s.trendH4 === true ? '▲' : s.trendH4 === false ? '▼' : '?'} tylko informacyjnie)</em>`);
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
  // stan „teraz” dla wybranej pary — według strategii aktualnie wybranej w nagłówku (ręcznie albo z harmonogramu)
  const costOf = a => a.spread + FX.commissionPips(a.sym, a.mid, a.cost);
  const costSpan = (a, sl, max) => { const c = costOf(a), sh = sl > 0 ? c / sl : null;
    return `<span>koszt <b class="${max != null && sh != null ? (sh <= max ? 'ok' : 'no') : ''}">${c.toFixed(1)}</b> pips = ${sh != null ? pct(sh) : '–'} SL${max != null ? ` <em>(limit ${pct(max)})</em>` : ''}</span>`; };
  const gauge = (pos, marks, title) => `<div class="g" title="${title}">${marks.map(m => `<u style="left:${m}%"></u>`).join('')}<i style="left:${clamp(pos, 0, 100).toFixed(1)}%"></i></div>`;
  const yn = (ok, t) => `<b class="${ok ? 'ok' : 'no'}">${t}</b>`;
  function nowGrid(a) {
    const sc = a.score, thr = FX.CFG.threshold, x = v => ((clamp(v, -1, 1) + 1) / 2 * 100), pip = a.cost.pip || a.pip, tr = a.trend;
    const sl = a.atr / pip * FX.CFG.slAtr;
    return `<div class="l"><span>ocena <b class="${sc >= 0 ? 'ok' : 'no'}">${dec(sc)}</b></span>`
      + `<span>${Math.abs(sc) > thr ? `<b class="${sc > 0 ? 'ok' : 'no'}">ponad progiem</b> — sygnał przy zamknięciu świecy M15` : `do progu ±${String(thr).replace('.', ',')}: <b>${(thr - Math.abs(sc)).toFixed(2).replace('.', ',')}</b>`}</span>`
      + `<span>H4 <b class="${tr ? (tr.up ? 'ok' : 'no') : ''}">${tr ? (tr.up ? '▲' : '▼') : '?'}</b></span>${costSpan(a, sl, null)}</div>`
      + gauge(x(sc), [x(-thr), x(thr)], `ocena −1…+1 · żółte kreski: próg ±${thr}`);
  }
  // Scalping M1: bramki i macierz wejścia na ostatniej zamkniętej świecy M1
  function nowSx(a) {
    const K = STRAT.SX, B = a.m1 || [], pip = a.cost.pip || a.pip; if (!K.syms.includes(a.sym)) return `<div class="l"><span>${a.sym} <b class="no">nie jest główną parą</b> — scalping tylko na: ${K.syms.join(', ')}</span></div>`;
    const z = STRAT.sxState(B, { sym: a.sym }); if (!z) return `<div class="l"><span>czekam na historię M1 (${B.length}/60 świec)</span></div>`;
    const s = z.s, sp = a.spread <= K.maxSpread + 1e-9, G = [...s.gates, ...(sp ? [] : [`spread > ${String(K.maxSpread).replace('.', ',')} pips`])], tot = G.length ? 0 : s.total;
    return `<div class="l"><span>bramki ${yn(!G.length, G.length ? G.join('; ') : 'otwarte')}</span><span>spread ${yn(sp, (+a.spread).toFixed(2).replace('.', ','))} <em>(≤ ${String(K.maxSpread).replace('.', ',')})</em></span>`
      + `<span>${s.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'}: kontekst <b>${s.pts.ctx}</b> · struktura <b>${s.pts.str}</b> · momentum <b>${s.pts.mom}</b> · zmienność <b>${s.pts.vol}</b> = <b class="${tot >= K.entry && !s.veto.length ? 'ok' : ''}">${tot}</b> pkt</span>`
      + (s.veto.length ? `<span>weto: <b class="no">${UI.esc(s.veto.join('; '))}</b></span>` : '')
      + `<span>SL <b>${(s.slDist / pip).toFixed(1)}</b> · TP <b>${(s.tpDist / pip).toFixed(1)}</b> pips <em>(${UI.esc(s.tpTxt)})</em></span>${costSpan(a, s.slDist / pip, K.maxCostShare)}</div>`
      + gauge(tot, [K.entry, K.aplus], 'wynik macierzy 0–100 · żółte kreski: 70 (wejście, połowa ryzyka) i 85 (A+, pełne ryzyko)');
  }
  function nowDt(a) {
    const K = STRAT.DT, B = a.bars || [], pip = a.cost.pip || a.pip;
    if (SIM.tf !== 'M15') return `<div class="l"><span>Daytrading liczony na świecach M15 — teraz aplikacja ma ${SIM.tf}</span></div>`;
    const z = STRAT.dtState(B, { sym: a.sym, h4: a.h4 }); if (!z) return `<div class="l"><span>czekam na historię M15 (${B.length}/120 świec)</span></div>`;
    const s = z.s, G = s.gates, tot = G.length || !s.setup ? 0 : s.total, fmt = v => (+v).toFixed(a.digits);
    return `<div class="l"><span>okno sesji ${yn(!!z.ses, z.ses ? `${z.ses.name}, ${z.ses.min} min od otwarcia` : 'zamknięte (Londyn 07–11, Nowy Jork 09:30–12:30)')}</span>`
      + (z.or ? `<span>zakres otwarcia <b>${fmt(z.or.l)}–${fmt(z.or.h)}</b></span>` : '')
      + `<span>${s.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'}: kierunek <b>${s.pts.dir}</b> · setup <b>${s.pts.setup}</b> · wolumen <b>${s.pts.vol}</b> · momentum <b>${s.pts.mom}</b> · sesja <b>${s.pts.ses}</b> = <b class="${tot >= K.entry && !s.veto.length ? 'ok' : ''}">${tot}</b></span>`
      + `<span>setup: <b>${UI.esc(s.txt.setup)}</b></span>`
      + (s.veto.length ? `<span>weto: <b class="no">${UI.esc(s.veto.join('; '))}</b></span>` : '')
      + `<span>SL <b>${(s.slDist / pip).toFixed(1)}</b> · TP <b>${(s.tpDist / pip).toFixed(1)}</b> pips <em>(${UI.esc(s.tpTxt)})</em></span>${costSpan(a, s.slDist / pip, K.maxCostShare)}</div>`
      + gauge(tot, [K.entry, K.aplus], 'wynik macierzy 0–100 · żółte kreski: 70 (wejście, połowa ryzyka) i 85 (A+, pełne ryzyko)');
  }
  function nowPa(a) {
    const o = VERD.by[a.sym];
    if (!o || !o.inputs || o.inputs.prof !== 'pa' || !o.pa) return '<div class="l"><span>czekam na ocenę macierzy Price Action</span></div>';
    const B = o.pa.best, sc = B && B.score, p = sc ? sc.pts : { struct: o.verdict, level: 0, trig: 0, konf: 0, rr: 0 };
    return `<div class="l"><span>macierz PA: struktura <b>${p.struct}</b> · strefa <b>${p.level}</b> · formacja <b>${p.trig}</b> · konfluencja <b>${p.konf}</b> · R:R <b>${p.rr}</b> = <b>${o.verdict}</b> pkt</span>`
      + `<span>werdykt <b>${UI.esc(o.decision)}</b>${o.grade ? ` · ${UI.esc(o.grade)}` : ''}</span>`
      + `<span>formacja <b>${B ? UI.esc(B.name) : 'brak'}</b></span>`
      + (sc && sc.veto.length ? `<span>weto: <b class="no">${UI.esc(sc.veto.join('; '))}</b></span>` : '') + '</div>'
      + gauge(o.verdict, [70, 85], 'wynik macierzy Price Action 0–100 · żółte kreski: 70 i 85 pkt');
  }
  function nowLondon(a) {
    const K = STRAT.CFG.london, B = a.bars || [], pip = a.cost.pip || a.pip, R = STRAT.londonRange(B, Date.now(), SIM.tf);
    if (SIM.tf !== 'M15') return `<div class="l"><span>zakres nocy liczony na świecach M15 — teraz aplikacja ma ${SIM.tf}</span></div>`;
    if (!R) return `<div class="l"><span>zakres nocy 00:00–07:00 Londyn: <b>jeszcze brak świec dzisiaj</b></span><span>okno wybicia 07:00–10:00 Londyn</span></div>`;
    const px = a.mid, fmt = v => (+v).toFixed(a.digits), w = R.atr > 0 ? R.w / R.atr : 0, out = px > R.h ? 1 : px < R.l ? -1 : 0;
    const sl = Math.max(Math.abs(px - R.mid), K.minSlAtr * R.atr) / pip, pos = R.w > 0 ? 25 + (px - R.l) / R.w * 50 : 50;
    return `<div class="l"><span>zakres nocy <b>${fmt(R.l)}–${fmt(R.h)}</b> <em>(${(R.w / pip).toFixed(1)} pips)</em></span>`
      + `<span>szerokość ${yn(R.ok, w.toFixed(1).replace('.', ',') + '×ATR')} <em>(${K.minRangeAtr}–${K.maxRangeAtr}, świec ${R.n})</em></span>`
      + `<span>okno 07–10 Londyn ${yn(R.window, R.window ? 'otwarte' : 'zamknięte')}</span>`
      + `<span>cena ${out ? yn(out > 0, out > 0 ? 'nad zakresem' : 'pod zakresem') : '<b>w zakresie</b>'}</span>${costSpan(a, sl, K.maxCostShare)}</div>`
      + gauge(pos, [25, 75], 'cena względem zakresu nocy · żółte kreski: dół i góra zakresu');
  }
  function nowBlock() {
    const a = SIM.asset(UI.focus); if (!a) return '';
    const id = SIM.strategy, st = STRAT.get(id), sch = SIM.strategyBy === 'harmonogram' ? ' · z harmonogramu' : SIM.strategyBy ? ' · ' + SIM.strategyBy : '';
    const head = `<div class="l"><span><b style="color:${a.color}">${a.sym}</b> teraz · strategia <b>${UI.esc(st.short)}</b> <em>(${st.tf}${sch})</em></span>`
      + `<span>makro ${a.muted ? `<b class="w">wyciszone ${UI.hhmm(a.muted.t)}</b>` : '<b>ok</b>'}</span>`
      + (id === 'dt' ? '<span><em>zgodność H1 i H4 w macierzy</em></span>' : STRAT.usesH4(id) ? '' : '<span><em>bez filtra H4</em></span>') + '</div>';
    const body = id === 'sx' ? nowSx(a) : id === 'dt' ? nowDt(a) : id === 'london' ? nowLondon(a) : id === 'pa' ? nowPa(a) : nowGrid(a);
    return head + body;
  }
  function render() {
    el.now.innerHTML = nowBlock();
    const list = SIG.filter(x => (!onlyFocus || x.s.sym === UI.focus) && (!onlyStrat || x.s.strat === SIM.strategy));
    const cur = pick && list.includes(pick) ? pick : list[0];
    el.chips.innerHTML = `<label><input type="checkbox" ${onlyFocus ? 'checked' : ''} data-f> tylko ${UI.focus}</label><label title="odznacz, aby zobaczyć też sygnały strategii w tle (idą tylko do dziennika)"><input type="checkbox" ${onlyStrat ? 'checked' : ''} data-s> tylko ${UI.esc(STRAT.get(SIM.strategy).short)}</label>` + list.slice(0, 12).map((x, i) =>
      `<button data-i="${SIG.indexOf(x)}" class="${x === cur ? 'on' : ''}" title="${UI.esc(STRAT.get(x.s.strat).short)}">${UI.hhmm(x.s.ts)} ${onlyFocus ? '' : x.s.sym + ' '}${x.s.side === 'BUY' ? '▲' : '▼'} ${UI.esc(STRAT.get(x.s.strat).short.replace('Scalping ', 'Sc ').replace('London breakout', 'London'))}</button>`).join('');
    if (!cur) { el.st.innerHTML = `<div class="e">Jeszcze nie było sygnału${onlyStrat ? ' strategii „' + UI.esc(STRAT.get(SIM.strategy).short) + '”' : ''}${onlyFocus ? ' dla ' + UI.focus : ''} od uruchomienia. Ślad pojawi się przy pierwszym sygnale (na zamknięciu świecy). Odznacz „tylko ${UI.focus}” albo „tylko ${UI.esc(STRAT.get(SIM.strategy).short)}”, żeby zobaczyć więcej.</div>`; return; }
    const { L, fin } = steps(cur), ic = { ok: '✓', no: '✗', w: '!', m: '·' };
    el.st.innerHTML = L.map(([k, t], i) => `<div class="s"><span>[${String(i + 1).padStart(2, '0')}]</span><span class="${k}">${ic[k]}</span><span>${t}</span></div>`).join('') + `<div class="fin ${fin[0]}">${fin[1]}</div>`;
  }
  Panels.register('trace', {
    init(body) {
      root = document.createElement('div'); root.className = 'trc';
      root.innerHTML = '<div class="now"></div><div class="chips"></div><div class="st"></div>'; body.appendChild(root);
      el = { now: root.querySelector('.now'), chips: root.querySelector('.chips'), st: root.querySelector('.st') };
      el.chips.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { pick = SIG[+b.dataset.i] || null; need = true; } });
      el.chips.addEventListener('change', e => { if (e.target.dataset.f != null) { onlyFocus = e.target.checked; pick = null; need = true; } if (e.target.dataset.s != null) { onlyStrat = e.target.checked; pick = null; need = true; } });
      SIM.on('signal', keep); SIM.on('signal-bg', keep);
      SIM.on('sigres', m => { RES[m.id] = m; need = true; });
      UI.onFocus(() => { pick = null; need = true; });
      SIM.on('strategy', () => { pick = null; need = true; });
      render();
    },
    frame(now) { if (need || now - last > 1000) { need = false; last = now; render(); } }
  });
}
