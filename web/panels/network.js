/* Panel: Sieć decyzyjna — jak wskaźniki wybranej pary przepływają przez agentów do werdyktu.
   Lewa kolumna: wejścia (5 wskaźników z wartością i zmianą z ostatniej minuty, VWAP/Stochastic/Keltner+RSI/CPR z M5
   jak w Scalping M5 v2 — z opisem stanu zamiast zmiany, spread względem ATR, dane makro, rynek).
   Bez trendu M15 i H4 — werdykt ich nie liczy (decyzja użytkownika 15.12.2026).
   Środek: agenci Impuls, Przewaga, Rewersja, Zmienność, Poziomy (CPR), Tarcza (0–100). Dalej Router (werdykt 0–100) i decyzja
   ALERT / OBSERWUJ / POMIŃ / BLOKADA oraz szanse TP / SL / brak rozstrzygnięcia z modelu Monte Carlo.
   Krawędź = wkład wejścia w agenta, liczony tymi samymi wzorami co werdykt (web/verdict.js → o.parts):
   kolor kierunku (zielony KUP, czerwony SPRZEDAJ) = za werdyktem, szary = przeciw, żółty = kara ryzyka; grubość i liczba
   pakietów = siła. To opis sytuacji, nie osobny sygnał: sygnał daje tylko próg oceny na zamkniętej świecy. */
{
  let O, ctx, S, root, bar, why, chips = {}, hover = null, flash = 0, flashC = '#fff', lastDec = {}, lastDecT = 0;
  const FONT = '"JetBrains Mono",ui-monospace,monospace';
  const IN = [
    { id: 'MACD', name: 'MACD', to: ['trend', 'przewaga'] },
    { id: 'Momentum', name: 'Momentum', to: ['trend', 'przewaga'] },
    { id: 'VWAP', name: 'VWAP M5', to: ['trend', 'przewaga'] },
    { id: 'Stochastic', name: 'Stochastic M5', to: ['trend', 'przewaga'] },
    { id: 'Z-score', name: 'Z-score', to: ['rewersja', 'przewaga'] },
    { id: 'RSI', name: 'RSI', to: ['rewersja', 'przewaga'] },
    { id: 'Keltner+RSI', name: 'Keltner+RSI M5', to: ['rewersja', 'przewaga'] },
    { id: 'Zmienność ATR', name: 'Zmienność ATR', to: ['zmiennosc', 'przewaga'] },
    { id: 'CPR', name: 'CPR (pivot)', to: ['poziomy', 'przewaga'] },
    { id: 'Spread', name: 'Spread / ATR', to: ['tarcza'] },
    { id: 'Makro', name: 'Dane makro', to: ['tarcza'] },
    { id: 'Rynek', name: 'Rynek', to: ['tarcza'] }
  ];
  const AGS = ['trend', 'przewaga', 'rewersja', 'zmiennosc', 'poziomy', 'tarcza'];
  const RW = { trend: 0.3, rewersja: 0.16, zmiennosc: 0.14, poziomy: 0.12, przewaga: 0.28 }; // wagi routera (verdict.js)
  const DEC = ['ALERT', 'OBSERWUJ', 'POMIŃ', 'BLOKADA'];
  const DESC = { ALERT: 'werdykt ≥ 70', OBSERWUJ: '45–69', 'POMIŃ': '< 45', BLOKADA: 'Tarcza < 30' };
  const hist = {}; // historia wskaźników co ~1 s, do kolumny „zmiana 1 min”
  const vc = v => v >= 70 ? C.buy : v >= 45 ? C.warn : C.sell;
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`; };
  const num = (x, d = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d).replace('.', ',');
  let edges = [], packets = [], nodes = {}, pulse = {};

  // wkład wejścia → agent dla wybranej pary (− = przeciw werdyktowi)
  function contrib(o, a, inp, ag) {
    const P = o.parts || {}, dir = o.dir || 1;
    if (ag === 'przewaga') { const X = (o.inputs || {}).scalp;
      if (X && inp in X) return dir * X[inp] * 0.3 / 4 * 1.4 * 2.5;
      return FX.INDICATORS.includes(inp) && inp !== 'Trend' ? dir * (a.ind[inp] || 0) * FX.CFG.weights[inp] / (1 - FX.CFG.weights.Trend) * (X ? 0.7 : 1) * 2.5 : 0; }
    return (P[ag] && P[ag][inp]) || 0;
  }
  function inputVal(o, a, inp) {
    const I = o.inputs || {};
    if (FX.INDICATORS.includes(inp)) { const v = a.ind[inp] || 0, h = hist[a.sym], old = h && h.length ? h[0][inp] : v;
      return { txt: num(v), d: num(v - old), col: v >= 0 ? C.buy : C.sell, dcol: v - old >= 0 ? C.buy : C.sell, bar: v }; }
    if (I.scalp && inp in I.scalp) { const v = I.scalp[inp], t = (I.scalpTxt || {})[inp] || '';
      return { txt: num(v), d: t, col: v >= 0 ? C.buy : C.sell, dcol: C.dim, bar: v, wide: true }; }
    if (inp === 'Spread') { const p = (I.sprR || 0) * 100; return { txt: p.toFixed(1).replace('.', ',') + '%', d: p > 8 ? 'szeroki' : 'ok', col: p > 8 ? C.warn : C.ink, dcol: p > 8 ? C.warn : C.dim, bar: -Math.min(1, p / 20) }; }
    if (inp === 'Makro') return I.muted ? { txt: 'wyciszone', d: '', col: C.warn, bar: -1, tip: I.muted } : { txt: 'spokój', d: '', col: C.dim, bar: 0 };
    if (inp === 'Rynek') return I.closed ? { txt: 'zamknięty', d: '', col: C.sell, bar: -1 } : { txt: 'otwarty', d: '', col: C.dim, bar: 0 };
    return { txt: '–', d: '', col: C.dim, bar: 0 };
  }
  // geometria: pozycje węzłów zależne od rozmiaru panelu
  function geo(w, h) {
    const top = 26, bot = 18, H = h - top - bot, narrow = w < 520;
    const xIn = Math.round(Math.min(narrow ? 150 : w > 900 ? 250 : 210, w * 0.36)), xAg = Math.round(xIn + (w - xIn) * (narrow ? 0.30 : 0.33)),
      xR = Math.round(xIn + (w - xIn) * (narrow ? 0.58 : 0.60)), xD = Math.round(w - (narrow ? 82 : w > 900 ? 150 : 124));
    const rowH = H / IN.length; nodes = {};
    IN.forEach((n, i) => { nodes['in:' + n.id] = { x: xIn, y: top + rowH * (i + 0.5), rowH }; });
    const agH = H / AGS.length; AGS.forEach((g, i) => { nodes['ag:' + g] = { x: xAg, y: top + agH * (i + 0.5) }; });
    nodes.router = { x: xR, y: top + H * 0.42 };
    const dH = Math.min(30, H * 0.11); DEC.forEach((d, i) => { nodes['d:' + d] = { x: xD, y: top + 6 + dH * (i + 0.5), h: dH }; });
    return { top, H, xIn, xAg, xR, xD, narrow, dH };
  }
  function bez(a, b, u) { const mx = (a.x + b.x) / 2, x = (1 - u) ** 3 * a.x + 3 * (1 - u) ** 2 * u * mx + 3 * (1 - u) * u * u * mx + u ** 3 * b.x,
    y = (1 - u) ** 3 * a.y + 3 * (1 - u) ** 2 * u * a.y + 3 * (1 - u) * u * u * b.y + u ** 3 * b.y; return [x, y]; }
  function curve(a, b) { const mx = (a.x + b.x) / 2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.bezierCurveTo(mx, a.y, mx, b.y, b.x, b.y); }

  function buildEdges(o, a) {
    const dirC = o.dir > 0 ? C.buy : C.sell, E = [];
    for (const n of IN) for (const g of n.to) { const c = contrib(o, a, n.id, g);
      E.push({ from: 'in:' + n.id, to: 'ag:' + g, c, col: g === 'tarcza' ? C.warn : c >= 0 ? dirC : '#7d8aa3', k: g === 'tarcza' ? Math.abs(c) * 1.6 : Math.abs(c) * (g === 'przewaga' ? 1 : 2.2) }); }
    const A = o.agents || {};
    for (const g of AGS) { let c, col;
      if (g === 'tarcza') { c = (A.tarcza - 100) / 100; col = c < -0.05 ? C.warn : '#7d8aa3'; }
      else { c = RW[g] * ((A[g] || 50) - 50) / 50 * 2.4; col = c >= 0 ? dirC : '#7d8aa3'; }
      E.push({ from: 'ag:' + g, to: 'router', c, col, k: Math.abs(c) }); }
    for (const d of DEC) { const on = o.decision === d; E.push({ from: 'router', to: 'd:' + d, c: on ? 1 : 0, col: on ? (d === 'BLOKADA' ? C.sell : d === 'POMIŃ' ? '#7d8aa3' : vc(o.verdict)) : '#2a3550', k: on ? 0.8 : 0, dec: true }); }
    return E;
  }
  const related = (e, hv) => !hv || e.from === hv || e.to === hv || (hv === 'router' && (e.to === 'router' || e.from === 'router'));

  function render() { // HTML: pasek par i podpis
    const o = VERD.by[UI.focus];
    for (const s in chips) chips[s].classList.toggle('on', s === UI.focus);
    if (!o) { why.textContent = 'sieć rusza po pierwszej ocenie par…'; return; }
    const thr = FX.CFG.threshold, sc = (o.inputs || {}).score || 0;
    why.innerHTML = `<b style="color:${vc(o.verdict)}">${o.decision} ${o.verdict} · ${o.dir > 0 ? 'KUP' : 'SPRZEDAJ'}</b> — ${UI.esc(o.reason)}
      <span class="nw-n">Werdykt opisuje sytuację. Sygnał daje próg ±${String(thr).replace('.', ',')} na zamkniętej świecy (ocena teraz ${num(sc)}).</span>`;
    O.cv.setAttribute('aria-label', `Sieć decyzyjna ${UI.focus}: werdykt ${o.verdict}, ${o.decision}, kierunek ${o.dir > 0 ? 'KUP' : 'SPRZEDAJ'}. ${o.reason}`);
  }

  UI.css('nw-css', `.nw{position:absolute;inset:0;display:flex;flex-direction:column}
.nw-bar{display:flex;gap:4px;padding:6px 8px 0;flex-wrap:wrap}
.nw-bar button{font:600 10.5px var(--mono);color:var(--dim);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 7px;cursor:pointer;min-height:24px}
.nw-bar button.on{color:var(--ink);border-color:var(--acc);background:#8f7bff22}
.nw-bar button:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
.nw-cv{flex:1;position:relative;min-height:0}
.nw-why{padding:4px 10px 7px;font:10.5px/1.4 var(--mono);color:#aab6cc;border-top:1px solid var(--line);max-height:4.4em;overflow:hidden}
.nw-n{display:block;color:var(--dim)}`);

  Panels.register('network', {
    init(body, sim) {
      S = sim; root = document.createElement('div'); root.className = 'nw';
      bar = document.createElement('div'); bar.className = 'nw-bar'; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Para walutowa');
      for (const a of S.assets) { const b = document.createElement('button'); b.textContent = a.sym; b.setAttribute('role', 'tab');
        b.addEventListener('click', () => UI.setFocus(a.sym)); chips[a.sym] = b; bar.appendChild(b); }
      const cw = document.createElement('div'); cw.className = 'nw-cv';
      why = document.createElement('div'); why.className = 'nw-why'; why.setAttribute('aria-live', 'polite');
      root.append(bar, cw, why); body.appendChild(root);
      O = UI.canvas(cw); ctx = O.ctx; O.cv.setAttribute('role', 'img');
      const pos = e => { const r = O.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      O.cv.addEventListener('pointermove', e => { const [x, y] = pos(e); let best = null, bd = 26 * 26;
        for (const k in nodes) { const n = nodes[k]; if (k.startsWith('in:') && x < n.x + 8 && Math.abs(y - n.y) < n.rowH / 2) { best = k; break; }
          const d = (n.x - x) ** 2 + (n.y - y) ** 2; if (d < bd) { bd = d; best = k; } }
        hover = best; O.cv.style.cursor = best ? 'help' : 'default';
        const ag = best && best.startsWith('ag:') && VERD.agents.find(g => g.id === best.slice(3));
        O.cv.title = ag ? `${ag.name}: ${ag.role}` : best === 'router' ? 'Router: składa oceny agentów w werdykt 0–100' : best && best.startsWith('d:') ? `${best.slice(2)}: ${DESC[best.slice(2)]}` : best ? 'Wejście: ' + IN.find(n => 'in:' + n.id === best).name : ''; });
      O.cv.addEventListener('pointerleave', () => { hover = null; });
      for (const a of S.assets) hist[a.sym] = [];
      SIM.on('verdict', () => { const now = Date.now();
        for (const a of S.assets) { const h = hist[a.sym]; h.push({ t: now, ...a.ind }); while (h.length > 1 && now - h[0].t > 60000) h.shift(); }
        const o = VERD.by[UI.focus]; if (o && lastDec[UI.focus] && lastDec[UI.focus] !== o.decision) { pulse['d:' + o.decision] = 1; pulse.router = 1; }
        for (const s in VERD.by) lastDec[s] = VERD.by[s].decision;
        if (!root.closest('.panel').hidden) render(); });
      SIM.on('signal', s => { if (s.sym === UI.focus) { flash = 1; flashC = s.side === 'BUY' ? C.buy : C.sell; } });
      UI.onFocus(() => { packets = []; render(); });
      render();
    },
    frame(now, dt) {
      const w = O.w, h = O.h, t = now / 1000; ctx.clearRect(0, 0, w, h);
      const a = S.asset(UI.focus), o = VERD.by[UI.focus];
      if (!a || !o || !o.agents) { ctx.fillStyle = C.dim; ctx.font = `500 11px ${FONT}`; ctx.fillText('czekam na pierwszą ocenę…', 12, 24); return; }
      const G = geo(w, h), fs = G.narrow ? 9.5 : 10.5;
      edges = buildEdges(o, a); flash = Math.max(0, flash - dt * 0.7);
      for (const k in pulse) pulse[k] = Math.max(0, pulse[k] - dt * 0.8);
      // nagłówki kolumn
      ctx.font = `600 9px ${FONT}`; ctx.fillStyle = C.dim; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      ctx.fillText(G.narrow ? 'WEJŚCIA' : 'WEJŚCIA · wartość · zmiana 1 min', 8, 6);
      ctx.textAlign = 'center'; ctx.fillText('AGENCI', G.xAg, 6); ctx.fillText('ROUTER', G.xR, 6);
      ctx.textAlign = 'right'; ctx.fillText('DECYZJA', w - 8, 6);
      // krawędzie
      ctx.lineCap = 'round';
      for (const e of edges) { const A = nodes[e.from], B = nodes[e.to]; if (!A || !B) continue;
        const rel = related(e, hover), m = Math.min(1, e.k);
        ctx.strokeStyle = hexA(e.col, (e.dec && !e.c ? 0.5 : 0.10 + m * 0.65 + flash * 0.4) * (rel ? 1 : 0.18));
        ctx.lineWidth = 0.6 + m * 3.2 + (e.dec && e.c ? 1 : 0);
        curve(A, B.x !== undefined && e.to.startsWith('d:') ? { x: B.x - 6, y: B.y } : B); ctx.stroke();
        if (m > 0.02 && Math.random() < (0.4 + m * 5) * dt && packets.length < 260) packets.push({ e: e.from + '>' + e.to, u: 0, sp: 0.45 + m * 0.9, col: e.col }); }
      // pakiety płynące w prawo
      const byKey = {}; for (const e of edges) byKey[e.from + '>' + e.to] = e;
      for (let j = packets.length - 1; j >= 0; j--) { const p = packets[j], e = byKey[p.e]; p.u += p.sp * dt;
        if (!e || p.u >= 1) { if (e) pulse[e.to] = Math.min(1, (pulse[e.to] || 0) + 0.08); packets.splice(j, 1); continue; }
        const [x, y] = bez(nodes[e.from], nodes[e.to], p.u); ctx.globalAlpha = related(e, hover) ? 0.95 : 0.2;
        ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(x, y, 1.9, 0, 6.283); ctx.fill(); }
      ctx.globalAlpha = 1;
      // wejścia (lewa kolumna)
      ctx.textBaseline = 'middle';
      for (const n of IN) { const N = nodes['in:' + n.id], v = inputVal(o, a, n.id), hv = hover === 'in:' + n.id, y = N.y;
        if (hv) { ctx.fillStyle = '#ffffff0d'; ctx.fillRect(2, y - N.rowH / 2 + 1, N.x + 4, N.rowH - 2); }
        ctx.textAlign = 'left'; ctx.font = `500 ${fs}px ${FONT}`; ctx.fillStyle = '#aab6cc'; ctx.fillText(n.name, 8, y - (N.rowH > 26 ? 4 : 0));
        ctx.textAlign = 'right'; ctx.font = `600 ${fs}px ${FONT}`; ctx.fillStyle = v.col;
        const two = N.rowH > 26, dx = G.narrow ? 0 : 50; ctx.fillText(v.txt, N.x - 12 - (v.wide ? 0 : dx), y - (two ? 4 : 0));
        if (v.wide) { if (two && v.d) { ctx.textAlign = 'left'; ctx.font = `500 ${fs - 2}px ${FONT}`; ctx.fillStyle = C.dim; ctx.fillText(v.d, 8, y + 8, N.x - 20); } }
        else if (!G.narrow && v.d) { ctx.font = `500 ${fs - 1}px ${FONT}`; ctx.fillStyle = v.dcol || C.dim; ctx.fillText(v.d, N.x - 12, y - (N.rowH > 26 ? 4 : 0)); }
        if (N.rowH > 26 && !v.wide) { const bw = N.x - 20, bx = 8, by = y + 7; ctx.fillStyle = '#141b29'; ctx.fillRect(bx, by, bw, 3);
          const bv = Math.max(-1, Math.min(1, v.bar)); ctx.fillStyle = hexA(bv >= 0 ? C.buy : (n.id === 'Spread' || n.id === 'Makro' || n.id === 'Rynek' ? C.warn : C.sell), 0.8);
          ctx.fillRect(bv >= 0 ? bx + bw / 2 : bx + bw / 2 + bv * bw / 2, by, Math.abs(bv) * bw / 2, 3); }
        const act = Math.max(...n.to.map(g => Math.abs(contrib(o, a, n.id, g))));
        ctx.fillStyle = '#0c1019'; ctx.strokeStyle = hexA(v.col === C.dim ? '#7d8aa3' : v.col, 0.4 + Math.min(0.6, act * 2)); ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(N.x, y, 4.5, 0, 6.283); ctx.fill(); ctx.stroke(); }
      // agenci
      const R = Math.max(11, Math.min(20, G.H / AGS.length * 0.3));
      for (const g of AGS) { const N = nodes['ag:' + g], v = o.agents[g] || 0, col = g === 'tarcza' ? (v < 30 ? C.sell : v < 70 ? C.warn : C.buy) : vc(v), pl = pulse['ag:' + g] || 0;
        const gl = ctx.createRadialGradient(N.x, N.y, 0, N.x, N.y, R * 2.4); gl.addColorStop(0, hexA(col, 0.18 + pl * 0.35)); gl.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(N.x, N.y, R * 2.4, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#0c1019'; ctx.beginPath(); ctx.arc(N.x, N.y, R, 0, 6.283); ctx.fill();
        ctx.strokeStyle = '#1c2537'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(N.x, N.y, R, 0, 6.283); ctx.stroke();
        ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(N.x, N.y, R, -Math.PI / 2, -Math.PI / 2 + v / 100 * 6.283); ctx.stroke();
        ctx.textAlign = 'center'; ctx.fillStyle = col; ctx.font = `800 ${R > 15 ? 12 : 10}px ${FONT}`; ctx.fillText(String(v), N.x, N.y + 0.5);
        ctx.fillStyle = hover === 'ag:' + g ? '#fff' : C.ink; ctx.font = `600 ${fs - 0.5}px ${FONT}`; ctx.textBaseline = 'top';
        ctx.fillText(VERD.agents.find(x => x.id === g).name, N.x, N.y + R + 3); ctx.textBaseline = 'middle'; }
      // router
      { const N = nodes.router, v = o.verdict, col = vc(v), RR = R * 1.45, pl = pulse.router || 0, br = 1 + Math.sin(t * 2.2) * 0.04;
        const gl = ctx.createRadialGradient(N.x, N.y, 0, N.x, N.y, RR * 3); gl.addColorStop(0, hexA(col, 0.28 + pl * 0.4 + flash * 0.3)); gl.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(N.x, N.y, RR * 3, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#0c1019'; ctx.beginPath(); ctx.arc(N.x, N.y, RR * br, 0, 6.283); ctx.fill();
        ctx.strokeStyle = '#1c2537'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(N.x, N.y, RR * br, 0, 6.283); ctx.stroke();
        ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(N.x, N.y, RR * br, -Math.PI / 2, -Math.PI / 2 + v / 100 * 6.283); ctx.stroke();
        ctx.textAlign = 'center'; ctx.fillStyle = col; ctx.font = `800 ${RR > 22 ? 18 : 14}px ${FONT}`; ctx.fillText(String(v), N.x, N.y - 1);
        ctx.font = `700 ${fs - 1}px ${FONT}`; ctx.fillStyle = o.dir > 0 ? C.buy : C.sell; ctx.fillText(o.dir > 0 ? '▲ KUP' : '▼ SPRZ.', N.x, N.y + RR + 9);
        if (flash > 0) { ctx.strokeStyle = hexA(flashC, flash * 0.8); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(N.x, N.y, RR + (1 - flash) * 40, 0, 6.283); ctx.stroke();
          ctx.fillStyle = hexA(flashC, flash); ctx.font = `800 ${fs}px ${FONT}`; ctx.fillText('SYGNAŁ ' + (flashC === C.buy ? 'KUP' : 'SPRZEDAJ'), N.x, N.y - RR - 12); } }
      // decyzje
      const bw = G.narrow ? 76 : w > 900 ? 142 : 116;
      for (const d of DEC) { const N = nodes['d:' + d], on = o.decision === d, pl = pulse['d:' + d] || 0,
          col = d === 'ALERT' ? C.buy : d === 'OBSERWUJ' ? C.warn : d === 'BLOKADA' ? C.sell : '#7d8aa3';
        const x = N.x - 6, y = N.y - N.h / 2 + 2, hh = N.h - 4;
        ctx.fillStyle = on ? hexA(col, 0.16 + pl * 0.3) : '#0f1522'; ctx.strokeStyle = on ? col : '#1c2537'; ctx.lineWidth = on ? 1.5 : 1;
        ctx.beginPath(); ctx.roundRect(x, y, bw, hh, 6); ctx.fill(); ctx.stroke();
        ctx.textAlign = 'left'; ctx.fillStyle = on ? col : C.dim; ctx.font = `700 ${fs - 0.5}px ${FONT}`; ctx.fillText(d, x + 8, N.y);
        const lw = ctx.measureText(d).width; ctx.font = `500 ${fs - 2}px ${FONT}`;
        if (x + 8 + lw + 8 + ctx.measureText(DESC[d]).width < x + bw - 6) { ctx.textAlign = 'right'; ctx.fillStyle = C.dim; ctx.fillText(DESC[d], x + bw - 6, N.y); } }
      // szanse TP / SL / brak (model, nie historia)
      { const P = o.probs || { tp: 0, sl: 0, none: 1 }, y0 = nodes['d:BLOKADA'].y + G.dH / 2 + 18, x = w - bw - 14, ww = bw + 6;
        if (y0 + 58 < h) {
          ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = `600 9px ${FONT}`; ctx.fillStyle = C.dim; ctx.fillText('SZANSE · model MC', x, y0);
          [['TP 3R', P.tp, C.buy], ['SL 1R', P.sl, C.sell], ['brak', P.none, '#7d8aa3']].forEach(([l, p, c], i) => { const yy = y0 + 14 + i * 15;
            ctx.fillStyle = C.ink; ctx.font = `500 ${fs - 1}px ${FONT}`; ctx.fillText(l, x, yy); ctx.textAlign = 'right'; ctx.fillText(Math.round(p * 100) + '%', x + ww, yy); ctx.textAlign = 'left';
            ctx.fillStyle = '#141b29'; ctx.fillRect(x, yy + 11, ww, 2.5); ctx.fillStyle = c; ctx.fillRect(x, yy + 11, ww * p, 2.5); });
          ctx.textBaseline = 'middle'; } }
      // stopka: legenda kolorów
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.font = `500 9px ${FONT}`; ctx.fillStyle = C.dim;
      if (w > 420) ctx.fillText(`linia w kolorze kierunku = za werdyktem · szara = przeciw · żółta = ryzyko${S.mode === 'sim' ? ' · dane: SYMULACJA' : ''}`, 8, h - 3);
    }
  });
}
