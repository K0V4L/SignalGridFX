/* Panel: Orb — chmura cząstek; każda para walutowa to jasny punkt wewnątrz kuli, połączony liniami z obserwowanymi wskaźnikami.
   Odległość od środka i wielkość punktu = werdykt 0–100, półkula = kierunek (góra KUP, dół SPRZEDAJ),
   linia = wpływ wskaźnika (grubość/jasność = siła, kolor = znak), pakiety płyną po liniach do instrumentu.
   Przeciągnij, aby obrócić; najedź lub kliknij instrument, aby go wyróżnić. */
{
  let O, ctx, S;
  const NI = INDICATORS.length, ND = 900;
  const SHORT = ['RSI', 'MACD', 'MOM', 'Z-SC', 'ATR', 'TRND'];
  const FONT = '"JetBrains Mono",ui-monospace,monospace';
  const vc = v => v >= 70 ? C.buy : v >= 45 ? C.warn : C.sell;
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`; };
  // pył: punkty na sferze Fibonacciego z lekkim szumem promienia
  const dx = new Float32Array(ND), dy = new Float32Array(ND), dz = new Float32Array(ND), dr = new Float32Array(ND), dp = new Float32Array(ND);
  for (let i = 0; i < ND; i++) {
    const y = 1 - (i + 0.5) / ND * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963;
    dx[i] = Math.cos(th) * r; dy[i] = y; dz[i] = Math.sin(th) * r; dr[i] = 0.92 + Math.random() * 0.16; dp[i] = Math.random() * 6.28;
  }
  // węzły wskaźników: pierścień pochylony wokół kuli
  const ix = new Float32Array(NI), iy = new Float32Array(NI), iz = new Float32Array(NI);
  for (let k = 0; k < NI; k++) { const t = k / NI * Math.PI * 2; ix[k] = Math.cos(t) * 1.22; iy[k] = Math.sin(t) * 0.38; iz[k] = Math.sin(t) * 1.16; }
  // instrumenty: płynne pozycje 3D
  const inst = {};
  let yaw = 0, pitch = -0.32, spin = 0.12, drag = null, hover = null, pinned = null, focusT = 0, focusIdx = 0, waves = [], packets = [];
  const proj = { cx: 0, cy: 0, R: 1, f: 3.2 };
  function P(x, y, z) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
    const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    const s = proj.f / (proj.f + z2);
    return [proj.cx + x1 * s * proj.R, proj.cy - y2 * s * proj.R, z2, s];
  }
  function target(a, i) {
    const v = VERD.by[a.sym], ver = v ? v.verdict : 50, dir = v ? v.dir : 1;
    const ang = i / S.assets.length * Math.PI * 2 + 0.4;
    const r = 0.18 + 0.62 * ver / 100, lat = dir * (0.18 + 0.5 * Math.min(1, Math.abs(a.score) * 1.6));
    const c = Math.cos(lat);
    return [Math.cos(ang) * c * r, Math.sin(lat) * r * 1.1, Math.sin(ang) * c * r, ver];
  }
  const focusSym = () => pinned || hover || (S.assets[focusIdx % S.assets.length] || {}).sym;
  Panels.register('orb', {
    init(body, sim) {
      S = sim; O = UI.canvas(body); ctx = O.ctx; O.cv.style.cursor = 'grab'; O.cv.setAttribute('role', 'img');
      O.cv.setAttribute('aria-label', 'Orb: pary walutowe w chmurze cząstek połączone ze wskaźnikami; odległość od środka to werdykt 0–100');
      S.assets.forEach((a, i) => { const t = target(a, i); inst[a.sym] = { x: t[0], y: t[1], z: t[2], v: t[3], sx: 0, sy: 0, s: 1, pulse: 0 }; });
      SIM.on('signal', sig => { const o = inst[sig.sym]; if (o) { o.pulse = 1; waves.push({ sym: sig.sym, t: 0, c: sig.side === 'BUY' ? C.buy : C.sell }); if (waves.length > 12) waves.shift(); } });
      const pos = e => { const r = O.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const pick = (x, y) => { let best = null, bd = 22 * 22; for (const k in inst) { const o = inst[k], d = (o.sx - x) ** 2 + (o.sy - y) ** 2; if (d < bd) { bd = d; best = k; } } return best; };
      O.cv.addEventListener('pointerdown', e => { const [x, y] = pos(e); drag = { x, y, yaw, pitch, moved: false }; O.cv.setPointerCapture(e.pointerId); O.cv.style.cursor = 'grabbing'; });
      O.cv.addEventListener('pointermove', e => {
        const [x, y] = pos(e);
        if (drag) { if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 3) drag.moved = true; yaw = drag.yaw + (x - drag.x) * 0.008; pitch = clamp(drag.pitch + (y - drag.y) * 0.006, -1.2, 1.2); }
        else hover = pick(x, y);
      });
      const up = e => { if (drag && !drag.moved) { const [x, y] = pos(e), k = pick(x, y); pinned = k && k !== pinned ? k : null; } drag = null; O.cv.style.cursor = 'grab'; };
      O.cv.addEventListener('pointerup', up); O.cv.addEventListener('pointercancel', () => { drag = null; });
      O.cv.addEventListener('pointerleave', () => { hover = null; });
    },
    frame(now, dt) {
      const w = O.w, h = O.h, t = now / 1000;
      proj.cx = w / 2; proj.cy = h / 2 + (h > 260 ? 8 : 14); proj.R = Math.max(40, Math.min(w * 0.36, h * 0.38));
      if (!drag) yaw += spin * dt;
      focusT += dt; if (focusT > 6) { focusT = 0; focusIdx++; }
      ctx.clearRect(0, 0, w, h);
      // poświata
      const g = ctx.createRadialGradient(proj.cx, proj.cy, 0, proj.cx, proj.cy, proj.R * 1.5);
      g.addColorStop(0, 'rgba(143,123,255,0.10)'); g.addColorStop(0.6, 'rgba(76,201,240,0.04)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      const fs = focusSym();
      // pył
      for (let i = 0; i < ND; i++) {
        const br = dr[i] + Math.sin(t * 0.7 + dp[i]) * 0.02;
        const p = P(dx[i] * br, dy[i] * br, dz[i] * br), depth = (1 - p[2]) / 2;
        const tw = 0.5 + 0.5 * Math.sin(t * 1.3 + dp[i] * 3);
        ctx.fillStyle = dy[i] > 0 ? `rgba(160,215,255,${(0.08 + depth * 0.38 * (0.6 + 0.4 * tw)).toFixed(3)})` : `rgba(200,180,255,${(0.07 + depth * 0.34 * (0.6 + 0.4 * tw)).toFixed(3)})`;
        const sz = 0.6 + depth * 1.1 * p[3];
        ctx.fillRect(p[0] - sz / 2, p[1] - sz / 2, sz, sz);
      }
      // równik (granica KUP/SPRZEDAJ)
      ctx.strokeStyle = 'rgba(108,122,147,0.22)'; ctx.lineWidth = 1; ctx.setLineDash([3, 5]); ctx.beginPath();
      for (let k = 0; k <= 64; k++) { const a = k / 64 * Math.PI * 2, p = P(Math.cos(a), 0, Math.sin(a)); k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
      ctx.stroke(); ctx.setLineDash([]);
      // węzły wskaźników
      const nodes = []; for (let k = 0; k < NI; k++) nodes.push(P(ix[k], iy[k], iz[k]));
      // instrumenty: ruch do celu
      S.assets.forEach((a, i) => { const o = inst[a.sym], tg = target(a, i), q = 1 - Math.exp(-dt * 2.2);
        o.x += (tg[0] - o.x) * q; o.y += (tg[1] - o.y) * q; o.z += (tg[2] - o.z) * q; o.v += (tg[3] - o.v) * q; o.pulse = Math.max(0, o.pulse - dt * 0.8); });
      // linie instrument → wskaźniki
      const ip = {}; for (const a of S.assets) { const o = inst[a.sym]; const p = P(o.x, o.y, o.z); o.sx = p[0]; o.sy = p[1]; o.s = p[3]; ip[a.sym] = p; }
      ctx.lineCap = 'round';
      for (const a of S.assets) {
        const p = ip[a.sym], foc = a.sym === fs;
        for (let k = 0; k < NI; k++) {
          const v = a.ind[INDICATORS[k]], m = Math.abs(v); if (!foc && m < 0.25) continue;
          const n = nodes[k];
          ctx.strokeStyle = hexA(v >= 0 ? C.buy : C.sell, foc ? 0.18 + m * 0.6 : m * 0.12);
          ctx.lineWidth = foc ? 0.6 + m * 2.2 : 0.6;
          const mx = (p[0] + n[0]) / 2 + (proj.cx - (p[0] + n[0]) / 2) * 0.12, my = (p[1] + n[1]) / 2 + (proj.cy - (p[1] + n[1]) / 2) * 0.12;
          ctx.beginPath(); ctx.moveTo(n[0], n[1]); ctx.quadraticCurveTo(mx, my, p[0], p[1]); ctx.stroke();
          if (foc && Math.random() < m * dt * 6 && packets.length < 160) packets.push({ sym: a.sym, k, u: 0, sp: 0.5 + m * 1.2, c: v >= 0 ? C.buy : C.sell });
        }
      }
      // pakiety
      for (let j = packets.length - 1; j >= 0; j--) {
        const pk = packets[j]; pk.u += pk.sp * dt; if (pk.u >= 1 || pk.sym !== fs) { packets.splice(j, 1); continue; }
        const n = nodes[pk.k], p = ip[pk.sym], u = pk.u;
        const mx = (p[0] + n[0]) / 2 + (proj.cx - (p[0] + n[0]) / 2) * 0.12, my = (p[1] + n[1]) / 2 + (proj.cy - (p[1] + n[1]) / 2) * 0.12;
        const x = (1 - u) * (1 - u) * n[0] + 2 * (1 - u) * u * mx + u * u * p[0], y = (1 - u) * (1 - u) * n[1] + 2 * (1 - u) * u * my + u * u * p[1];
        ctx.fillStyle = pk.c; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
      }
      // węzły wskaźników (rysowane po liniach)
      ctx.font = `600 9.5px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const fa = S.asset(fs);
      for (let k = 0; k < NI; k++) {
        const n = nodes[k], v = fa ? fa.ind[INDICATORS[k]] : 0, a = 0.35 + 0.65 * (1 - n[2]) / 2;
        ctx.fillStyle = '#0c1019'; ctx.strokeStyle = hexA(v >= 0 ? C.buy : C.sell, a * (0.3 + Math.abs(v) * 0.7)); ctx.lineWidth = 1.4;
        const nr = clamp(proj.R / 9, 6, 11) * n[3]; ctx.beginPath(); ctx.arc(n[0], n[1], nr, 0, 6.283); ctx.fill(); ctx.stroke();
        ctx.fillStyle = `rgba(215,224,239,${a.toFixed(3)})`; ctx.fillText(SHORT[k], n[0], n[1] - nr - 6);
        ctx.fillStyle = hexA(v >= 0 ? C.buy : C.sell, a); if (nr > 9) { ctx.font = `600 8.5px ${FONT}`; ctx.fillText((v >= 0 ? '+' : '') + v.toFixed(2), n[0], n[1] + 0.5); } ctx.font = `600 9.5px ${FONT}`;
      }
      // fale po sygnałach
      for (let j = waves.length - 1; j >= 0; j--) { const wv = waves[j]; wv.t += dt; if (wv.t > 1.6) { waves.splice(j, 1); continue; }
        const o = inst[wv.sym]; ctx.strokeStyle = hexA(wv.c, 0.7 * (1 - wv.t / 1.6)); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(o.sx, o.sy, 6 + wv.t * 46, 0, 6.283); ctx.stroke(); }
      // instrumenty (od najdalszego)
      const order = S.assets.map(a => a.sym).sort((x, y) => ip[y][2] - ip[x][2]);
      for (const sym of order) {
        const o = inst[sym], p = ip[sym], col = vc(o.v), foc = sym === fs, r = (3 + o.v / 100 * 7) * p[3] * (foc ? 1.15 : 1);
        const gl = ctx.createRadialGradient(o.sx, o.sy, 0, o.sx, o.sy, r * 4 + o.pulse * 20);
        gl.addColorStop(0, hexA(col, 0.55 + o.pulse * 0.4)); gl.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(o.sx, o.sy, r * 4 + o.pulse * 20, 0, 6.283); ctx.fill();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(o.sx, o.sy, r, 0, 6.283); ctx.fill();
        ctx.strokeStyle = C.asset[sym]; ctx.lineWidth = foc ? 2 : 1.2; ctx.beginPath(); ctx.arc(o.sx, o.sy, r + 2.5, 0, 6.283); ctx.stroke();
        ctx.font = `700 ${foc ? 11 : 10}px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = foc ? '#fff' : 'rgba(215,224,239,0.8)';
        ctx.fillText(sym, o.sx + r + 6, o.sy - 5); ctx.fillStyle = col; ctx.fillText(String(Math.round(o.v)), o.sx + r + 6, o.sy + 7);
      }
      // HUD
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = `600 10px ${FONT}`; ctx.fillStyle = C.dim;
      const wide = w > 460 && h > 260;
      ctx.fillText(`${S.assets.length} par · ${NI} wskaźników`, 12, 10);
      if (wide) ctx.fillText('góra: KUP · dół: SPRZEDAJ · dalej od środka = wyższy werdykt', 12, 24);
      const v = VERD.by[fs];
      if (v) {
        ctx.textAlign = 'right'; ctx.font = `700 13px ${FONT}`; ctx.fillStyle = C.asset[fs]; ctx.fillText(fs + (pinned ? ' · przypięty' : ''), w - 12, 10);
        ctx.font = `800 22px ${FONT}`; ctx.fillStyle = vc(v.verdict); ctx.fillText(String(v.verdict), w - 12, 26);
        ctx.font = `600 10px ${FONT}`; ctx.fillStyle = C.ink; ctx.fillText(`${v.decision} · ${v.dir > 0 ? 'KUP' : 'SPRZEDAJ'}`, w - 12, 52);
      }
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillStyle = C.dim; ctx.font = `500 10px ${FONT}`;
      if (wide) ctx.fillText('przeciągnij: obrót · klik: przypnij parę', 12, h - 8);
    }
  });
}
