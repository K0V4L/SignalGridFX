/* Panel: Ocena — jak 6 ważonych wskaźników składa się w ocenę wybranej pary, próg sygnału ±0,38,
   filtr H4, wyciszenie makro, SL/TP w pipsach (1,5 × ATR i 3 × SL) i koszt transakcji (spread + prowizja). */
{
  let root, last = 0;
  UI.css('sc-css', `.sc{position:absolute;inset:0;overflow:auto;padding:8px 12px;font:11px/1.4 var(--mono);display:grid;gap:7px;align-content:start}
.sc h4{margin:0;font:700 13px var(--sans);display:flex;gap:8px;align-items:baseline}.sc h4 small{color:var(--dim);font:400 10.5px var(--mono)}
.sc .r{display:grid;grid-template-columns:96px 1fr 52px;gap:8px;align-items:center}
.sc .r span{color:#aab6cc}.sc .r em{font-style:normal;text-align:right;font-variant-numeric:tabular-nums}
.sc .t{position:relative;height:9px;background:#141b29;border-radius:5px}.sc .t b{position:absolute;top:0;bottom:0;border-radius:5px}.sc .t s{position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#3a4660}
.sc .g{position:relative;height:16px;background:linear-gradient(90deg,#ff5d7333,#141b29 31%,#141b29 69%,#37e2a633);border-radius:8px;margin-top:2px}
.sc .g i{position:absolute;top:-3px;bottom:-3px;width:3px;margin-left:-1.5px;background:#fff;border-radius:2px}.sc .g u{position:absolute;top:-4px;bottom:-4px;width:1px;background:var(--warn)}
.sc .ax{display:flex;justify-content:space-between;color:var(--dim);font-size:10px}
.sc .kv{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;color:var(--dim)}.sc .kv b{color:var(--ink);font-weight:600}
.sc .u{color:var(--buy)}.sc .d{color:var(--sell)}.sc .w{color:var(--warn)}`);
  function render() {
    const a = SIM.asset(UI.focus); if (!a) return;
    const pip = a.cost.pip || a.pip, sc = a.score, thr = FX.CFG.threshold, x = v => ((v + 1) / 2 * 100).toFixed(1) + '%';
    const rows = FX.INDICATORS.map(k => { const v = a.ind[k] || 0, wv = v * FX.CFG.weights[k] * FX.CFG.gain, w = Math.min(50, Math.abs(wv) * 50 / 0.5);
      return `<div class="r"><span>${k} <small style="color:var(--dim)">×${FX.CFG.weights[k].toFixed(2).replace('.', ',')}</small></span><div class="t"><s></s><b style="${wv >= 0 ? 'left:50%' : 'right:50%'};width:${w}%;background:${wv >= 0 ? C.buy : C.sell}"></b></div><em class="${v >= 0 ? 'u' : 'd'}">${(v >= 0 ? '+' : '') + v.toFixed(2)}</em></div>`; }).join('');
    const side = sc >= 0 ? 'BUY' : 'SELL', atrP = a.atr / pip, sl = atrP * FX.CFG.slAtr, tp = sl * FX.CFG.rr, comm = FX.commissionPips(a.sym, a.mid, a.cost);
    const tr = a.trend, h4 = tr ? (tr.up ? '<b class="u">▲ wzrost</b> (EMA20 nad EMA50)' : '<b class="d">▼ spadek</b> (EMA20 pod EMA50)') : '<b>? brak danych</b>';
    const gap = Math.abs(sc) > thr ? `<b class="${sc > 0 ? 'u' : 'd'}">ponad progiem: ${sc > 0 ? 'KUP' : 'SPRZEDAJ'}, sygnał przy zamknięciu świecy</b>` : `do progu brakuje <b>${(thr - Math.abs(sc)).toFixed(2).replace('.', ',')}</b>`;
    root.innerHTML = `<h4><span style="color:${a.color}">${a.sym}</span> ocena <span class="${sc >= 0 ? 'u' : 'd'}">${(sc >= 0 ? '+' : '') + sc.toFixed(2)}</span><small>${SIM.tf} · na bieżąco</small></h4>${rows}
      <div><div class="g" title="ocena −1…+1; żółte kreski: próg ±${thr}"><u style="left:${x(-thr)}"></u><u style="left:${x(thr)}"></u><i style="left:${x(sc)}"></i></div><div class="ax"><span>−1 SPRZEDAJ</span><span>próg ±${String(thr).replace('.', ',')}</span><span>KUP +1</span></div></div>
      <div class="kv"><span>sygnał</span><span>${gap}</span>
      <span>filtr H4</span><span>${h4}${tr && !FX.passH4(side, tr) ? ' <span class="w">· ' + (side === 'BUY' ? 'KUP' : 'SPRZEDAJ') + ' przeciw trendowi</span>' : ''}</span>
      <span>makro</span><span>${a.muted ? `<b class="w">wyciszone: ${UI.esc(a.muted.title)} (${a.muted.ccy}) ${UI.hhmm(a.muted.t)}</b>` : 'bez wyciszenia'}</span>
      <span>SL / TP</span><span><b>${sl.toFixed(1)}</b> / <b>${tp.toFixed(1)}</b> pips (ATR ${atrP.toFixed(1)} pips · R:R 1:${FX.CFG.rr})</span>
      <span>koszt</span><span>spread <b>${a.spread.toFixed(1)}</b> + prowizja <b>${comm.toFixed(2)}</b> pips${a.cost.src ? ' · stawka z cTradera' : ' · stawka IC Markets Raw'}</span></div>`;
  }
  Panels.register('score', {
    init(body) { root = document.createElement('div'); root.className = 'sc'; body.appendChild(root); render(); UI.onFocus(render); },
    frame(now) { if (now - last > 500) { last = now; render(); } }
  });
}
