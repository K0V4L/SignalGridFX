/* Panel: Kwotowania — 8 par: bid / ask, spread w pipsach, zmiana od otwarcia dnia, ocena −1…+1, trend H4, stan.
   Stan (prośba użytkownika 16.12.2026): werdykt sieci decyzyjnej w profilu aktywnej strategii (VERD.by, liczony co sekundę):
   decyzja (ALERT / OBSERWUJ / POMIŃ / BLOKADA), kierunek i werdykt 0–100; w Price Action przy ALERCIE także setup A+ albo B.
   Pierwszeństwo mają: rynek zamknięty i wyciszenie przed danymi makro. Wcześniej był tu podgląd oceny Swing H4 z M15 (próg ±0,38).
   Kliknięcie wiersza wybiera parę dla wykresu i panelu oceny. */
{
  let root, rows = {}, last = 0;
  UI.css('qt-css', `
.qt{position:absolute;inset:0;overflow:auto;font:11.5px/1.3 var(--mono);scrollbar-width:thin}
.qt table{width:100%;border-collapse:collapse}
.qt th{position:sticky;top:0;background:#0c1019;color:var(--dim);font-weight:400;text-align:right;padding:6px 8px;font-size:10.5px;z-index:1}
.qt th:first-child,.qt td:first-child{text-align:left}
.qt td{padding:6px 8px;border-top:1px solid #141b29;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.qt tr{cursor:pointer}.qt tr:hover td{background:#ffffff06}.qt tr.f td{background:#8f7bff14}
.qt .sym{font-weight:700;display:flex;gap:6px;align-items:center}.qt .sym i{width:7px;height:7px;border-radius:50%}
.qt .bar{display:inline-block;width:58px;height:8px;border-radius:4px;background:#141b29;position:relative;vertical-align:middle}
.qt .bar b{position:absolute;top:0;bottom:0;border-radius:4px}.qt .bar s{position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#3a4660}
.qt .u{color:var(--buy)}.qt .d{color:var(--sell)}.qt .w{color:var(--warn)}.qt .m{color:var(--dim)}`);
  // werdykt sieci decyzyjnej aktywnej strategii
  function netState(sym) {
    const o = typeof VERD !== 'undefined' && VERD.by ? VERD.by[sym] : null;
    if (!o || !o.agents) return '<span class="m">czeka</span>';
    const up = o.dir > 0, side = up ? '▲ KUP' : '▼ SPRZ.', dec = o.decision, tip = UI.esc(`Sieć decyzyjna · ${VERD.profile().name}: ${dec} ${o.verdict} · ${up ? 'KUP' : 'SPRZEDAJ'} — ${o.reason || ''}`);
    if (dec === 'ALERT') return `<span class="${up ? 'u' : 'd'}" title="${tip}"><b>ALERT</b> ${side} ${o.verdict}${o.grade ? ' ' + o.grade : ''}</span>`;
    if (dec === 'OBSERWUJ') return `<span class="w" title="${tip}">obserwuj ${up ? '▲' : '▼'} ${o.verdict}</span>`;
    if (dec === 'BLOKADA') return `<span class="w" title="${tip}">blokada</span>`;
    return `<span class="m" title="${tip}">pomiń ${o.verdict}</span>`;
  }
  function render() {
    for (const a of SIM.assets) {
      const r = rows[a.sym], pip = a.cost.pip || a.pip, ch = (a.mid - a.dayOpen) / pip, sc = a.score, w = Math.min(1, Math.abs(sc)) * 50;
      const st = SIM.mode === 'live' && !a.open ? '<span class="m">zamknięty</span>' : a.muted ? `<span class="w" title="${UI.esc(a.muted.title)}">wyciszony</span>` : netState(a.sym);
      r.className = UI.focus === a.sym ? 'f' : '';
      r.innerHTML = `<td><span class="sym"><i style="background:${a.color}"></i>${a.sym}</span></td><td>${UI.px(a, a.bid)}</td><td>${UI.px(a, a.ask)}</td>`
        + `<td class="${a.spread > FX.pair(a.sym).spread * 3 ? 'w' : ''}">${a.spread.toFixed(1).replace('.', ',')}</td><td class="${ch >= 0 ? 'u' : 'd'}">${UI.pips(ch)}</td>`
        + `<td title="ocena ${sc.toFixed(2)} (próg ±${FX.CFG.threshold})"><span class="bar"><s></s><b style="${sc >= 0 ? 'left:50%' : 'right:50%'};width:${w}%;background:${sc >= 0 ? C.buy : C.sell}"></b></span></td>`
        + `<td class="${a.trend ? (a.trend.up ? 'u' : 'd') : 'm'}">${a.trend ? (a.trend.up ? '▲' : '▼') : '?'}</td><td>${st}</td>`;
    }
  }
  Panels.register('quotes', {
    init(body) {
      root = document.createElement('div'); root.className = 'qt';
      root.innerHTML = '<table><thead><tr><th>para</th><th>bid</th><th>ask</th><th title="spread w pipsach">spread</th><th title="zmiana od otwarcia dnia, w pipsach">dzień</th><th>ocena</th><th title="trend H4: EMA20 vs EMA50">H4</th><th title="werdykt sieci decyzyjnej aktywnej strategii: decyzja, kierunek, werdykt 0–100">stan (sieć)</th></tr></thead><tbody></tbody></table>';
      const tb = root.querySelector('tbody');
      for (const a of SIM.assets) { const r = document.createElement('tr'); r.addEventListener('click', () => UI.setFocus(a.sym)); tb.appendChild(r); rows[a.sym] = r; }
      body.appendChild(root); render(); UI.onFocus(render);
    },
    frame(now) { if (now - last > 400) { last = now; render(); } }
  });
}
