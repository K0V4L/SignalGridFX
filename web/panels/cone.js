/* Panel: Stożek zmienności do TP/SL — gdzie jest cena względem SL i TP otwartej pozycji i jaki zasięg daje ATR do czasu wyjścia.
   Pozycje: prawdziwe pozycje z konta (Portfel, z SL/TP) i otwarte próbne transakcje z dziennika.
   Po lewej świece M15 od wejścia, po prawej stożek: cena ± k × ATR × √(liczba świec do wyjścia), k = 1 (wewnętrzny) i 2 (zewnętrzny).
   Wyjście: limit czasu strategii (scalping, wybicie), inaczej umowny horyzont 24 świec M15 (6 h).
   „Szansa TP przed SL bez kierunku” = odległość do SL / (do SL + do TP): wzór dla ruchu losowego bez trendu i bez limitu czasu.
   To geometria, nie prognoza. */
{
  UI.css('cn-css', `.cn{position:absolute;inset:0;display:flex;flex-direction:column;font:11px/1.4 var(--mono)}
.cn .hd{flex:none;display:flex;gap:8px;align-items:center;padding:6px 10px;flex-wrap:wrap}
.cn select{font:600 11px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 6px;min-height:26px;max-width:100%}
.cn .cv{flex:1;min-height:0;position:relative}
.cn .kv{flex:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:4px 10px;padding:6px 10px 8px;border-top:1px solid #141b29}
.cn .kv>div>span{display:block;color:var(--dim);font-size:9.5px}.cn .kv b{font:700 12px var(--mono)}
.cn .u{color:var(--buy)}.cn .d{color:var(--sell)}.cn .m{color:var(--dim)}
.cn .e[hidden]{display:none}.cn .e{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:16px;color:var(--dim)}`);
  let el = {}, cvs, W = null, sel = '', last = 0;
  const HZ = 24, M15 = 15 * 60e3;
  // lista pozycji do wyboru
  function list() {
    const L = [];
    if (W && W.connected) for (const p of W.positions || []) if (p.sym && SIM.asset(p.sym) && (p.sl || p.tp))
      L.push({ key: 'p' + p.id, label: `Konto ${W.account.isLive ? 'LIVE' : 'demo'}: ${p.side === 'BUY' ? 'KUP' : 'SPRZ'} ${p.sym}${p.app ? '' : ' (ręczna)'}`, sym: p.sym, side: p.side, entry: p.price, sl: p.sl, tp: p.tp, t: p.openT || Date.now(), exp: null, real: true });
    for (const e of (JOURNAL.data || JOURNAL.load()).entries) if (e.st === 'open' && SIM.mode === 'live')
      L.push({ key: 'j' + e.id, label: `Próbna #${e.id}: ${e.side === 'BUY' ? 'KUP' : 'SPRZ'} ${e.sym} · ${STRAT.get(e.strat || 'grid').short}`, sym: e.sym, side: e.side, entry: e.px, sl: e.sl, tp: e.tp, t: e.t, exp: e.exp, real: false });
    return L;
  }
  function draw(P) {
    const { ctx, w, h } = cvs; ctx.clearRect(0, 0, w, h);
    const a = SIM.asset(P.sym); if (!a || !(a.atr > 0)) return null;
    const now = Date.now(), pip = a.cost.pip || a.pip, px = P.side === 'BUY' ? a.bid : a.ask, d = P.side === 'BUY' ? 1 : -1;
    const bars = a.bars.filter(b => b.t >= P.t - 6 * M15).slice(-60).concat(a.cur ? [a.cur] : []);
    const t0 = bars.length ? bars[0].t : now - 6 * M15, t1 = Math.max(now + 4 * M15, P.exp || now + HZ * M15), n = Math.max(0.25, (t1 - now) / M15);
    const rng = k => a.atr * k * Math.sqrt(n);
    let lo = Math.min(px - rng(2), ...[P.sl, P.tp, P.entry].filter(Boolean), ...bars.map(b => b.l)), hi = Math.max(px + rng(2), ...[P.sl, P.tp, P.entry].filter(Boolean), ...bars.map(b => b.h));
    const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
    const L = 8, R = 62, T = 8, B = 16, X = t => L + (t - t0) / (t1 - t0) * (w - L - R), Y = v => T + (hi - v) / (hi - lo) * (h - T - B), xn = X(now);
    // stożek: od teraz do wyjścia
    for (const [k, col] of [[2, '#8f7bff14'], [1, '#8f7bff2a']]) {
      ctx.beginPath(); ctx.moveTo(xn, Y(px));
      for (let i = 0; i <= 30; i++) { const t = now + (t1 - now) * i / 30; ctx.lineTo(X(t), Y(px + a.atr * k * Math.sqrt((t - now) / M15))); }
      for (let i = 30; i >= 0; i--) { const t = now + (t1 - now) * i / 30; ctx.lineTo(X(t), Y(px - a.atr * k * Math.sqrt((t - now) / M15))); }
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    }
    // poziomy
    const line = (v, col, lab, dash) => { if (!v) return; ctx.strokeStyle = col; ctx.setLineDash(dash || []); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(w - R, Y(v)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col; ctx.font = '600 10px JetBrains Mono, monospace'; ctx.fillText(lab, w - R + 4, Y(v) + 3); };
    line(P.tp, C.buy, 'TP'); line(P.sl, C.sell, 'SL'); line(P.entry, C.dim, 'wejście', [3, 3]);
    // świece
    const bw = Math.max(1, (X(t0 + M15) - X(t0)) * 0.6);
    for (const b of bars) { const x = X(b.t + M15 / 2), up = b.c >= b.o; ctx.strokeStyle = ctx.fillStyle = up ? '#37e2a6aa' : '#ff5d73aa';
      ctx.beginPath(); ctx.moveTo(x, Y(b.h)); ctx.lineTo(x, Y(b.l)); ctx.stroke(); ctx.fillRect(x - bw / 2, Math.min(Y(b.o), Y(b.c)), bw, Math.max(1, Math.abs(Y(b.o) - Y(b.c)))); }
    // wejście, teraz, wyjście
    ctx.strokeStyle = '#3a4660'; ctx.setLineDash([2, 4]); for (const t of [P.t, now]) { if (t < t0) continue; ctx.beginPath(); ctx.moveTo(X(t), T); ctx.lineTo(X(t), h - B); ctx.stroke(); } ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(xn, Y(px), 3.5, 0, 7); ctx.fill();
    ctx.fillStyle = C.dim; ctx.font = '10px JetBrains Mono, monospace';
    if (P.t >= t0) ctx.fillText('wejście ' + UI.hhmm(P.t), X(P.t) + 3, h - 4);
    ctx.fillText('teraz', xn + 3, T + 9); ctx.textAlign = 'right'; ctx.fillText((P.exp ? 'wyjście ' : '+6 h ') + UI.hhmm(t1), w - R, h - 4); ctx.textAlign = 'left';
    const toTp = P.tp ? (P.tp - px) * d / pip : null, toSl = P.sl ? (px - P.sl) * d / pip : null, atrP = a.atr / pip;
    return { px, toTp, toSl, atrP, reach: rng(1) / pip, n, pnl: (px - P.entry) * d / pip };
  }
  function render() {
    const L = list();
    const opts = L.map(p => `<option value="${p.key}">${UI.esc(p.label)}</option>`).join('');
    if (el.sel.dataset.o !== opts) { el.sel.innerHTML = opts; el.sel.dataset.o = opts; }
    const P = L.find(p => p.key === sel) || L[0]; el.sel.hidden = !L.length;
    if (!P) { el.e.hidden = false; el.kv.innerHTML = ''; cvs.ctx.clearRect(0, 0, cvs.w, cvs.h);
      el.e.textContent = SIM.mode === 'live' ? 'Brak otwartej pozycji. Stożek pokaże się dla pozycji na koncie (z SL albo TP) i dla otwartych próbnych transakcji z dziennika.' : 'Symulacja: brak pozycji. Stożek działa na prawdziwych cenach dla pozycji z konta i próbnych transakcji z dziennika.'; return; }
    el.e.hidden = true; if (el.sel.value !== P.key) el.sel.value = P.key; sel = P.key;
    const r = draw(P); if (!r) { el.kv.innerHTML = '<div class="m">Brak ATR dla tej pary.</div>'; return; }
    const f = v => v == null ? '–' : v.toFixed(1).replace('.', ','), ch = r.toTp != null && r.toSl != null && r.toTp > 0 && r.toSl > 0 ? r.toSl / (r.toSl + r.toTp) : null;
    const k = (n, v, t = '') => `<div title="${t}"><span>${n}</span><b>${v}</b></div>`;
    el.kv.innerHTML = k('Wynik teraz', `<span class="${r.pnl >= 0 ? 'u' : 'd'}">${UI.pips(r.pnl)} pips</span>`, 'bez prowizji')
      + k('Do TP', r.toTp == null ? '–' : `<span class="u">${f(r.toTp)}</span> pips · ${f(r.toTp / r.atrP)}×ATR`)
      + k('Do SL', r.toSl == null ? '–' : `<span class="d">${f(r.toSl)}</span> pips · ${f(r.toSl / r.atrP)}×ATR`)
      + k('Zasięg 1×ATR do wyjścia', `±${f(r.reach)} pips`, `ATR(14) M15 = ${f(r.atrP)} pips × √${r.n.toFixed(1).replace('.', ',')} świec`)
      + k('TP przed SL bez kierunku', ch == null ? '–' : Math.round(ch * 100) + '%', 'ruch losowy bez trendu i bez limitu czasu: do SL / (do SL + do TP). Geometria, nie prognoza.')
      + k('Źródło', P.real ? '<span class="u">konto cTrader</span>' : 'próbna (dziennik)');
  }
  Panels.register('cone', {
    init(body) {
      const r = document.createElement('div'); r.className = 'cn';
      r.innerHTML = '<div class="hd"><select aria-label="Pozycja"></select></div><div class="cv"><div class="e" hidden></div></div><div class="kv"></div>'; body.appendChild(r);
      el = { sel: r.querySelector('select'), cv: r.querySelector('.cv'), e: r.querySelector('.e'), kv: r.querySelector('.kv') };
      cvs = UI.canvas(el.cv); el.cv.appendChild(el.e);
      el.sel.addEventListener('change', () => { sel = el.sel.value; render(); });
      SIM.on('wallet', w => { W = w; }); W = SIM.W || null; render();
    },
    frame(now) { if (now - last > 500) { last = now; render(); } }
  });
}
