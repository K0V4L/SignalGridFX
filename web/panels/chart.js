/* Panel: Wykres — świece wybranej pary (interwał sygnałów, ceny bid), EMA20 i EMA50, znaczniki sygnałów,
   linie SL/TP ostatniego sygnału i bieżące bid/ask. Zakładki u góry przełączają parę. */
{
  let O, ctx, tabs, last = 0;
  const N = 90;
  UI.css('ch-css', `.ch-t{position:absolute;left:0;right:0;top:0;display:flex;gap:4px;padding:6px 8px;flex-wrap:wrap;z-index:2}
.ch-t button{font:600 10.5px var(--mono);color:var(--dim);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 7px;cursor:pointer}
.ch-t button.on{color:var(--ink);border-color:var(--acc)}.ch-t button:focus-visible{outline:2px solid var(--acc)}
.ch-c{position:absolute;left:0;right:0;bottom:0;top:34px}`);
  function draw() {
    const a = SIM.asset(UI.focus); if (!a) return;
    const w = O.w, h = O.h, bars = a.bars.slice(-(N - 1)).concat(a.cur ? [a.cur] : []);
    ctx.clearRect(0, 0, w, h); if (bars.length < 2) return;
    const all = a.bars.concat(a.cur ? [a.cur] : []), c = all.map(b => b.c), e20 = FX.ema(c, 20).slice(-bars.length), e50 = FX.ema(c, 50).slice(-bars.length);
    const sig = SIM.signals.find(s => s.sym === a.sym);
    let lo = Math.min(...bars.map(b => b.l)), hi = Math.max(...bars.map(b => b.h));
    if (sig && sig.barT >= bars[0].t) { lo = Math.min(lo, sig.sl, sig.tp); hi = Math.max(hi, sig.sl, sig.tp); }
    lo = Math.min(lo, a.bid); hi = Math.max(hi, a.ask);
    const pad = (hi - lo) * 0.06 || a.pip, R = 64, L = 8, T = 8, B = 18, cw = (w - L - R) / N;
    const y = p => T + (hi + pad - p) / (hi - lo + 2 * pad) * (h - T - B), x = i => L + (i + 0.5) * cw + (N - bars.length) * cw;
    // siatka
    ctx.font = '10px "JetBrains Mono",monospace'; ctx.fillStyle = C.dim; ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let k = 0; k <= 4; k++) { const p = lo - pad + (hi - lo + 2 * pad) * k / 4, yy = y(p); ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(w - R, yy); ctx.stroke(); ctx.fillText(p.toFixed(a.digits), w - R + 4, yy); }
    // świece
    bars.forEach((b, i) => { const up = b.c >= b.o, col = up ? C.buy : C.sell, xx = x(i);
      ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(xx, y(b.h)); ctx.lineTo(xx, y(b.l)); ctx.stroke();
      ctx.fillStyle = i === bars.length - 1 && a.cur ? col + '88' : col; const y0 = y(Math.max(b.o, b.c)), y1 = y(Math.min(b.o, b.c));
      ctx.fillRect(xx - Math.max(1, cw * 0.32), y0, Math.max(2, cw * 0.64), Math.max(1, y1 - y0)); });
    // EMA
    for (const [s, col] of [[e20, C.cyan], [e50, C.accent]]) { ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.beginPath(); s.forEach((v, i) => i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))); ctx.stroke(); }
    // sygnały
    const t0 = bars[0].t, d = SIM.barDur();
    for (const s of SIM.signals) { if (s.sym !== a.sym) continue; const i = Math.round((s.barT - d - t0) / d); if (i < 0 || i >= bars.length) continue;
      const b = bars[i], buy = s.side === 'BUY', yy = buy ? y(b.l) + 10 : y(b.h) - 10;
      ctx.fillStyle = s.muted ? C.dim : buy ? C.buy : C.sell; ctx.beginPath();
      if (buy) { ctx.moveTo(x(i), yy - 6); ctx.lineTo(x(i) - 5, yy + 3); ctx.lineTo(x(i) + 5, yy + 3); } else { ctx.moveTo(x(i), yy + 6); ctx.lineTo(x(i) - 5, yy - 3); ctx.lineTo(x(i) + 5, yy - 3); }
      ctx.fill(); }
    // SL/TP ostatniego sygnału
    if (sig && sig.barT >= t0) { for (const [p, col, lab] of [[sig.tp, C.buy, 'TP'], [sig.sl, C.sell, 'SL'], [sig.price, C.ink, 'wejście']]) {
      ctx.strokeStyle = col; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(L, y(p)); ctx.lineTo(w - R, y(p)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(lab, L + 4, y(p) - 7); } }
    // bid / ask
    for (const [p, col] of [[a.bid, C.sell], [a.ask, C.buy]]) { ctx.fillStyle = col; ctx.fillRect(w - R, y(p) - 7, R - 2, 14); ctx.fillStyle = '#07090f'; ctx.textAlign = 'left'; ctx.fillText(p.toFixed(a.digits), w - R + 3, y(p)); }
    ctx.fillStyle = C.dim; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText(`${a.sym} · ${SIM.tf}${SIM.mode === 'live' ? '' : ' (symulacja: świeca = 3 s)'} · EMA20 ━ EMA50 ━ · ▲ KUP ▼ SPRZEDAJ (szare: wyciszone)`, L, h - 2);
  }
  Panels.register('chart', {
    init(body) {
      tabs = document.createElement('div'); tabs.className = 'ch-t';
      tabs.innerHTML = SIM.assets.map(a => `<button type="button" data-s="${a.sym}">${a.sym}</button>`).join('');
      tabs.addEventListener('click', e => { const s = e.target.dataset && e.target.dataset.s; if (s) UI.setFocus(s); });
      const cw = document.createElement('div'); cw.className = 'ch-c'; body.append(tabs, cw); O = UI.canvas(cw); ctx = O.ctx;
      const mark = () => tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === UI.focus)); mark(); UI.onFocus(() => { mark(); draw(); });
    },
    frame(now) { if (now - last > 250) { last = now; draw(); } }
  });
}
