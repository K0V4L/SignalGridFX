/* Panel: Backtest — wyniki ostatniego backtestu wszystkich strategii (Swing H4 na M15/H1/H4, scalping M5, wybicie londyńskie M15;
   bez filtra i z filtrem H4) w porównaniu z „kup i trzymaj”.
   W aplikacji macOS backtest pobiera 2 lata świec z cTrader Open API i zapisuje wyniki.csv, transakcje.csv i README.md.
   Bez połączenia można uruchomić wersję na danych symulowanych — wtedy wszystko jest wyraźnie oznaczone jako symulacja. */
const BTVIEW = (() => {
  let root, state = null, need = true;
  try { state = JSON.parse(localStorage.getItem('sgfx-backtest-v1') || 'null'); } catch (e) {}
  UI.css('bt-css', `.bt{position:absolute;inset:0;overflow:auto;padding:8px 10px;font:11px/1.4 var(--mono);display:grid;gap:8px;align-content:start}
.bt .btns{display:flex;flex-wrap:wrap;gap:6px}.bt button{font:600 11px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:6px;padding:5px 9px;cursor:pointer}
.bt button.p{border-color:var(--acc)}.bt button:disabled{opacity:.5;cursor:default}.bt button:focus-visible{outline:2px solid var(--acc)}
.bt .lab{padding:6px 8px;border-radius:6px;font-weight:600}.bt .lab.r{background:#37e2a614;color:var(--buy)}.bt .lab.s{background:#ffcc4d14;color:var(--warn)}
.bt table{width:100%;border-collapse:collapse;font-size:10.5px}.bt th{color:var(--dim);font-weight:400;text-align:right;padding:3px 4px}.bt th:first-child,.bt td:first-child{text-align:left}
.bt td{padding:3px 4px;border-top:1px solid #141b29;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.bt .u{color:var(--buy)}.bt .d{color:var(--sell)}.bt .m{color:var(--dim)}.bt .w{color:var(--warn)}`);
  const pl = (x, d = 1) => x == null || !isFinite(x) ? '–' : (+x).toFixed(d).replace('.', ',');
  function set(s) { state = s; need = true; if (s && s.state === 'done') try { localStorage.setItem('sgfx-backtest-v1', JSON.stringify(s)); } catch (e) {} }
  // wersja w przeglądarce (bez aplikacji): tylko dane symulowane
  function runSimHere() {
    set({ state: 'running', text: 'Liczę na danych symulowanych…' });
    setTimeout(() => {
      const to = Date.now(), from = to - 730 * 86400e3, res = [];
      for (const [i, p] of FX.PAIRS.entries()) {
        const h4 = BT.synthBars(p.sym, 'H4', from - 80 * 86400e3, to, 11 + i), data = { H4: h4 };
        for (const st of STRAT.LIST) for (const tf of st.btTfs) {
          const f = st.btDays ? Math.max(from, to - st.btDays * 86400e3) : from; // M1: tylko ostatnie btDays dni
          const bars = data[tf] || (data[tf] = BT.synthBars(p.sym, tf, f - (st.btDays ? 2 : 40) * 86400e3, to, 11 + i));
          res.push(BT.run({ strat: st.id, sym: p.sym, tf, bars, h4, events: MARKET.nfpRule(from, to), from: f, trail: JOURNAL.trail || undefined }));
        }
      }
      set(summarize(res, false, 'symulacja (bez sieci)'));
    }, 30);
  }
  function summarize(res, real, dataLabel) {
    return { state: 'done', real, dataLabel, when: Date.now(), rows: BT.summaryRows(res) };
  }
  function render() {
    const fx = window.fx, s = state, running = s && s.state === 'running';
    let h = `<div class="btns"><button class="p" data-a="real" ${!fx || running ? 'disabled' : ''} title="${fx ? 'Pobiera 2 lata świec M15, H1 i H4 oraz 90 dni M1 z cTradera (potrzebne logowanie; M1 trwa dłużej)' : 'Dostępne w aplikacji macOS'}">Backtest na prawdziwych danych (2 lata)</button>`
      + `<button data-a="sim" ${running ? 'disabled' : ''}>Na danych symulowanych</button>${fx && s && s.dir ? '<button data-a="open">Otwórz folder wyników</button>' : ''}</div>`;
    if (!s) h += '<div class="m">Brak wyników. Backtest przechodzi po historii świec i sprawdza, jak wypadłyby te same sygnały co na żywo, dla każdej strategii osobno: z kosztami, z SL/TP i w porównaniu z „kup i trzymaj”.</div>';
    else if (running) h += `<div class="w">${UI.esc(s.text || 'Trwa backtest…')}</div>`;
    else if (s.state === 'error') h += `<div class="d">Backtest przerwany: ${UI.esc(s.text)}</div>`;
    else {
      h += `<div class="lab ${s.real ? 'r' : 's'}">${s.real ? 'Prawdziwe dane: ' + UI.esc(s.dataLabel) : 'SYMULACJA: to nie są prawdziwe ceny, tylko podgląd raportu'} · ${new Date(s.when).toLocaleString('pl-PL')}</div>`;
      h += '<table><thead><tr><th>strategia</th><th>interwał</th><th>wariant</th><th>transakcje</th><th>trafność</th><th>próg</th><th>suma pips</th><th>obsunięcie</th><th>kup i trzymaj</th></tr></thead><tbody>'
        + s.rows.map(r => `<tr><td${r.strat === SIM.strategy ? ' style="color:var(--acc)"' : ''} title="${r.costly ? r.costly + ' sygnałów pominiętych, bo koszt był za duży względem SL' : ''}">${UI.esc(STRAT.get(r.strat || 'grid').short)}</td><td>${r.tf}</td><td${r.trail ? ' style="color:#aab6cc"' : ''}>${(BT.VSHORT && BT.VSHORT[r.v]) || (r.v === 'A' ? 'bez filtra' : 'filtr H4')}</td><td>${r.n}</td><td class="${r.verdict.k === 'up' ? 'u' : r.verdict.k === 'down' ? 'd' : ''}">${r.hit == null ? '–' : pl(r.hit * 100) + '%'}</td><td>${pl(r.be * 100)}%</td><td class="${r.sum >= 0 ? 'u' : 'd'}">${UI.pips(r.sum, 0)}</td><td>${pl(r.dd, 0)}</td><td class="${r.bh >= 0 ? 'u' : 'd'}">${UI.pips(r.bh, 0)}</td></tr>`).join('') + '</tbody></table>';
      h += '<div class="m">Trafność to odsetek transakcji na plusie po kosztach. Próg zależy od R:R strategii (1:3 Swing H4, 1:2 wybicie, 1:1,5 scalping). Przy scalpingu spread i prowizja zjadają dużą część małego ruchu, a w backteście spread jest stały, więc realnie może być gorzej. Suma pipsów z 8 par (pipsy różnych par są warte różne kwoty, więc to orientacja). Przewaga dopiero, gdy cały 95% przedział jest nad progiem. Wiersze „+ trailing” to te same sygnały z trailing stopem (break-even po 1 × SL, potem 1,5 × ATR za ceną; parametry w oknie Konto i handel). Trailing chroni część zysku, ale ucina też ruchy do TP: porównaj sumę pipsów z wierszem bez trailingu. Szczegóły w README.md przy wynikach. Wynik z przeszłości nie jest obietnicą zysku.</div>';
    }
    root.innerHTML = h;
  }
  Panels.register('backtest', {
    init(body) {
      root = document.createElement('div'); root.className = 'bt'; body.appendChild(root);
      root.addEventListener('click', e => { const a = e.target.dataset && e.target.dataset.a; if (!a) return;
        if (a === 'real') window.fx.cmd('backtest', { real: true });
        else if (a === 'sim') { if (window.fx) window.fx.cmd('backtest', { real: false }); else runSimHere(); }
        else if (a === 'open') window.fx.cmd('backtest-open'); });
      render();
    },
    frame() { if (need) { need = false; render(); } }
  });
  return { set };
})();
