/* Panel: Wykres — świece wybranej pary (ceny bid), EMA20 i EMA50, znaczniki sygnałów,
   linie SL/TP ostatniego sygnału, zlecenia oczekujące z konta (linia z przyciskiem ✕ = skasuj, z potwierdzeniem) i bieżące bid/ask. Zakładki u góry przełączają parę, drugi rząd — interwał wykresu
   (1m…1M, shared/charttf.js). Interwał wykresu służy tylko do oglądania: sygnały liczą się dalej na interwałach strategii.
   15m to te same świece, na których działa Swing H4; inne interwały aplikacja pobiera z cTradera osobno
   (3h i 3D sklejone z H1 i D1), a w symulacji są wygenerowane. */
{
  let O, ctx, tabs, cwEl, last = 0, tf = CHART_TF.DEFAULT;
  // zlecenia oczekujące z konta cTrader (proces główny → SG_ORDERS); hits = miejsca przycisków ✕ z ostatniego rysowania
  let orders = [], hits = [], hover = null; const busy = new Set();
  window.SG_ORDERS = list => { orders = Array.isArray(list) ? list : []; for (const id of busy) if (!orders.some(o => o.id === id)) busy.delete(id); draw(); };
  const N_MIN = 20, N_MAX = 350, cache = {}; let N = 90; // N: ile świec widać (kółko myszy nad wykresem zmienia)
  try { const v = +localStorage.getItem('sgfx-wykres-n'); if (v >= N_MIN && v <= N_MAX) N = v; } catch (e) {}
  // cache[sym|tf] = { bars, at, busy, err, sim, count, full }; off: o ile świec wykres jest przewinięty w przeszłość (0 = teraz)
  const H_MAX = 3000, WARM = 60, anchor = { key: '', t: 0 }; let off = 0;
  try { const v = localStorage.getItem('sgfx-wykres-tf'); if (v && CHART_TF.BY[v]) tf = v; } catch (e) {}
  UI.css('ch-css', `.ch-t{position:absolute;left:0;right:0;top:0;display:flex;gap:4px;padding:6px 8px;flex-wrap:wrap;z-index:2;align-items:center}
.ch-t button{font:600 10.5px var(--mono);color:var(--dim);background:#111827;border:1px solid var(--line);border-radius:6px;padding:3px 7px;cursor:pointer}
.ch-t button.on{color:var(--ink);border-color:var(--acc)}.ch-t button:focus-visible{outline:2px solid var(--acc)}
.ch-t .ch-sep{flex-basis:100%;height:0}.ch-t button[data-tf]{padding:3px 6px}
.ch-c{position:absolute;left:0;right:0;bottom:0;top:34px}`);
  const native = id => { const x = CHART_TF.BY[id]; return x.n === 1 && x.base === SIM.tf; }; // te same świece co sygnały
  const liveFx = () => SIM.mode === 'live' && window.fx && typeof window.fx.chart === 'function';
  // symulacja: losowe świece kończące się na bieżącej cenie, z czasem dopasowanym do symulowanych świec M15
  function simSeries(a, id) {
    const x = CHART_TF.BY[id], n = 450, v = a.vol * Math.sqrt(x.ms / (15 * 60e3)), ref = (a.cur || a.bars[a.bars.length - 1] || { t: Date.now() }).t;
    let tEnd = Math.floor(ref / x.ms) * x.ms; if (x.base === 'MN1') { const d = new Date(ref); tEnd = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }
    const out = []; let c = a.bid;
    for (let i = 0; i < n; i++) {
      const t = x.base === 'MN1' ? (d => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1))(new Date(tEnd)) : tEnd - i * x.ms;
      const o = c - UI.gauss() * v, h = Math.max(o, c) + Math.abs(UI.gauss()) * v * 0.5, l = Math.min(o, c) - Math.abs(UI.gauss()) * v * 0.5;
      out.unshift({ t, o, h, l, c }); c = o;
    }
    const lb = out[out.length - 1]; lb.c = a.bid; lb.h = Math.max(lb.h, a.bid); lb.l = Math.min(lb.l, a.bid);
    return { bars: out, at: Date.now(), sim: true };
  }
  // symulacja: dokleja starsze losowe świece z przodu (przy przewijaniu w przeszłość)
  function simOlder(a, id, e, n) {
    const x = CHART_TF.BY[id], v = a.vol * Math.sqrt(x.ms / (15 * 60e3)); let c = e.bars[0].o, t = e.bars[0].t; const add = [];
    for (let i = 0; i < n; i++) {
      t = x.base === 'MN1' ? (d => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))(new Date(t)) : t - x.ms;
      const o = c - UI.gauss() * v, h = Math.max(o, c) + Math.abs(UI.gauss()) * v * 0.5, l = Math.min(o, c) - Math.abs(UI.gauss()) * v * 0.5;
      add.unshift({ t, o, h, l, c }); c = o;
    }
    e.bars = add.concat(e.bars);
  }
  // want: ile świec potrzeba (widoczne + przewinięcie + rozbieg EMA); gdy brakuje, doczytujemy więcej historii
  function load(a, id, want) {
    const k = a.sym + '|' + id; let e = cache[k];
    if (!liveFx()) { if (!e || !e.sim) e = cache[k] = simSeries(a, id); if (want > e.bars.length && e.bars.length < H_MAX) simOlder(a, id, e, Math.min(H_MAX - e.bars.length, Math.max(200, want - e.bars.length))); return e; }
    if (e && e.sim) e = cache[k] = null;
    const x = CHART_TF.BY[id], every = x.ms <= 60e3 ? 20e3 : 60e3;
    if (!e) e = cache[k] = { bars: null, at: 0, count: 400 };
    const more = e.bars && !e.full && want > e.bars.length && e.count < H_MAX;
    if (more) e.count = Math.min(H_MAX, Math.max(e.count * 2, Math.ceil(want * 1.3)));
    if (!e.busy && (more || Date.now() - e.at > (e.err ? 15e3 : every))) {
      e.busy = true; e.at = Date.now(); const n = e.count;
      window.fx.chart(a.sym, id, n).then(b => { e.busy = false;
        if (Array.isArray(b) && b.length) { e.bars = b; e.err = null; if (b.length < n * 0.9) e.full = true; } else e.err = 'brak świec'; }) // mniej niż prośba = koniec historii u brokera
        .catch(err => { e.busy = false; e.err = err && err.message || 'błąd'; });
    }
    return e;
  }
  // cała seria do rysowania (od najstarszej do bieżącej); 15m z pamięci sygnałów, dopóki starcza historii
  function seriesFor(a) {
    const want = N + off + WARM;
    if (native(tf)) { const own = a.bars.concat(a.cur ? [a.cur] : []); if (want <= own.length || !liveFx()) return own; }
    const e = load(a, tf, want); if (!e.bars) return native(tf) ? a.bars.concat(a.cur ? [a.cur] : []) : null;
    if (e.sim) { const lb = e.bars[e.bars.length - 1]; lb.c = a.bid; lb.h = Math.max(lb.h, a.bid); lb.l = Math.min(lb.l, a.bid); }
    else CHART_TF.applyTick(tf, e.bars, a.bid, a.quoteT || Date.now());
    if (e.bars.length > H_MAX + 50) e.bars.splice(0, e.bars.length - H_MAX - 50);
    return e.bars;
  }
  // symulacja: nowa świeca na każdym zamknięciu symulowanej świecy (co 3 s)
  SIM.on('bar', () => { if (SIM.mode !== 'sim') return; for (const k in cache) { const e = cache[k]; if (!e || !e.sim) continue; const lb = e.bars[e.bars.length - 1];
    e.bars.push({ t: CHART_TF.nextStart(k.split('|')[1], lb.t), o: lb.c, h: lb.c, l: lb.c, c: lb.c }); if (e.bars.length > H_MAX + 50) e.bars.shift(); } });
  // MACD: linia = EMA(close, szybka) − EMA(close, wolna); sygnałowa = SMA(linia MACD, okres sygnału); histogram = linia − sygnałowa.
  // Ustawienia wg interwału: M1–M15 → 21, 31, 5 (mniej szumu; ustalone z użytkownikiem), od M30 wzwyż → standard 12, 26, 9.
  const macdCfg = id => CHART_TF.BY[id].ms <= 15 * 60e3 ? { f: 21, s: 31, g: 5 } : { f: 12, s: 26, g: 9 };
  function macdSeries(closes, P) {
    const ef = FX.ema(closes, P.f), es = FX.ema(closes, P.s), m = closes.map((_, i) => ef[i] - es[i]);
    const sg = P.g <= 1 ? m.slice() : FX.sma(m, P.g);
    return { m, sg, hist: m.map((v, i) => v - sg[i]) };
  }
  function drawMacd(all, end, nb, x, cw, L, R, top, bot, w) {
    const P = macdCfg(tf), M = macdSeries(all.map(b => b.c), P), st = end - nb;
    const m = M.m.slice(st, end), sg = M.sg.slice(st, end), hs = M.hist.slice(st, end), first = Math.max(0, P.s - 1 - st); // pierwsze świece bez pełnej historii pomijamy
    const vals = []; for (let i = first; i < nb; i++) for (const v of [m[i], sg[i], hs[i]]) if (isFinite(v)) vals.push(v);
    ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L, top - 2); ctx.lineTo(w - R, top - 2); ctx.stroke();
    ctx.font = '10px "JetBrains Mono",monospace'; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillStyle = C.dim;
    const parts = [[`MACD ${P.f},${P.s},${P.g}  `, C.dim], ['━ MACD  ', C.cyan], P.g > 1 ? ['━ sygnałowa (SMA)  ', C.warn] : ['sygnałowa = MACD przy okresie 1  ', C.dim], [P.g > 1 ? '▲▼ przecięcie linii  △▽ przecięcie zera' : '△▽ przecięcie zera', C.dim]];
    let lx = L + 2; for (const [t, col] of parts) { ctx.fillStyle = col; ctx.fillText(t, lx, top); lx += ctx.measureText(t).width; }
    if (!vals.length) return;
    const amp = Math.max(...vals.map(Math.abs)) || 1, t2 = top + 14, mid = (t2 + bot) / 2, ys = v => mid - v / amp * (bot - t2) / 2;
    // linia zero
    ctx.strokeStyle = C.grid; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(L, mid); ctx.lineTo(w - R, mid); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = C.dim; ctx.textBaseline = 'middle'; ctx.fillText('0', w - R + 4, mid);
    // histogram (przy sygnałowej 1 jest zerowy, bo sygnałowa = linia MACD)
    const bw = Math.max(1, cw * 0.6);
    for (let i = first; i < nb; i++) { const v = hs[i]; if (!isFinite(v) || !v) continue; const up = v >= 0, grow = i > 0 && Math.abs(v) >= Math.abs(hs[i - 1] || 0);
      ctx.fillStyle = (up ? C.buy : C.sell) + (grow ? 'cc' : '66'); const y0 = ys(v); ctx.fillRect(x(i) - bw / 2, Math.min(y0, mid), bw, Math.max(1, Math.abs(y0 - mid))); }
    // linie
    for (const [s, col] of [[m, C.cyan], [sg, C.warn]]) { if (P.g <= 1 && s === sg) continue; ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.beginPath(); let on = false;
      for (let i = first; i < nb; i++) { const v = s[i]; if (!isFinite(v)) { on = false; continue; } on ? ctx.lineTo(x(i), ys(v)) : ctx.moveTo(x(i), ys(v)); on = true; } ctx.stroke(); }
    // przecięcia: MACD × sygnałowa (wypełnione ▲ bycze / ▼ niedźwiedzie) oraz MACD × zero (puste — potwierdzenie impulsu)
    const tri = (i, upw, fill, yy) => { ctx.beginPath(); if (upw) { ctx.moveTo(x(i), yy - 5); ctx.lineTo(x(i) - 4, yy + 3); ctx.lineTo(x(i) + 4, yy + 3); } else { ctx.moveTo(x(i), yy + 5); ctx.lineTo(x(i) - 4, yy - 3); ctx.lineTo(x(i) + 4, yy - 3); } ctx.closePath();
      const col = upw ? C.buy : C.sell; if (fill) { ctx.fillStyle = col; ctx.fill(); } else { ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.stroke(); } };
    for (let i = Math.max(1, first + 1); i < nb; i++) {
      if (P.g > 1 && isFinite(hs[i]) && isFinite(hs[i - 1])) { if (hs[i - 1] <= 0 && hs[i] > 0) tri(i, true, true, ys(m[i]) + 9); else if (hs[i - 1] >= 0 && hs[i] < 0) tri(i, false, true, ys(m[i]) - 9); }
      if (m[i - 1] <= 0 && m[i] > 0) tri(i, true, false, mid + 9); else if (m[i - 1] >= 0 && m[i] < 0) tri(i, false, false, mid - 9);
    }
  }
  function draw() {
    hits = []; if (!ctx) return;
    const a = SIM.asset(UI.focus); if (!a) return;
    const w = O.w, h = O.h, X = CHART_TF.BY[tf], nat = native(tf), all = seriesFor(a);
    ctx.clearRect(0, 0, w, h);
    if (!all || all.length < 2) { const e = cache[a.sym + '|' + tf]; ctx.fillStyle = C.dim; ctx.font = '12px "JetBrains Mono",monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(e && e.err ? `Nie udało się pobrać świec ${X.name} z cTradera (${e.err}) — ponawiam…` : `Pobieram świece ${X.name} z cTradera…`, w / 2, h / 2); return; }
    // przewinięty widok stoi w miejscu, gdy z prawej dochodzą nowe świece
    const key = a.sym + '|' + tf, lastT = all[all.length - 1].t;
    if (anchor.key === key && off > 0 && lastT > anchor.t) { let k = 0; for (let i = all.length - 1; i >= 0 && all[i].t > anchor.t; i--) k++; off += k; }
    anchor.key = key; anchor.t = lastT;
    off = Math.max(0, Math.min(off, all.length - Math.min(N, all.length))); // nie dalej niż do najstarszej świecy
    const end = all.length - off, bars = all.slice(Math.max(0, end - N), end), live0 = off === 0;
    const c = all.map(b => b.c), e20 = FX.ema(c, 20).slice(end - bars.length, end), e50 = FX.ema(c, 50).slice(end - bars.length, end);
    const t0 = bars[0].t, sigAt = s => s.barT - FX.TF_MIN[s.tf || SIM.tf] * 60e3; // otwarcie świecy, na której powstał sygnał
    const idx = t => { if (t < t0) return -1; let i = bars.length - 1; while (i > 0 && bars[i].t > t) i--; return i; };
    const sig = SIM.signals.find(s => s.sym === a.sym);
    let lo = Math.min(...bars.map(b => b.l)), hi = Math.max(...bars.map(b => b.h));
    const tEnd = bars[bars.length - 1].t, inView = s => sigAt(s) >= t0 && sigAt(s) <= tEnd;
    if (sig && inView(sig)) { lo = Math.min(lo, sig.sl, sig.tp); hi = Math.max(hi, sig.sl, sig.tp); }
    if (live0) { lo = Math.min(lo, a.bid); hi = Math.max(hi, a.ask); }
    // zlecenia oczekujące tej pary: bliskie mieszczą się w skali, dalekie rysujemy przy krawędzi ze strzałką
    const mine = SIM.mode === 'live' ? orders.filter(o => o.sym === a.sym && o.price > 0) : [], span0 = hi - lo;
    for (const o of mine) if (o.price >= lo - span0 && o.price <= hi + span0) { lo = Math.min(lo, o.price); hi = Math.max(hi, o.price); }
    const pad = (hi - lo) * 0.06 || a.pip, R = 64, L = 8, T = 8, B = 18, cw = (w - L - R) / N, MH = Math.max(56, Math.round(h * 0.26)), HB = h - B - MH; // MH: wysokość panelu MACD
    const y = p => T + (hi + pad - p) / (hi - lo + 2 * pad) * (HB - T), x = i => L + (i + 0.5) * cw + (live0 ? N - bars.length : 0) * cw;
    // siatka
    ctx.font = '10px "JetBrains Mono",monospace'; ctx.fillStyle = C.dim; ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let k = 0; k <= 4; k++) { const p = lo - pad + (hi - lo + 2 * pad) * k / 4, yy = y(p); ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(w - R, yy); ctx.stroke(); ctx.fillText(p.toFixed(a.digits), w - R + 4, yy); }
    // świece
    bars.forEach((b, i) => { const up = b.c >= b.o, col = up ? C.buy : C.sell, xx = x(i);
      ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(xx, y(b.h)); ctx.lineTo(xx, y(b.l)); ctx.stroke();
      ctx.fillStyle = live0 && i === bars.length - 1 && (a.cur || !nat) ? col + '88' : col; const y0 = y(Math.max(b.o, b.c)), y1 = y(Math.min(b.o, b.c));
      ctx.fillRect(xx - Math.max(1, cw * 0.32), y0, Math.max(2, cw * 0.64), Math.max(1, y1 - y0)); });
    // EMA
    for (const [s, col] of [[e20, C.cyan], [e50, C.accent]]) { ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.beginPath(); s.forEach((v, i) => i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))); ctx.stroke(); }
    // sygnały
    for (const s of SIM.signals) { if (s.sym !== a.sym) continue; const i = idx(sigAt(s)); if (i < 0 || i >= bars.length) continue;
      const b = bars[i], buy = s.side === 'BUY', yy = buy ? y(b.l) + 10 : y(b.h) - 10;
      ctx.fillStyle = s.muted ? C.dim : buy ? C.buy : C.sell; ctx.beginPath();
      if (buy) { ctx.moveTo(x(i), yy - 6); ctx.lineTo(x(i) - 5, yy + 3); ctx.lineTo(x(i) + 5, yy + 3); } else { ctx.moveTo(x(i), yy + 6); ctx.lineTo(x(i) - 5, yy - 3); ctx.lineTo(x(i) + 5, yy - 3); }
      ctx.fill(); }
    // SL/TP ostatniego sygnału
    if (sig && inView(sig)) { for (const [p, col, lab] of [[sig.tp, C.buy, 'TP'], [sig.sl, C.sell, 'SL'], [sig.price, C.ink, 'wejście']]) {
      ctx.strokeStyle = col; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(L, y(p)); ctx.lineTo(w - R, y(p)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(lab, L + 4, y(p) - 7); } }
    // zlecenia oczekujące (tylko na prawdziwych danych): przerywana linia, opis i przycisk ✕ (kasowanie z potwierdzeniem)
    const yTop = T + 8, yBot = HB - 8, bw = 18;
    // opisy blisko siebie rozsuwamy (min. 17 px), linia zostaje na swojej cenie
    const ly = new Map(); let prev = -1e9;
    const ord = [...mine].sort((p, q) => y(p.price) - y(q.price));
    for (const o of ord) { const v = Math.max(UI.clamp(y(o.price), yTop, yBot), prev + 17); ly.set(o.id, v); prev = v; }
    prev = 1e9; for (const o of ord.reverse()) { const v = Math.min(ly.get(o.id), prev - 17, yBot); ly.set(o.id, v); prev = v; } // nie wychodź poza dół
    for (const o of mine) {
      const raw = y(o.price), yl = UI.clamp(raw, yTop, yBot), yy = ly.get(o.id), off = raw < yTop ? '↑ ' : raw > yBot ? '↓ ' : '', col = o.side === 'BUY' ? C.buy : C.sell, gone = busy.has(o.id);
      ctx.globalAlpha = gone ? 0.45 : 1;
      if (!off) { ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(L, yl); ctx.lineTo(w - R, yl); ctx.stroke(); ctx.setLineDash([]); }
      const size = o.lots != null ? (+o.lots.toFixed(2)).toLocaleString('pl-PL') + ' lot' : Math.round(o.units).toLocaleString('pl-PL') + ' j.';
      const txt = `${off}${o.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${o.type === 'STOP_LIMIT' ? 'STOP LIMIT' : o.type} ${size} @ ${UI.px(a, o.price)}${gone ? ' · kasuję…' : ''}`;
      ctx.font = '600 10px "JetBrains Mono",monospace'; const tw = ctx.measureText(txt).width + 10, bx = w - R - 4 - bw, lx = bx - 2 - tw;
      ctx.fillStyle = '#0b101a'; ctx.fillRect(lx, yy - 8, tw, 16); ctx.strokeStyle = col; ctx.strokeRect(lx + 0.5, yy - 7.5, tw - 1, 15);
      ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, lx + 5, yy + 0.5);
      const on = hover === o.id && !gone;
      ctx.fillStyle = on ? col : '#0b101a'; ctx.fillRect(bx, yy - 8, bw, 16); ctx.strokeStyle = col; ctx.strokeRect(bx + 0.5, yy - 7.5, bw - 1, 15);
      ctx.fillStyle = on ? '#07090f' : col; ctx.textAlign = 'center'; ctx.fillText('✕', bx + bw / 2, yy + 0.5);
      ctx.globalAlpha = 1;
      if (!gone) hits.push({ x0: bx, x1: bx + bw, y0: yy - 8, y1: yy + 8, id: o.id });
    }
    ctx.font = '10px "JetBrains Mono",monospace'; ctx.textBaseline = 'middle';
    // bid / ask
    for (const [p, col] of [[a.bid, C.sell], [a.ask, C.buy]]) { if (y(p) < T || y(p) > HB) continue; ctx.fillStyle = col; ctx.fillRect(w - R, y(p) - 7, R - 2, 14); ctx.fillStyle = '#07090f'; ctx.textAlign = 'left'; ctx.fillText(p.toFixed(a.digits), w - R + 3, y(p)); }
    drawMacd(all, end, bars.length, x, cw, L, R, HB + 4, h - B - 2, w);
    ctx.fillStyle = C.dim; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    const note = SIM.mode === 'live' ? (nat ? '' : ' · sygnały liczone na M15/M5') : nat ? ' (symulacja: świeca = 3 s)' : ' (symulacja: świece losowe)';
    if (!live0) { // przewinięte w przeszłość: zakres dat i podpowiedź powrotu
      const f = t => new Date(t).toLocaleString('pl-PL', X.ms >= 86400e3 ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const txt = `◀ ${f(t0)} – ${f(tEnd)} · o ${off} świec wstecz · dwuklik: teraz ▶`;
      ctx.font = '600 10px "JetBrains Mono",monospace'; const tw = ctx.measureText(txt).width + 12; ctx.fillStyle = '#0b101acc'; ctx.fillRect(L, T, tw, 17);
      ctx.fillStyle = C.warn; ctx.textBaseline = 'middle'; ctx.fillText(txt, L + 6, T + 9); ctx.font = '10px "JetBrains Mono",monospace'; ctx.textBaseline = 'bottom';
    }
    ctx.fillText(`${a.sym} · ${X.name}${note} · ${bars.length} świec · EMA20 ━ EMA50 ━ · ▲ KUP ▼ SPRZEDAJ (szare: wyciszone)${mine.length ? ' · ┅ zlecenia oczekujące (✕ = skasuj)' : ''}`, L, h - 2);
  }
  Panels.register('chart', {
    init(body) {
      tabs = document.createElement('div'); tabs.className = 'ch-t';
      tabs.innerHTML = SIM.assets.map(a => `<button type="button" data-s="${a.sym}">${a.sym}</button>`).join('') + '<span class="ch-sep" aria-hidden="true"></span>' +
        CHART_TF.LIST.map(x => `<button type="button" data-tf="${x.id}" title="Interwał wykresu: ${x.name}${x.n > 1 ? ' (sklejony z ' + x.n + ' świec ' + x.base + ')' : ''}">${x.label}</button>`).join('');
      const mark = () => tabs.querySelectorAll('button').forEach(b => { const on = b.dataset.s ? b.dataset.s === UI.focus : b.dataset.tf === tf; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      tabs.addEventListener('click', e => { const d = e.target.dataset || {};
        if (d.s) UI.setFocus(d.s);
        else if (d.tf && CHART_TF.BY[d.tf]) { tf = d.tf; off = 0; try { localStorage.setItem('sgfx-wykres-tf', tf); } catch (err) {} mark(); draw(); } });
      cwEl = document.createElement('div'); cwEl.className = 'ch-c'; body.append(tabs, cwEl); O = UI.canvas(cwEl); ctx = O.ctx;
      new ResizeObserver(() => { cwEl.style.top = tabs.offsetHeight + 'px'; }).observe(tabs);
      // kółko myszy / gest na gładziku nad wykresem: w górę = przybliż (mniej, większe świece), w dół = oddal (więcej, mniejsze)
      let acc = 0, saveT = 0, panAcc = 0;
      const barPx = () => (O.w - 72) / N; // szerokość jednej świecy w px
      cwEl.addEventListener('wheel', e => {
        e.preventDefault();
        const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
        // gest w poziomie (gładzik) albo Shift + kółko: przewijanie w czasie (w lewo = starsze świece)
        const hx = e.shiftKey ? (e.deltaX || e.deltaY) : e.deltaX;
        if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          panAcc += hx * k / barPx(); const step = Math.trunc(panAcc); if (!step) return; panAcc -= step;
          off = Math.max(0, off - step); draw(); return;
        }
        const d = e.deltaY * k; acc += d;
        if (Math.abs(acc) < 4) return;
        const n = Math.round(UI.clamp(N * Math.exp(acc * 0.0025), N_MIN, N_MAX)); acc = 0;
        if (n === N) return; N = n; draw();
        clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem('sgfx-wykres-n', N); } catch (err) {} }, 400);
      }, { passive: false });
      // przycisk ✕ przy zleceniu oczekującym: potwierdzenie i kasowanie robi proces główny (okienko systemowe)
      const hitAt = e => { const r = cwEl.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; return hits.find(k => px >= k.x0 - 2 && px <= k.x1 + 2 && py >= k.y0 - 2 && py <= k.y1 + 2); };
      // przeciąganie myszą: w prawo = starsze świece, w lewo = nowsze
      let drag = null, moved = false;
      cwEl.addEventListener('pointerdown', e => { if (e.button !== 0 || hitAt(e)) return; drag = { x: e.clientX, off }; moved = false; cwEl.setPointerCapture(e.pointerId); });
      cwEl.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 3) moved = true; if (!moved) return;
        cwEl.style.cursor = 'grabbing'; const n = Math.max(0, drag.off + Math.round(dx / barPx())); if (n !== off) { off = n; draw(); } });
      const endDrag = () => { if (drag) { drag = null; cwEl.style.cursor = ''; } };
      cwEl.addEventListener('pointerup', endDrag); cwEl.addEventListener('pointercancel', endDrag);
      cwEl.addEventListener('mousemove', e => { if (drag) return; const k = hitAt(e), id = k ? k.id : null; cwEl.style.cursor = k ? 'pointer' : 'grab'; if (id !== hover) { hover = id; draw(); } });
      cwEl.addEventListener('mouseleave', () => { if (hover != null) { hover = null; cwEl.style.cursor = ''; draw(); } });
      cwEl.addEventListener('click', async e => {
        if (moved) { moved = false; return; } // koniec przeciągania to nie kliknięcie
        const k = hitAt(e); if (!k || busy.has(k.id) || !window.fx) return;
        e.stopPropagation(); busy.add(k.id); draw();
        let r = null; try { r = await window.fx.cmd('cancel-order', { id: k.id }); } catch (err) { r = { error: err && err.message }; }
        if (!r || !r.ok) { busy.delete(k.id); draw(); } // anulowane albo błąd (komunikat pokazuje pasek u góry); po sukcesie linia znika z listą zleceń
      });
      cwEl.addEventListener('dblclick', e => { if (hitAt(e)) return; if (off) off = 0; else N = 90; draw(); try { localStorage.setItem('sgfx-wykres-n', N); } catch (err) {} });
      cwEl.title = 'Kółko myszy: przybliż / oddal · przeciągnij albo Shift + kółko (gest w poziomie): przewiń w czasie · dwuklik: wróć do teraz, drugi dwuklik: domyślna wielkość · ✕ przy zleceniu oczekującym: skasuj';
      mark(); UI.onFocus(() => { off = 0; mark(); draw(); });
    },
    frame(now) { if (now - last > 250) { last = now; draw(); } }
  });
}
