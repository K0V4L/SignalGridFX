/* Panel: Sygnały na żywo — każdy sygnał z ceną wejścia, SL/TP w pipsach, pewnością, filtrem H4 i powodem wyciszenia. */
{
  let root, n = -1;
  UI.css('fd-css', `.fd{position:absolute;inset:0;overflow:auto;padding:4px 10px 8px;font:11px/1.4 var(--mono);scrollbar-width:thin}
.fd .it{display:grid;grid-template-columns:62px 86px 1fr;gap:2px 10px;padding:6px 0;border-bottom:1px solid #141b29}
.fd .tm{color:var(--dim)}.fd .sd{font-weight:700}.fd .u{color:var(--buy)}.fd .d{color:var(--sell)}.fd .w{color:var(--warn)}.fd .m{color:var(--dim)}
.fd .x{grid-column:2/4;color:#8c99b0;font-size:10.5px}.fd .tag{padding:0 5px;border-radius:4px;background:#141b29;margin-left:6px;font-size:10px}
.fd .e{color:var(--dim);padding:12px 0}`);
  function render() {
    const L = SIM.signals.slice(0, 80);
    root.innerHTML = L.length ? L.map(s => { const a = SIM.asset(s.sym), buy = s.side === 'BUY';
      const tags = [s.muted ? `<span class="tag w">wyciszony: ${UI.esc(s.muted)}</span>` : '', s.closed ? '<span class="tag m">rynek zamknięty</span>' : '',
        s.passH4 ? '<span class="tag u">zgodny z H4</span>' : `<span class="tag m">${s.trendH4 == null ? 'H4: brak danych' : 'przeciw H4'}</span>`,
        s.costly ? `<span class="tag w">koszt ${Math.round(s.costShare * 100)}% SL: pominięty</span>` : '', s.exp ? `<span class="tag">wyjście najpóźniej ${UI.hhmm(s.exp)}</span>` : '',
        s.journaled ? '<span class="tag">w dzienniku</span>' : '', s.live ? '' : '<span class="tag m">symulacja</span>'].join('');
      return `<div class="it"><span class="tm">${UI.time(s.time)}</span><span class="sd ${buy ? 'u' : 'd'}">${buy ? '▲ KUP' : '▼ SPRZEDAJ'}</span>
        <span><span class="tag" style="margin:0 6px 0 0">${UI.esc(s.stratName || '')}</span><b style="color:${a.color}">${s.sym}</b> @ ${s.price.toFixed(a.digits)} · pewność ${Math.round(s.conf * 100)}%${tags}</span>
        <span class="x">SL ${s.sl.toFixed(a.digits)} (−${s.slPips.toFixed(1)} pips) · TP ${s.tp.toFixed(a.digits)} (+${s.tpPips.toFixed(1)} pips) · spread ${s.spread.toFixed(1)} + prowizja ${s.comm.toFixed(2)} pips · ${s.reasons.map(r => r.name).join(', ')}</span></div>`; }).join('')
      : `<div class="e">Czekam na pierwszy sygnał strategii „${UI.esc(STRAT.get(SIM.strategy).name)}”. ${UI.esc(STRAT.get(SIM.strategy).desc)}${SIM.mode === 'live' ? '' : ' W symulacji świeca M15 trwa 3 s.'}</div>`;
  }
  Panels.register('feed', {
    init(body) { root = document.createElement('div'); root.className = 'fd'; body.appendChild(root); render(); SIM.on('signal', () => { n = -1; }); SIM.on('strategy', () => { n = -1; }); },
    frame() { if (n !== SIM.stats.signals) { n = SIM.stats.signals; render(); } }
  });
}
