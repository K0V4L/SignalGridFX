/* Panel: Model w liczbach — skuteczność każdej strategii z dziennika próbnych transakcji obok siebie:
   ile rozliczonych, udział TP / SL / wyjść czasowych (i trailing), trafność na tle progu opłacalności, średni wynik, suma,
   ostatnie 30 wyników jako słupki. Wariant: bez filtra albo z filtrem H4. Dane tylko z prawdziwych cen (symulacja nie trafia do dziennika). */
{
  UI.css('md-css', `.md{position:absolute;inset:0;overflow:auto;padding:8px 10px;font:11px/1.4 var(--mono);display:grid;gap:8px;align-content:start}
.md .hd{display:flex;gap:8px 14px;align-items:flex-end;flex-wrap:wrap;color:var(--dim);font-size:10.5px}
.md .hd .n b{display:block;font:800 28px/1 var(--sans);color:var(--ink)}
.md select{font:600 11px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 6px;min-height:26px;margin-left:auto}
.md .g{display:grid;grid-template-columns:repeat(auto-fill,minmax(165px,1fr));gap:8px}
.md .c{border:1px solid #1d2840;border-radius:8px;padding:7px 9px;background:#0b101a;display:grid;gap:4px}
.md .c h4{margin:0;font:600 11px var(--mono);color:#c9d3ea;display:flex;gap:6px}.md .c h4 small{margin-left:auto;color:var(--dim);font-weight:400}
.md .row{display:flex;gap:10px;align-items:baseline}.md .row b{font:700 18px var(--sans)}.md .row small{color:var(--dim)}
.md .bar{display:flex;height:8px;border-radius:4px;overflow:hidden;background:#141b29}.md .bar i{display:block;height:100%}
.md .lg{display:flex;flex-wrap:wrap;gap:2px 10px;color:var(--dim);font-size:10px}.md .lg i{display:inline-block;width:7px;height:7px;border-radius:2px;margin-right:4px}
.md svg{width:100%;height:30px;display:block}
.md .u{color:var(--buy)}.md .d{color:var(--sell)}.md .w{color:var(--warn)}.md .m{color:var(--dim)}`);
  let root, el = {}, v = 'inA', need = true, last = 0;
  const P = x => x == null ? '–' : Math.round(x * 100) + '%';
  function bars(id) { // ostatnie 30 rozliczonych wyników (pips) jako słupki
    const E = (JOURNAL.data || JOURNAL.load()).entries.filter(e => e[v] && (e.strat || 'grid') === id && e.st !== 'open').slice(0, 30).reverse();
    if (!E.length) return '<svg viewBox="0 0 100 30"></svg>';
    const mx = Math.max(1, ...E.map(e => Math.abs(e.pips))), w = 100 / 30;
    return `<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-label="ostatnie wyniki"><line x1="0" x2="100" y1="15" y2="15" stroke="#243047" stroke-width=".5"/>${E.map((e, i) => { const hh = Math.max(0.8, Math.abs(e.pips) / mx * 14);
      return `<rect x="${(i * w + w * 0.15).toFixed(2)}" width="${(w * 0.7).toFixed(2)}" y="${(e.pips > 0 ? 15 - hh : 15).toFixed(2)}" height="${hh.toFixed(2)}" fill="${e.pips > 0 ? C.buy : C.sell}"><title>${e.sym} ${e.st} ${UI.pips(e.pips)} pips</title></rect>`; }).join('')}</svg>`;
  }
  function card(st) {
    const s = JOURNAL.stats(v, st.id), n = s.n || 0, seg = (k, col) => n && k ? `<i style="width:${(k / n * 100).toFixed(1)}%;background:${col}"></i>` : '', vd = JOURNAL.verdict(s);
    return `<div class="c"><h4>${UI.esc(st.short)}<small>${st.tf} · R:R 1:${String(st.rr).replace('.', ',')}</small></h4>
      <div class="row"><b class="${s.hit == null ? '' : s.hit >= s.be ? 'u' : 'd'}">${P(s.hit)}</b><small>trafność · próg ${P(s.be)}</small><small style="margin-left:auto">${n} rozl. · ${s.open} otw.</small></div>
      <div class="bar" title="udział wyników">${seg(s.tp, C.buy)}${seg(s.ts, C.cyan)}${seg(s.time, C.warn)}${seg(s.sl, C.sell)}</div>
      <div class="lg"><span><i style="background:${C.buy}"></i>TP ${P(n ? s.tp / n : null)}</span><span><i style="background:${C.sell}"></i>SL ${P(n ? s.sl / n : null)}</span><span><i style="background:${C.warn}"></i>czas ${P(n ? s.time / n : null)}</span>${s.ts ? `<span><i style="background:${C.cyan}"></i>trailing ${P(s.ts / n)}</span>` : ''}</div>
      <div class="row"><small>średnio <b style="font-size:12px" class="${s.avg == null ? '' : s.avg >= 0 ? 'u' : 'd'}">${s.avg == null ? '–' : UI.pips(s.avg)}</b> pips · suma <b style="font-size:12px" class="${s.sum >= 0 ? 'u' : 'd'}">${n ? UI.pips(s.sum) : '–'}</b></small></div>
      ${bars(st.id)}<div class="${vd.k === 'up' ? 'u' : vd.k === 'down' ? 'd' : vd.k === 'mid' ? 'w' : 'm'}" style="font-size:10px">${vd.text}</div></div>`;
  }
  function render() {
    const d = JOURNAL.data || JOURNAL.load(), all = d.entries.filter(e => e[v]), closed = all.filter(e => e.st !== 'open'), td = closed.filter(e => new Date(e.exitT).toDateString() === new Date().toDateString());
    el.info.innerHTML = `<div class="n"><b>${closed.length.toLocaleString('pl-PL')}</b>rozliczonych próbnych transakcji</div><div class="n"><b style="font-size:18px">${td.length}</b>dziś</div><div class="n"><b style="font-size:18px">${all.length - closed.length}</b>otwartych</div><div>zbiera od ${new Date(d.since).toLocaleDateString('pl-PL')} · ${SIM.mode === 'live' ? '<span class="u">prawdziwe ceny</span>' : '<span class="w">symulacja nie trafia do dziennika</span>'}<br>ocena przewagi dopiero od 30 rozliczonych</div>`;
    el.g.innerHTML = STRAT.LIST.map(card).join('');
  }
  Panels.register('model', {
    init(body) {
      root = document.createElement('div'); root.className = 'md';
      root.innerHTML = '<div class="hd"><span class="info" style="display:contents"></span></div><div class="g"></div>'; body.appendChild(root);
      el = { hd: root.querySelector('.hd'), info: root.querySelector('.info'), g: root.querySelector('.g'), sel: document.createElement('select') };
      el.sel.setAttribute('aria-label', 'Wariant'); el.sel.innerHTML = '<option value="inA">bez filtra</option><option value="inB">z filtrem H4</option>';
      el.hd.appendChild(el.sel); el.sel.addEventListener('change', () => { v = el.sel.value; need = true; });
      const prev = JOURNAL.onchange; JOURNAL.onchange = j => { need = true; prev && prev(j); };
      render();
    },
    frame(now) { if (need || now - last > 5000) { need = false; last = now; render(); } }
  });
}
