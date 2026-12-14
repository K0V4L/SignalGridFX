/* Panel: Dziennik sygnałów — próbne transakcje (bez pieniędzy) z sygnałów na żywo, wynik w pipsach po kosztach,
   trafność bez filtra i z filtrem H4 na tle progu opłacalności, ocena przewagi od 30 rozliczonych, eksport CSV.
   Każda strategia ma osobne statystyki; wybór u góry panelu (domyślnie strategia wybrana w nagłówku).
   Drugi wybór: wynik bez trailing stopu albo z nim (te same sygnały), plus wiersz porównania sumy pipsów. */
{
  UI.css('jn-css', `
.jn-root{position:absolute;inset:0;display:flex;flex-direction:column;font:11px/1.4 var(--mono);overflow:hidden}
.jn-top{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:7px 10px 4px;color:var(--dim);font-size:10.5px}
.jn-i{display:flex;flex-wrap:wrap;gap:4px 14px}.jn-top b{color:var(--ink);font-weight:600}
.jn-top .jn-btns{margin-left:auto;display:flex;gap:6px}
.jn-top select{font:600 11px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 6px;min-height:26px}
.jn-top button{font:600 11px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:6px;padding:4px 9px;min-height:26px;cursor:pointer}
.jn-top button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}.jn-top button.arm{border-color:var(--sell);color:var(--sell)}
.jn-cards{flex:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px;padding:4px 10px}
.jn-c{border:1px solid var(--line);border-radius:8px;padding:7px 9px;background:#0b101a}
.jn-c h4{margin:0 0 3px;font:600 10.5px var(--mono);color:#aab6cc;display:flex;gap:6px}.jn-c h4 span{margin-left:auto;color:var(--dim);font-weight:400}
.jn-big{display:flex;align-items:baseline;gap:8px}.jn-big b{font:700 22px var(--sans)}.jn-big small{color:var(--dim);font-size:10.5px}
.jn-bar{position:relative;height:10px;border-radius:5px;background:#141b29;margin:6px 0 3px}
.jn-bar .ci{position:absolute;top:2px;bottom:2px;border-radius:3px;background:#8f7bff55}
.jn-bar .pt{position:absolute;top:-2px;width:3px;height:14px;margin-left:-1.5px;border-radius:2px;background:#fff}
.jn-bar .be{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;background:var(--warn)}
.jn-ax{position:relative;height:13px;color:var(--dim);font-size:9.5px}.jn-ax span{position:absolute;top:0}.jn-ax .bl{transform:translateX(-50%);color:var(--warn)}
.jn-v{margin-top:3px;font-size:10.5px}.jn-v.up{color:var(--buy)}.jn-v.down{color:var(--sell)}.jn-v.mid{color:var(--warn)}.jn-v.wait{color:var(--dim)}
.jn-list{flex:1;min-height:0;overflow:auto;padding:2px 10px 8px}
.jn-list table{width:100%;border-collapse:collapse;font-size:10.5px}
.jn-list th{position:sticky;top:0;background:#0c1019;color:var(--dim);font-weight:400;text-align:left;padding:3px 4px}
.jn-list td{padding:3px 4px;border-top:1px solid #141b29;white-space:nowrap;font-variant-numeric:tabular-nums}
.jn-list .tp{color:var(--buy)}.jn-list .sl{color:var(--sell)}.jn-list .op{color:#aab6cc}.jn-e{color:var(--dim);padding:8px 0}`);
  const P = x => (x * 100).toFixed(1).replace('.', ',') + '%';
  let el = {}, last = 0, armed = null, need = true, view = SIM.strategy, tview = false;
  const strOf = e => e.strat || 'grid';
  function card(title, sub, s) {
    const b = s.be, MAXX = 0.6, x = v => (Math.min(MAXX, Math.max(0, v)) / MAXX * 100).toFixed(1) + '%', v = JOURNAL.verdict(s);
    return `<div class="jn-c"><h4>${title}<span>${sub}</span></h4>
      <div class="jn-big"><b>${s.hit == null ? '–' : P(s.hit)}</b><small>trafność · TP ${s.tp} / SL ${s.sl}${tview ? ` / trailing ${s.ts}` : ''} · otwarte ${s.open} · KUP ${s.buy} / SPRZEDAJ ${s.sell}</small></div>
      <div class="jn-bar" title="biała kreska: trafność · fioletowy pas: 95% przedział niepewności · żółta kreska: próg opłacalności ${P(b)}">
        ${s.n ? `<span class="ci" style="left:${x(s.lo)};width:calc(${x(s.hi)} - ${x(s.lo)})"></span><span class="pt" style="left:${x(s.hit)}"></span>` : ''}<span class="be" style="left:${x(b)}"></span></div>
      <div class="jn-ax"><span style="left:0">0%</span><span class="bl" style="left:${x(b)}">próg ${P(b)}</span><span style="right:0">60%</span></div>
      <div class="jn-big" style="margin-top:3px"><small>średnio <b style="font-size:11px;color:${s.avg == null ? 'inherit' : s.avg >= 0 ? C.buy : C.sell}">${s.avg == null ? '–' : UI.pips(s.avg)} pips</b> na transakcję · suma ${s.n ? UI.pips(s.sum) + ' pips' : '–'}</small></div>
      <div class="jn-v ${v.k}">${v.text}</div></div>`;
  }
  function render() {
    const d = JOURNAL.data || JOURNAL.load(), A = JOURNAL.stats('inA', view, tview), B = JOURNAL.stats('inB', view, tview), since = new Date(d.since), live = SIM.mode === 'live', st = STRAT.get(view);
    if (el.sel.value !== view) el.sel.value = view;
    if (el.tsel.value !== (tview ? '1' : '0')) el.tsel.value = tview ? '1' : '0';
    const tc = JOURNAL.trail || {}, cmp = v => { const E = d.entries.filter(e => e[v] && e.ts && strOf(e) === view && e.st !== 'open'); if (!E.length) return 'jeszcze brak rozliczonych';
      return `${E.length} rozliczonych: bez trailingu <b>${UI.pips(E.reduce((x, e) => x + e.pips, 0))}</b> · z trailingiem <b>${UI.pips(E.reduce((x, e) => x + (e.ts.pips || 0), 0))}</b> pips`; };

    el.info.innerHTML = `<span>zbiera od <b>${since.toLocaleDateString('pl-PL')} ${since.toTimeString().slice(0, 5)}</b></span><span>wpisów <b>${d.entries.length}</b></span>`
      + `<span title="${UI.esc(st.desc)}">${view === 'grid' ? `SL ${FX.CFG.slAtr.toString().replace('.', ',')}×ATR · TP ${FX.CFG.rr}×SL` : `TP ${String(st.rr).replace('.', ',')}×SL · wyjście po czasie`} · spread + prowizja IC Markets Raw</span>`
      + `<span title="Trailing stop: po zysku ${String(tc.beR).replace('.', ',')} × SL stop idzie na wejście, potem ${String(tc.atrK).replace('.', ',')} × ATR za ceną. Parametry zmienisz w oknie Konto i handel (⌥⌘L).">trailing ${tc.on ? `BE po ${String(tc.beR).replace('.', ',')}×SL · ${String(tc.atrK).replace('.', ',')}×ATR` : 'wyłączony'}</span>`
      + (live ? '<span style="color:var(--buy)">prawdziwe ceny z cTradera</span>' : '<span style="color:var(--warn)">symulacja: sygnały nie trafiają do dziennika</span>');
    el.cards.innerHTML = card('Bez filtra' + (tview ? ' + trailing' : ''), 'każdy sygnał', A) + card('Z filtrem trendu H4' + (tview ? ' + trailing' : ''), 'zgodny z EMA20/EMA50 H4', B)
      + `<div class="jn-c" style="grid-column:1/-1;padding:5px 9px"><small style="color:var(--dim)">Porównanie sumy na tych samych sygnałach. Bez filtra: ${cmp('inA')}. Z filtrem H4: ${cmp('inB')}.</small></div>`;
    const E = d.entries.filter(e => strOf(e) === view).slice(0, 80);
    el.list.innerHTML = E.length ? `<table><thead><tr><th>czas</th><th>para</th><th>kierunek</th><th>wejście</th><th>SL / TP pips</th><th>H4</th><th>warianty</th><th>wynik</th><th>z trailingiem</th><th>trwało</th></tr></thead><tbody>${E.map(e => {
      const a = SIM.asset(e.sym), px = e.st === 'open' && live && a ? (e.side === 'BUY' ? a.bid : a.ask) : null, cur = px ? JOURNAL.net(e, px) : null, mins = Math.round(((e.exitT || Date.now()) - e.t) / 60e3), dt = new Date(e.t);
      return `<tr><td>${dt.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })} ${dt.toTimeString().slice(0, 5)}</td><td style="color:${C.asset[e.sym] || 'inherit'}">${e.sym}</td>`
        + `<td class="${e.side === 'BUY' ? 'tp' : 'sl'}">${e.side === 'BUY' ? '▲ KUP' : '▼ SPRZEDAJ'}</td><td>${(+e.px).toFixed(FX.pair(e.sym).digits)}</td><td>${e.slPips} / ${e.tpPips}</td>`
        + `<td class="${e.trend === true ? 'tp' : e.trend === false ? 'sl' : ''}">${e.trend === true ? '▲' : e.trend === false ? '▼' : '?'}</td><td>${e.inA ? 'bez' : ''}${e.inA && e.inB ? ' + ' : ''}${e.inB ? 'z filtrem' : ''}</td>`
        + `<td class="${e.st === 'open' ? 'op' : e.pips > 0 ? 'tp' : 'sl'}">${e.st === 'open' ? 'otwarta' + (cur != null ? ' ' + UI.pips(cur) : '') : e.st + ' ' + UI.pips(e.pips)}${e.gap ? ' *' : ''}</td><td class="${!e.ts ? '' : e.ts.st === 'open' ? 'op' : e.ts.pips > 0 ? 'tp' : 'sl'}" title="${e.ts ? 'stop ' + (+e.ts.stop).toFixed(FX.pair(e.sym).digits) + (e.ts.be ? ' (przesunięty)' : ' (jeszcze nie ruszony)') : 'wpis sprzed trailingu albo trailing wyłączony'}">${!e.ts ? '–' : e.ts.st === 'open' ? (e.ts.be ? 'stop ' + (+e.ts.stop).toFixed(FX.pair(e.sym).digits) : 'czeka') : e.ts.st + ' ' + UI.pips(e.ts.pips)}</td><td>${mins < 120 ? mins + ' min' : (mins / 60).toFixed(1).replace('.', ',') + ' h'}</td></tr>`;
    }).join('')}</tbody></table>` : '<div class="jn-e">Pusto dla tej strategii. Każdy niewyciszony sygnał na prawdziwych cenach z cTradera trafi tutaj jako próbna transakcja (bez pieniędzy) i zostanie rozliczony na TP albo SL. Po zamknięciu aplikacji otwarte pozycje są przy następnym starcie rozliczane ze świec M1 z cTradera.</div>';
  }
  function csv() {
    const blob = new Blob(['﻿' + JOURNAL.csv()], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `dziennik-sygnalow-fx-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  Panels.register('journal', {
    init(body) {
      const r = document.createElement('div'); r.className = 'jn-root';
      r.innerHTML = '<div class="jn-top"><select aria-label="Strategia w dzienniku">' + STRAT.LIST.map(s => `<option value="${s.id}">${UI.esc(s.short)}</option>`).join('') + '</select><select aria-label="Wynik z trailing stopem albo bez"><option value="0">bez trailingu</option><option value="1">z trailing stopem</option></select><span class="jn-i"></span><span class="jn-btns"><button data-a="csv" title="Pobierz wszystkie wpisy jako plik CSV">Eksport CSV</button><button data-a="clr" title="Usuwa wszystkie wpisy i zaczyna zbieranie od nowa">Wyczyść</button></span></div><div class="jn-cards"></div><div class="jn-list"></div>';
      body.appendChild(r);
      el = { sel: r.querySelectorAll('select')[0], tsel: r.querySelectorAll('select')[1], info: r.querySelector('.jn-i'), cards: r.querySelector('.jn-cards'), list: r.querySelector('.jn-list'), clr: r.querySelector('[data-a=clr]') };
      r.querySelector('.jn-btns').addEventListener('click', e => {
        const a = e.target.dataset && e.target.dataset.a;
        if (a === 'csv') csv();
        if (a === 'clr') {
          if (armed) { clearTimeout(armed); armed = null; el.clr.classList.remove('arm'); el.clr.textContent = 'Wyczyść'; JOURNAL.clear(); }
          else { el.clr.classList.add('arm'); el.clr.textContent = 'Na pewno? Kliknij jeszcze raz'; armed = setTimeout(() => { armed = null; el.clr.classList.remove('arm'); el.clr.textContent = 'Wyczyść'; }, 4000); }
        }
      });
      el.sel.addEventListener('change', () => { view = el.sel.value; need = true; });
      el.tsel.addEventListener('change', () => { tview = el.tsel.value === '1'; need = true; });
      SIM.on('strategy', id => { view = id; need = true; });
      JOURNAL.onchange = () => { need = true; };
      render();
    },
    frame(now) { if (need || now - last > 2000) { need = false; last = now; render(); } }
  });
}
