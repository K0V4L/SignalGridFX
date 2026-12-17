/* Panel: Kalendarz makro — ważne dane (NFP, CPI, decyzje banków centralnych i inne o dużym wpływie),
   pary, których dotyczą, i okno wyciszenia sygnałów (15 min przed i po). Po publikacji: wynik obok prognozy i poprzedniej wartości.
   Strzałka mówi tylko, czy wynik jest powyżej czy poniżej prognozy — nie czy to dobrze dla waluty (to zależy od wskaźnika). */
{
  let root, last = 0;
  UI.css('cl-css', `.cl{position:absolute;inset:0;overflow:auto;padding:6px 10px 8px;font:11px/1.4 var(--mono);scrollbar-width:thin}
.cl .src{color:var(--dim);font-size:10.5px;padding:2px 0 6px}
.cl .ev{display:grid;grid-template-columns:76px 1fr;gap:1px 8px;padding:6px 0;border-top:1px solid #141b29}
.cl .ev.past{opacity:.45}.cl .ev.on{background:#ffcc4d10}
.cl .tm{color:#aab6cc}.cl .cc{font-weight:700}.cl .k{color:var(--warn)}.cl .x{grid-column:2;color:var(--dim);font-size:10.5px}
.cl .e{color:var(--dim);padding:10px 0}
.cl .v{grid-column:2;font-size:10.5px;color:#aab6cc}.cl .v b{color:#e8eefa}.cl .v .up,.cl .v .dn,.cl .v .eq{font-weight:700}.cl .v .up{color:#6fd3ff}.cl .v .dn{color:#ffb36b}.cl .v .eq{color:var(--dim)}
.cl .v .w{color:var(--dim);font-style:italic}`);
  const pairsFor = ccy => SIM.assets.filter(a => MARKET.ccysOf(a.sym).includes(ccy)).map(a => a.sym);
  function values(e, now) {
    const has = x => x !== undefined && x !== null && x !== '';
    if (!has(e.actual) && !has(e.forecast) && !has(e.previous)) return '';
    const p = [];
    if (has(e.actual)) { const c = MARKET.vsForecast(e); p.push(`wynik <b>${UI.esc(e.actual)}</b>${c === 1 ? ' <span class="up">▲ powyżej prognozy</span>' : c === -1 ? ' <span class="dn">▼ poniżej prognozy</span>' : c === 0 ? ' <span class="eq">= zgodnie z prognozą</span>' : ''}`); }
    else if (now > e.t) p.push('<span class="w">wynik: czekam na publikację</span>');
    if (has(e.forecast)) p.push('prognoza ' + UI.esc(e.forecast));
    if (has(e.previous)) p.push('poprzednio ' + UI.esc(e.previous));
    return `<span class="v">${p.join(' · ')}</span>`;
  }
  function render() {
    const now = Date.now(), B = FX.CFG.muteBeforeMin * 60e3, A = FX.CFG.muteAfterMin * 60e3;
    const E = SIM.events.filter(e => e.t > now - 6 * 3600e3 && e.t < now + 8 * 86400e3);
    const head = `<div class="src">Źródło: ${UI.esc(SIM.calSrc)}${SIM.calUpdated ? ' · odświeżono ' + UI.hhmm(SIM.calUpdated) : ''} · wyciszenie ${FX.CFG.muteBeforeMin} min przed i ${FX.CFG.muteAfterMin} min po</div>`;
    root.innerHTML = head + (E.length ? E.map(e => { const on = now >= e.t - B && now <= e.t + A, past = now > e.t + A, m = Math.round((e.t - now) / 60e3);
      const st = on ? '<b class="k">WYCISZENIE TERAZ</b>' : past ? 'minęło' : m < 120 ? `za ${m} min` : m < 2880 ? `za ${Math.round(m / 60)} h` : '';
      const d = new Date(e.t);
      return `<div class="ev ${on ? 'on' : past ? 'past' : ''}"><span class="tm">${d.toLocaleDateString('pl-PL', { weekday: 'short', day: '2-digit', month: '2-digit' })} ${UI.hhmm(e.t)}</span>
        <span><span class="cc">${e.ccy}</span> ${UI.esc(e.title)}${e.key ? ' <span class="k">★</span>' : ''}</span><span class="x">${st}${st ? ' · ' : ''}pary: ${pairsFor(e.ccy).join(', ') || '–'}</span>${values(e, now)}</div>`; }).join('')
      : '<div class="e">Brak ważnych wydarzeń w najbliższym tygodniu.</div>');
  }
  Panels.register('calendar', {
    init(body) { root = document.createElement('div'); root.className = 'cl'; body.appendChild(root); render(); SIM.on('calendar', render); },
    frame(now) { if (now - last > 15000) { last = now; render(); } }
  });
}
