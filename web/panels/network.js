/* Panel: Sieć decyzyjna — powłoka neuronowa. Wejścia wybranej pary po lewej (wartość + mini-wykres ostatnich ~2 min),
   od nich linie do obracającego się torusa z punktów 3D. Torus jest podzielony na sektory agentów
   (Impuls, Przewaga, Rewersja, Zmienność, Poziomy, Tarcza): kolor i „igły” sektora = ocena agenta 0–100.
   W otworze torusa Router: werdykt 0–100, kierunek i decyzja. Z torusa wychodzi linia do listy werdyktów wszystkich par po prawej
   (klik w kartę = wybór pary). Wkłady liczone tymi samymi wzorami co werdykt (web/verdict.js → o.parts):
   linia w kolorze kierunku (zielony KUP, czerwony SPRZEDAJ) = za werdyktem, szara = przeciw, żółta = kara ryzyka.
   Wejścia i agenci zależą od profilu sieci, który przełącza się ze strategią (VERD.inputs, verdict.js); trend M15 i H4 tylko w profilu Swing H4. Werdykt to opis sytuacji, nie sygnał: sygnał daje próg oceny na zamkniętej świecy. */
{
  let O, ctx, S, root, bar, why, chips = {}, hover = null, flash = 0, flashC = '#fff', lastDec = {}, yaw = 0, cards = [], drag = null, pitch = 0.42;
  const FONT = '"JetBrains Mono",ui-monospace,monospace';
  let IN = VERD.inputs(); // wejścia zależą od profilu sieci (strategii): verdict.js → VERD.inputs()
  const AGS = ['trend', 'przewaga', 'rewersja', 'zmiennosc', 'poziomy', 'tarcza'];
  const RW = { trend: 0.3, rewersja: 0.16, zmiennosc: 0.14, poziomy: 0.12, przewaga: 0.28 }; // wagi routera (verdict.js)
  const DEC = ['ALERT', 'OBSERWUJ', 'POMIŃ', 'BLOKADA'];
  const DESC = { ALERT: 'werdykt ≥ 70', OBSERWUJ: '45–69', 'POMIŃ': '< 45', BLOKADA: 'Tarcza < 30' };
  const hist = {}; // historia wskaźników co ~1 s, do kolumny „zmiana 1 min”
  const vc = v => v >= 70 ? C.buy : v >= 45 ? C.warn : C.sell;
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`; };
  const num = (x, d = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d).replace('.', ',');

  // wkład wejścia → agent dla wybranej pary (− = przeciw werdyktowi)
  function contrib(o, a, inp, ag) {
    const P = o.parts || {}, dir = o.dir || 1;
    return (P[ag] && P[ag][inp]) || 0;
  }
  function inputVal(o, a, inp) {
    const I = o.inputs || {};
    if (FX.INDICATORS.includes(inp)) { const v = a.ind[inp] || 0, h = hist[a.sym], old = h && h.length ? h[0][inp] : v;
      return { txt: num(v), d: num(v - old), col: v >= 0 ? C.buy : C.sell, dcol: v - old >= 0 ? C.buy : C.sell, bar: v }; }
    if (I.x && inp in I.x) { const v = I.x[inp], t = (I.xTxt || {})[inp] || '';
      return { txt: num(v), d: t, col: v >= 0 ? C.buy : C.sell, dcol: C.dim, bar: v, wide: true }; }
    if (inp === 'Spread') { const p = (I.sprR || 0) * 100; return { txt: p.toFixed(1).replace('.', ',') + '%', d: p > 8 ? 'szeroki' : 'ok', col: p > 8 ? C.warn : C.ink, dcol: p > 8 ? C.warn : C.dim, bar: -Math.min(1, p / 20) }; }
    return { txt: '–', d: '', col: C.dim, bar: 0 };
  }
  const spk = {}; // mini-wykresy: wartości wejść co ~1 s, ostatnie 120 próbek
  let packets = [], pulse = {};
  // torus z punktów: NU × NV
  const NU = 150, NV = 22, TP = [];
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) TP.push({ u: i / NU * 6.2832, v: j / NV * 6.2832, s: Math.random() * 6.28, sec: Math.floor(i / NU * 6) });
  const SECU = k => (k + 0.5) / 6 * 6.2832; // środek sektora agenta k (kąt u)
  const sector = g => AGS.indexOf(g);
  const agCol = (g, v) => g === 'tarcza' ? (v < 30 ? C.sell : v < 70 ? C.warn : C.buy) : vc(v);
  // siła sektora: zwykle odchylenie od 50; w Price Action ocena agenta to % punktów kategorii (0 = brak, 100 = pełne)
  const agStr = (g, v) => g === 'tarcza' ? (100 - v) / 100 : VERD.profile().matrix ? v / 100 : Math.abs(v - 50) / 50;
  const agName = g => (VERD.agents.find(x => x.id === g) || {}).name || g;

  // rzut 3D → 2D (obrót wokół osi pionowej yaw, pochylenie pitch)
  const P = { cx: 0, cy: 0, k: 1, f: 4 };
  function proj(x, y, z) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), x1 = x * cy - y * sy, y1 = x * sy + y * cy;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), y2 = y1 * cp - z * sp, z2 = y1 * sp + z * cp;
    const s = P.f / (P.f + y2); return [P.cx + x1 * s * P.k, P.cy - z2 * s * P.k, y2, s];
  }
  const RM = 1, RN = 0.42; // promień główny i rurki
  const tor = (u, v, r = RN) => [(RM + r * Math.cos(v)) * Math.cos(u), (RM + r * Math.cos(v)) * Math.sin(u), r * Math.sin(v)];
  function geo(w, h) {
    const narrow = w < 620, top = 22, bot = 16, H = h - top - bot;
    const xIn = Math.round(Math.min(narrow ? 140 : 220, w * 0.27)), xOut = Math.round(w - Math.min(narrow ? 118 : 170, w * 0.24));
    const rowH = H / IN.length;
    const rows = IN.map((n, i) => ({ n, x: xIn, y: top + rowH * (i + 0.5), rowH }));
    P.cx = (xIn + xOut) / 2; P.cy = top + H * 0.52; P.k = Math.max(30, Math.min((xOut - xIn) * 0.29, H * 0.42));
    return { narrow, top, H, xIn, xOut, rows, rowH };
  }
  function spark(x, y, w, h, arr, col) {
    if (!arr || arr.length < 2) return; const n = arr.length;
    ctx.strokeStyle = '#1c2537'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.beginPath();
    arr.forEach((v, i) => { const px = x + i / (n - 1) * w, py = y + h / 2 - Math.max(-1, Math.min(1, v)) * h / 2; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke();
  }
  function render() { // HTML: pasek par i podpis
    const o = VERD.by[UI.focus];
    for (const s in chips) chips[s].classList.toggle('on', s === UI.focus);
    if (!o) { why.textContent = 'sieć rusza po pierwszej ocenie par…'; return; }
    const thr = FX.CFG.threshold, sc = (o.inputs || {}).score || 0;
    why.innerHTML = `<b style="color:${vc(o.verdict)}">${o.decision} ${o.verdict} · ${o.dir > 0 ? 'KUP' : 'SPRZEDAJ'}</b> · profil ${UI.esc(VERD.profile().name)} — ${UI.esc(o.reason)}
      <span class="nw-n">${VERD.profile().id === 'pa' ? 'Macierz Price Action: struktura 30 · strefa 25 · formacja 20 · konfluencja 15 · R:R 10. Wejście od 70 pkt (B: połowa ryzyka), od 85 pkt setup A+ (pełne ryzyko).' : VERD.profile().id === 'dt' ? 'Macierz Daytrading (M15): kierunek dnia 25 · setup 35 · wolumen 15 · momentum 15 · sesja 10. Wejście od 70 pkt (B: połowa ryzyka), od 85 pkt A+ (pełne ryzyko). Okna: Londyn 07–11, Nowy Jork 09:30–12:30; zamknięcie najpóźniej 16:55 NY.' : `Werdykt opisuje sytuację. Sygnał daje próg ±${String(thr).replace('.', ',')} na zamkniętej świecy (ocena teraz ${num(sc)}).`}</span>`;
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

  UI.css('nw-css', `.nw{position:absolute;inset:0;display:flex;flex-direction:column}
.nw-bar{display:flex;gap:4px;padding:6px 8px 0;flex-wrap:wrap}
.nw-bar button{font:600 10.5px var(--mono);color:var(--dim);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 7px;cursor:pointer;min-height:24px}
.nw-bar button.on{color:var(--ink);border-color:var(--acc);background:#8f7bff22}
.nw-bar button:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
.nw-cv{flex:1;position:relative;min-height:0}
.nw-why{padding:4px 10px 7px;font:10.5px/1.4 var(--mono);color:#aab6cc;border-top:1px solid var(--line);max-height:4.4em;overflow:hidden}
.nw-n{display:block;color:var(--dim)}`);

  let G = null, labels = [];
  Panels.register('network', {
    init(body, sim) {
      S = sim; root = document.createElement('div'); root.className = 'nw';
      bar = document.createElement('div'); bar.className = 'nw-bar'; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Para walutowa');
      for (const a of S.assets) { const b = document.createElement('button'); b.textContent = a.sym; b.setAttribute('role', 'tab');
        b.addEventListener('click', () => UI.setFocus(a.sym)); chips[a.sym] = b; bar.appendChild(b); }
      const cw = document.createElement('div'); cw.className = 'nw-cv';
      why = document.createElement('div'); why.className = 'nw-why'; why.setAttribute('aria-live', 'polite');
      root.append(bar, cw, why); body.appendChild(root);
      O = UI.canvas(cw); ctx = O.ctx; O.cv.setAttribute('role', 'img'); O.cv.style.touchAction = 'none';
      const pos = e => { const r = O.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const pick = (x, y) => {
        if (!G) return null;
        for (const c of cards) if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return 'card:' + c.sym;
        if (x < G.xIn + 8) { const r = G.rows.find(r => Math.abs(y - r.y) < r.rowH / 2); if (r) return 'in:' + r.n.id; }
        let best = null, bd = 30 * 30; for (const l of labels) { const d = (l.x - x) ** 2 + (l.y - y) ** 2; if (d < bd) { bd = d; best = 'ag:' + l.g; } }
        if (best) return best;
        if ((x - P.cx) ** 2 + (y - P.cy) ** 2 < (P.k * 0.4) ** 2) return 'router';
        return null;
      };
      O.cv.addEventListener('pointerdown', e => { const [x, y] = pos(e); drag = { x, y, yaw, pitch, moved: false }; });
      O.cv.addEventListener('pointermove', e => { const [x, y] = pos(e);
        if (drag && e.buttons) { if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 4) drag.moved = true;
          if (drag.moved) { yaw = drag.yaw + (x - drag.x) * 0.008; pitch = Math.max(0.12, Math.min(1.3, drag.pitch + (y - drag.y) * 0.006)); return; } }
        hover = pick(x, y); O.cv.style.cursor = hover && hover.startsWith('card:') ? 'pointer' : hover ? 'help' : 'grab';
        const g = hover && hover.startsWith('ag:') && VERD.agents.find(x => x.id === hover.slice(3));
        O.cv.title = g ? `${g.name}: ${g.role}` : hover === 'router' ? (VERD.profile().id === 'dt' ? 'Router: bramki × suma punktów macierzy Daytrading 0–100 (A+ ≥ 85 pełne ryzyko · B 70–84 połowa ryzyka · poniżej 70, weto albo zamknięta bramka — bez transakcji)' : VERD.profile().id === 'pa' ? 'Router: suma punktów macierzy Price Action 0–100 (A+ ≥ 85 pełne ryzyko · B 70–84 połowa ryzyka · poniżej 70, weto albo lokalizacja < 40 — bez transakcji · BLOKADA, gdy Tarcza < 30)' : 'Router: składa oceny agentów w werdykt 0–100 (ALERT ≥ 70 · OBSERWUJ 45–69 · POMIŃ < 45 · BLOKADA, gdy Tarcza < 30)')
          : hover && hover.startsWith('card:') ? 'Pokaż sieć dla ' + hover.slice(5) : hover ? 'Wejście: ' + IN.find(n => 'in:' + n.id === hover).name : 'przeciągnij: obrót'; });
      O.cv.addEventListener('pointerup', e => { const [x, y] = pos(e); if (drag && !drag.moved) { const k = pick(x, y); if (k && k.startsWith('card:')) UI.setFocus(k.slice(5)); } drag = null; });
      O.cv.addEventListener('pointerleave', () => { hover = null; drag = null; });
      for (const a of S.assets) { hist[a.sym] = []; spk[a.sym] = {}; }
      SIM.on('verdict', () => { const now = Date.now();
        for (const a of S.assets) { const h = hist[a.sym]; h.push({ t: now, ...a.ind }); while (h.length > 1 && now - h[0].t > 60000) h.shift();
          const o = VERD.by[a.sym]; if (!o || !o.inputs) continue;
          for (const n of IN) { const arr = spk[a.sym][n.id] || (spk[a.sym][n.id] = []); arr.push(inputVal(o, a, n.id).bar); if (arr.length > 120) arr.shift(); } }
        const o = VERD.by[UI.focus]; if (o && lastDec[UI.focus] && lastDec[UI.focus] !== o.decision) pulse.router = 1;
        for (const s in VERD.by) lastDec[s] = VERD.by[s].decision;
        if (!root.closest('.panel').hidden) render(); });
      SIM.on('signal', s => { if (s.sym === UI.focus) { flash = 1; flashC = s.side === 'BUY' ? C.buy : C.sell; } });
      UI.onFocus(() => { packets = []; render(); });
      SIM.on('netprofile', () => { IN = VERD.inputs(); packets = []; for (const a of S.assets) spk[a.sym] = {}; render(); });
      render();
    },
    frame(now, dt) {
      const w = O.w, h = O.h, t = now / 1000; ctx.clearRect(0, 0, w, h);
      const a = S.asset(UI.focus), o = VERD.by[UI.focus];
      if (!a || !o || !o.agents) { ctx.fillStyle = C.dim; ctx.font = `500 11px ${FONT}`; ctx.fillText('czekam na pierwszą ocenę…', 12, 24); return; }
      G = geo(w, h); const fs = G.narrow ? 9.5 : 10.5, A = o.agents, dirC = o.dir > 0 ? C.buy : C.sell;
      if (!drag) yaw += dt * 0.18; flash = Math.max(0, flash - dt * 0.6); pulse.router = Math.max(0, (pulse.router || 0) - dt * 0.8);
      for (const k in pulse) if (k !== 'router') pulse[k] = Math.max(0, pulse[k] - dt * 1.2);
      const hvIn = hover && hover.startsWith('in:') ? hover.slice(3) : null, hvAg = hover && hover.startsWith('ag:') ? hover.slice(3) : null;
      // nagłówki
      ctx.textBaseline = 'top'; ctx.font = `600 9px ${FONT}`; ctx.fillStyle = C.dim;
      ctx.textAlign = 'left'; ctx.fillText('WEJŚCIA · ' + UI.focus + ' · ' + VERD.profile().name, 8, 5);
      ctx.textAlign = 'center'; ctx.fillText('POWŁOKA AGENTÓW · otwór = Router', P.cx, 5);
      ctx.textAlign = 'right'; ctx.fillText('WERDYKTY · wszystkie pary', w - 8, 5);
      // poświata za torusem
      const gl = ctx.createRadialGradient(P.cx, P.cy, 0, P.cx, P.cy, P.k * 1.7);
      gl.addColorStop(0, hexA(vc(o.verdict), 0.10 + pulse.router * 0.15)); gl.addColorStop(0.55, 'rgba(76,201,240,0.04)'); gl.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gl; ctx.fillRect(G.xIn, 0, G.xOut - G.xIn, h);
      // linie wejście → sektor agenta (przez punkt na powierzchni torusa)
      const anchor = g => { const k = sector(g), u = SECU(k); let best = null;
        for (const dv of [0, 1.2, -1.2, 2.4, -2.4, 3.14]) { const q = proj(...tor(u, dv)); if (!best || q[2] < best[2]) best = q; } return best; };
      const anc = {}; for (const g of AGS) anc[g] = anchor(g);
      ctx.lineCap = 'round';
      for (const r of G.rows) { const n = r.n, rel = !hvIn || hvIn === n.id;
        for (const g of n.to) { const c = contrib(o, a, n.id, g), m = Math.min(1, g === 'tarcza' ? Math.abs(c) * 1.6 : Math.abs(c) * (g === 'przewaga' ? 1 : 2.2));
          const col = g === 'tarcza' ? C.warn : c >= 0 ? dirC : '#7d8aa3', B = anc[g], A0 = { x: r.x + 6, y: r.y };
          const c1x = A0.x + (B[0] - A0.x) * 0.45, c2x = B[0] - (B[0] - A0.x) * 0.25;
          ctx.strokeStyle = hexA(col, (0.06 + m * 0.55 + flash * 0.3) * (rel ? 1 : 0.15) * (hvAg && hvAg !== g ? 0.3 : 1)); ctx.lineWidth = 0.5 + m * 2.4;
          ctx.beginPath(); ctx.moveTo(A0.x, A0.y); ctx.bezierCurveTo(c1x, A0.y, c2x, B[1], B[0], B[1]); ctx.stroke();
          if (m > 0.03 && Math.random() < (0.3 + m * 4) * dt && packets.length < 220) packets.push({ r, g, u: 0, sp: 0.4 + m * 0.8, col }); } }
      for (let j = packets.length - 1; j >= 0; j--) { const p = packets[j]; p.u += p.sp * dt; const B = anc[p.g];
        if (p.u >= 1) { pulse['ag:' + p.g] = Math.min(1, (pulse['ag:' + p.g] || 0) + 0.15); packets.splice(j, 1); continue; }
        const A0 = { x: p.r.x + 6, y: p.r.y }, c1x = A0.x + (B[0] - A0.x) * 0.45, c2x = B[0] - (B[0] - A0.x) * 0.25, u = p.u, iu = 1 - u;
        const x = iu ** 3 * A0.x + 3 * iu * iu * u * c1x + 3 * iu * u * u * c2x + u ** 3 * B[0], y = iu ** 3 * A0.y + 3 * iu * iu * u * A0.y + 3 * iu * u * u * B[1] + u ** 3 * B[1];
        ctx.globalAlpha = !hvIn || hvIn === p.r.n.id ? 0.95 : 0.15; ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 6.283); ctx.fill(); }
      ctx.globalAlpha = 1;
      // punkty torusa (od najdalszych)
      const pts = [];
      for (const p of TP) { const g = AGS[p.sec], v = A[g] ?? 50, str = agStr(g, v);
        const br = 1 + Math.sin(t * 1.4 + p.s) * 0.015 + (pulse['ag:' + g] || 0) * 0.04, [x, y, z] = tor(p.u, p.v, RN * br), q = proj(x, y, z);
        pts.push([q[0], q[1], q[2], q[3], g, v, str, p]); }
      pts.sort((A1, B1) => B1[2] - A1[2]);
      for (const [x, y, z, s, g, v, str, p] of pts) {
        const depth = Math.max(0, Math.min(1, (1.6 - z) / 3.2)), hl = hvAg ? (g === hvAg ? 1 : 0.35) : 1;
        const tw = 0.6 + 0.4 * Math.sin(t * 2 + p.s * 3), mix = Math.min(1, 0.25 + str * 0.9);
        ctx.fillStyle = mix > 0.35 ? hexA(agCol(g, v), (0.25 + depth * 0.75) * tw * hl * Math.max(0.6, mix)) : `rgba(150,190,255,${((0.18 + depth * 0.65) * tw * hl).toFixed(3)})`;
        const sz = (1 + depth * 1.8) * s; ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz); }
      // igły sektorów (siła agenta) i etykiety
      labels = [];
      AGS.forEach((g, k) => { const v = A[g] ?? 50, str = agStr(g, v), col = agCol(g, v), u0 = SECU(k);
        const n = Math.round(4 + str * 16);
        for (let i = 0; i < n; i++) { const u = u0 + (i / n - 0.5) * 0.8, vv = (Math.sin(i * 12.9898) * 0.5) * 1.2, L = RN * (0.25 + str * 1.3) * (0.6 + 0.4 * Math.sin(t * 3 + i));
          const b = tor(u, vv), e = tor(u, vv, RN + L), pb = proj(...b), pe = proj(...e), depth = Math.max(0, Math.min(1, (1.6 - pe[2]) / 3.2));
          ctx.strokeStyle = hexA(col, (0.15 + depth * 0.6) * (hvAg && hvAg !== g ? 0.3 : 1)); ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(pb[0], pb[1]); ctx.lineTo(pe[0], pe[1]); ctx.stroke(); }
        const lp = proj(...tor(u0, Math.PI / 2, RN * 1.9)); labels.push({ g, x: lp[0], y: lp[1], z: lp[2], v, col }); });
      // etykiety agentów (z przodu jaśniejsze)
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const l of labels) { const depth = Math.max(0.35, Math.min(1, (1.6 - l.z) / 3.2)), on = hvAg === l.g;
        ctx.font = `600 ${fs - 0.5}px ${FONT}`; ctx.fillStyle = hexA(on ? '#ffffff' : '#d7e0ef', depth); ctx.fillText(agName(l.g), l.x, l.y - 7);
        ctx.font = `800 ${fs + 1}px ${FONT}`; ctx.fillStyle = hexA(l.col, depth); ctx.fillText(String(l.v), l.x, l.y + 6); }
      // Router w otworze
      { const v = o.verdict, col = vc(v), rr = P.k * 0.26, br = 1 + Math.sin(t * 2.2) * 0.03;
        ctx.strokeStyle = '#1c2537'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(P.cx, P.cy, rr * br, 0, 6.283); ctx.stroke();
        ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(P.cx, P.cy, rr * br, -Math.PI / 2, -Math.PI / 2 + v / 100 * 6.283); ctx.stroke();
        ctx.fillStyle = col; ctx.font = `800 ${rr > 24 ? 20 : 15}px ${FONT}`; ctx.fillText(String(v), P.cx, P.cy - 4);
        ctx.font = `700 ${fs - 1.5}px ${FONT}`; ctx.fillStyle = o.decision === 'BLOKADA' ? C.sell : o.decision === 'POMIŃ' ? C.dim : col; ctx.fillText(o.decision, P.cx, P.cy + rr * 0.45);
        ctx.fillStyle = dirC; ctx.fillText(o.dir > 0 ? '▲ KUP' : '▼ SPRZEDAJ', P.cx, P.cy - rr * 0.62);
        if (flash > 0) { ctx.strokeStyle = hexA(flashC, flash * 0.8); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(P.cx, P.cy, P.k * (1.1 + (1 - flash) * 0.5), P.k * (1.1 + (1 - flash) * 0.5) * Math.cos(pitch) + 6, 0, 0, 6.283); ctx.stroke();
          ctx.fillStyle = hexA(flashC, flash); ctx.font = `800 ${fs}px ${FONT}`; ctx.fillText('SYGNAŁ ' + (flashC === C.buy ? 'KUP' : 'SPRZEDAJ'), P.cx, P.cy - P.k * 0.95); } }
      // wejścia: nazwa, wartość, mini-wykres
      for (const r of G.rows) { const n = r.n, v = inputVal(o, a, n.id), on = hvIn === n.id, y = r.y, two = r.rowH > 24;
        if (on) { ctx.fillStyle = '#ffffff0d'; ctx.fillRect(2, y - r.rowH / 2 + 1, r.x + 4, r.rowH - 2); }
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.font = `500 ${fs - 0.5}px ${FONT}`; ctx.fillStyle = '#aab6cc'; ctx.fillText(n.name, 8, two ? y - 6 : y);
        ctx.textAlign = 'right'; ctx.font = `600 ${fs - 0.5}px ${FONT}`; ctx.fillStyle = v.col; ctx.fillText(v.txt, r.x - 8, two ? y - 6 : y);
        if (two) spark(8, y + 1, r.x - 16, Math.min(12, r.rowH - 14), (spk[UI.focus] || {})[n.id], hexA(v.col === C.dim ? '#7d8aa3' : v.col === C.ink ? '#7d8aa3' : v.col, 0.85));
        ctx.fillStyle = '#0c1019'; ctx.strokeStyle = hexA(v.col === C.dim || v.col === C.ink ? '#7d8aa3' : v.col, 0.8); ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(r.x + 6, y, 3.5, 0, 6.283); ctx.fill(); ctx.stroke(); }
      // werdykty wszystkich par po prawej + linia z torusa do wybranej
      // najwyżej 12 kart (z instrumentami dodatkowymi lista bywa długa): najwyższe werdykty + zawsze wybrana para
      let L = VERD.list(); if (L.length > 12) { const f = L.find(q => q.sym === UI.focus); L = L.slice(0, 12); if (f && !L.includes(f)) L[11] = f; }
      const cw = w - G.xOut - 10, chh = Math.min(34, (G.H - 6) / L.length - 4); cards = [];
      L.forEach((q, i) => { const x = G.xOut + 2, y = G.top + 4 + i * (chh + 4), foc = q.sym === UI.focus, col = vc(q.verdict), hv = hover === 'card:' + q.sym;
        cards.push({ sym: q.sym, x, y, w: cw, h: chh });
        ctx.fillStyle = foc ? hexA(col, 0.14) : hv ? '#141b29' : '#0f1522'; ctx.strokeStyle = foc ? col : '#1c2537'; ctx.lineWidth = foc ? 1.4 : 1;
        ctx.beginPath(); ctx.roundRect(x, y, cw, chh, 5); ctx.fill(); ctx.stroke();
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.font = `700 ${fs - 0.5}px ${FONT}`; ctx.fillStyle = C.asset[q.sym] || C.ink; ctx.fillText(q.sym, x + 7, y + chh * (chh > 26 ? 0.33 : 0.5));
        ctx.textAlign = 'right'; ctx.font = `800 ${fs + 1}px ${FONT}`; ctx.fillStyle = col; ctx.fillText(String(q.verdict), x + cw - 7, y + chh / 2);
        if (chh > 26) { ctx.textAlign = 'left'; ctx.font = `600 ${fs - 2}px ${FONT}`; ctx.fillStyle = q.decision === 'BLOKADA' ? C.sell : q.decision === 'POMIŃ' ? C.dim : col;
          ctx.fillText(`${q.decision} · ${q.dir > 0 ? '▲ KUP' : '▼ SPRZ.'}`, x + 7, y + chh * 0.72); }
        if (foc) { const sp = proj(...tor(-yaw, 0, RN)); let best = sp; for (let k = 0; k < 24; k++) { const q2 = proj(...tor(k / 24 * 6.283, 0, RN)); if (q2[0] > best[0]) best = q2; }
          const ex = best[0] + 4, ey = best[1]; ctx.strokeStyle = hexA(col, 0.55 + pulse.router * 0.4); ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(ex, ey); ctx.bezierCurveTo(ex + (x - ex) * 0.6, ey, x - (x - ex) * 0.3, y + chh / 2, x - 1, y + chh / 2); ctx.stroke();
          const u = (t * 0.6) % 1; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(ex + (x - ex) * u, ey + (y + chh / 2 - ey) * (u * u * (3 - 2 * u)), 2, 0, 6.283); ctx.fill(); } });
      // stopka
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.font = `500 9px ${FONT}`; ctx.fillStyle = C.dim;
      const P2 = o.probs || { tp: 0, sl: 0 };
      if (w > 480) ctx.fillText(`kolor kierunku = za werdyktem · szary = przeciw · żółty = ryzyko · ${VERD.profile().id === 'pa' ? 'punkty kategorii macierzy PA' : VERD.profile().id === 'dt' ? 'punkty kategorii macierzy Daytrading' : `szansa TP ${Math.round(P2.tp * 100)}% / SL ${Math.round(P2.sl * 100)}% (model MC)`}${S.mode === 'sim' ? ' · dane: SYMULACJA' : ''} · przeciągnij: obrót`, 8, h - 2);
    }
  });
}
