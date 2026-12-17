/* Panel: Wykres — świece wybranej pary (ceny bid), dwie EMA z okresami zależnymi od interwału (CHART_TF.emaFor), znaczniki sygnałów,
   linie SL/TP ostatniego sygnału, zlecenia oczekujące z konta (linia z przyciskiem ✕ = skasuj, z potwierdzeniem) i bieżące bid/ask.
   Otwarte pozycje z konta (SIM.W z procesu głównego): linia wejścia z wynikiem i przyciskiem ✕ (zamknij po cenie rynkowej, z potwierdzeniem)
   oraz linie SL i TP, które można przeciągnąć myszą — po puszczeniu okienko potwierdzenia i zmiana u brokera (AmendPositionSLTP). Zakładki u góry przełączają parę, drugi rząd — interwał wykresu
   (1m…1M, shared/charttf.js). Interwał wykresu służy tylko do oglądania: sygnały liczą się dalej na interwałach strategii.
   15m to te same świece, na których działa Swing H4; inne interwały aplikacja pobiera z cTradera osobno
   (3h i 3D sklejone z H1 i D1), a w symulacji są wygenerowane.
   Wsparcia i opory (prośba użytkownika 17.12.2026, przycisk „S/R”): poziomy AKTYWNEJ strategii (STRAT.srLevels): Price Action = strefy H4,
   Scalping M1 = lokalne szczyty/dołki M1 i poziomy okrągłe, Daytrading = szczyty/dołki M15 i ekstrema dnia/wczoraj, London = zakres 00–08;
   Swing H4 nie używa wsparć i oporów. Poziom pod ceną = wsparcie (zielony), nad ceną = opór (czerwony); nie zależy od interwału wykresu. */
{
  let O, ctx, tabs, cwEl, last = 0, tf = CHART_TF.DEFAULT;
  // zlecenia oczekujące z konta cTrader (proces główny → SG_ORDERS); hits = miejsca przycisków ✕ z ostatniego rysowania
  let orders = [], hits = [], hover = null; const busy = new Set();
  // pozycje: grips = linie SL/TP do przeciągania z ostatniego rysowania; drag = przeciągana linia; pend = wysłane zmiany (do potwierdzenia przez brokera)
  let grips = [], drag2 = null, geom = null, lock = null; const pend = new Map(), closing = new Set();
  const pkey = (id, kind) => id + '|' + kind;
  SIM.on('wallet', W => { const P = (W && W.positions) || [];
    for (const [k, v] of pend) { const [id, kind] = k.split('|'), p = P.find(x => String(x.id) === id); if (!p || (p[kind] != null && Math.abs(p[kind] - v.price) <= Math.abs(v.price) * 1e-6) || Date.now() - v.t > 15e3) pend.delete(k); }
    for (const id of closing) if (!P.some(x => x.id === id)) closing.delete(id); });
  window.SG_ORDERS = list => { orders = Array.isArray(list) ? list : []; for (const id of busy) if (!orders.some(o => o.id === id)) busy.delete(id); draw(); };
  const N_MIN = 20, N_MAX = 350, cache = {}; let N = 90; // N: ile świec widać (kółko myszy nad wykresem zmienia)
  try { const v = +localStorage.getItem('sgfx-wykres-n'); if (v >= N_MIN && v <= N_MAX) N = v; } catch (e) {}
  // cache[sym|tf] = { bars, at, busy, err, sim, count, full }; off: o ile świec wykres jest przewinięty w przeszłość (0 = teraz)
  const H_MAX = 3000, WARM = 60, anchor = { key: '', t: 0 }; let off = 0, vs = 0; // vs: przesunięcie w pionie (ułamek wysokości skali; 0 = cena na środku jak zwykle)
  try { const v = localStorage.getItem('sgfx-wykres-tf'); if (v && CHART_TF.BY[v]) tf = v; } catch (e) {}
  // wsparcia / opory: włączone domyślnie; SRC[sym] = strefy liczone raz na zamkniętą świecę M15 / H4
  let srOn = true; const SRC = {};
  try { srOn = localStorage.getItem('sgfx-wykres-sr') !== '0'; } catch (e) {}
  // liczone ponownie po nowej świecy (M15, M1, H4), zmianie strategii albo przejściu ceny przez poziom (wtedy inne „najbliższe” poziomy)
  function srZones(a) {
    const lt = x => x && x.length ? x[x.length - 1].t : 0, id = SIM.strategy, k = [id, lt(a.bars), id === 'sx' ? lt(a.m1) : 0, lt(a.h4)].join('|');
    let c = SRC[a.sym];
    const crossed = c && c.r && c.r.levels.some(z => (c.bid < (z.lo + z.hi) / 2) !== (a.bid < (z.lo + z.hi) / 2));
    if (!c || c.k !== k || (crossed && id !== 'pa')) { let r = null; try { r = STRAT.srLevels(id, a); } catch (e) {} c = SRC[a.sym] = { k, r, bid: a.bid }; }
    else c.bid = a.bid;
    return c.r;
  }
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
    const c = all.map(b => b.c), [pf, ps] = CHART_TF.emaFor(tf), eF = FX.ema(c, pf).slice(end - bars.length, end), eS = FX.ema(c, ps).slice(end - bars.length, end);
    const t0 = bars[0].t, sigAt = s => s.barT - FX.TF_MIN[s.tf || SIM.tf] * 60e3; // otwarcie świecy, na której powstał sygnał
    const idx = t => { if (t < t0) return -1; let i = bars.length - 1; while (i > 0 && bars[i].t > t) i--; return i; };
    const sig = SIM.signals.find(s => s.sym === a.sym);
    let lo = Math.min(...bars.map(b => b.l)), hi = Math.max(...bars.map(b => b.h));
    const tEnd = bars[bars.length - 1].t, inView = s => sigAt(s) >= t0 && sigAt(s) <= tEnd;
    // otwarte pozycje tej pary z konta (tylko na prawdziwych danych); gdy są, linie SL/TP ostatniego sygnału chowamy, żeby się nie myliły
    const W = SIM.W, poss = SIM.mode === 'live' && W && W.connected ? (W.positions || []).filter(p => p.sym === a.sym && p.price > 0) : [];
    const lvl = (p, kind) => drag2 && drag2.id === p.id && drag2.kind === kind ? drag2.price : pend.has(pkey(p.id, kind)) ? pend.get(pkey(p.id, kind)).price : p[kind];
    const sigLines = sig && inView(sig) && !poss.length;
    if (sigLines) { lo = Math.min(lo, sig.sl, sig.tp); hi = Math.max(hi, sig.sl, sig.tp); }
    if (live0) { lo = Math.min(lo, a.bid); hi = Math.max(hi, a.ask); }
    // zlecenia oczekujące tej pary: bliskie mieszczą się w skali, dalekie rysujemy przy krawędzi ze strzałką
    const mine = SIM.mode === 'live' ? orders.filter(o => o.sym === a.sym && o.price > 0) : [], span0 = hi - lo;
    for (const o of mine) if (o.price >= lo - span0 && o.price <= hi + span0) { lo = Math.min(lo, o.price); hi = Math.max(hi, o.price); }
    for (const p of poss) for (const v of [p.price, lvl(p, 'sl'), lvl(p, 'tp')]) if (v > 0 && v >= lo - span0 && v <= hi + span0) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (drag2 && lock && lock.key === key) { lo = lock.lo; hi = lock.hi; } else lock = { key, lo, hi }; // skala stoi w miejscu w trakcie przeciągania
    if (vs) { const sh = vs * (hi - lo) * 1.12; lo += sh; hi += sh; } // przesunięcie w pionie (przeciągnięcie myszą w górę / w dół)
    const pad = (hi - lo) * 0.06 || a.pip, R = 64, L = 8, T = 8, B = 18, cw = (w - L - R) / N, HB = h - B;
    const y = p => T + (hi + pad - p) / (hi - lo + 2 * pad) * (HB - T);
    geom = { T, HB, L, R, w, top: hi + pad, span: hi - lo + 2 * pad, digits: a.digits, sym: a.sym }; const x = i => L + (i + 0.5) * cw + (live0 ? N - bars.length : 0) * cw;
    // siatka
    ctx.font = '10px "JetBrains Mono",monospace'; ctx.fillStyle = C.dim; ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let k = 0; k <= 4; k++) { const p = lo - pad + (hi - lo + 2 * pad) * k / 4, yy = y(p); ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(w - R, yy); ctx.stroke(); ctx.fillText(p.toFixed(a.digits), w - R + 4, yy); }
    // znak wodny: aktualna para (i interwał) duże, półprzezroczyste w tle, pod świecami
    { const pw = w - L - R, ph = HB - T, fs = Math.max(18, Math.min(pw / 6, ph / 3.2)), wm = a.sym.length === 6 ? a.sym.slice(0, 3) + '/' + a.sym.slice(3) : a.sym;
      ctx.save(); ctx.globalAlpha = 0.11; ctx.fillStyle = C.dim; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${fs}px "JetBrains Mono",monospace`; ctx.fillText(wm, L + pw / 2, T + ph / 2);
      ctx.font = `600 ${fs * 0.32}px "JetBrains Mono",monospace`; ctx.fillText(X.name, L + pw / 2, T + ph / 2 + fs * 0.72); ctx.restore(); }
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w - R, HB); ctx.clip(); // świece i linie tylko w polu wykresu (po przesunięciu w pionie nie wchodzą na opisy)
    // wsparcia (zielone) i opory (czerwone) H4 pod świecami: pas strefy + linia środka + opis przy prawej krawędzi
    const srr = srOn ? srZones(a) : null, zones = srr ? srr.levels.filter(z => y(z.hi) < HB && y(z.lo) > T) : [];
    const labs = [];
    for (const z of zones) {
      const mid = (z.lo + z.hi) / 2, sup = mid < a.bid, col = sup ? C.buy : C.sell, y0 = y(z.hi), y1 = y(z.lo), ym = y(mid);
      ctx.fillStyle = col + '1f'; ctx.fillRect(L, y0, w - R - L, Math.max(2, y1 - y0));
      ctx.strokeStyle = col + 'cc'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(L, ym); ctx.lineTo(w - R, ym); ctx.stroke(); ctx.lineWidth = 1;
      const f = v => v.toFixed(a.digits).replace('.', ','), lab = `${sup ? 'wsparcie' : 'opór'} ${z.hi - z.lo > a.pip * 0.5 ? f(z.lo) + '–' + f(z.hi) : f(mid)} · ${z.txt}`;
      labs.push({ ly: Math.max(T + 6, y0 - 7), lab, col });
    }
    // opisy bez nakładania: od góry, każdy co najmniej 14 px pod poprzednim
    labs.sort((p, q) => p.ly - q.ly).forEach((l, i) => { if (i) l.ly = Math.max(l.ly, labs[i - 1].ly + 14);
      const lw = ctx.measureText(l.lab).width + 8; ctx.fillStyle = '#0b101add'; ctx.fillRect(w - R - lw, l.ly - 7, lw, 14);
      ctx.fillStyle = l.col; ctx.textAlign = 'right'; ctx.fillText(l.lab, w - R - 4, l.ly); });
    if (srOn) { const nm = (STRAT.BY[SIM.strategy] || {}).short || 'ta strategia';
      const txt = !srr ? `S/R: ${nm} nie używa wsparć i oporów` : `S/R ${nm}: ${srr.src}${zones.length ? '' : ' (brak poziomów w widoku)'}`;
      ctx.font = '600 10px "JetBrains Mono",monospace'; const tw = ctx.measureText(txt).width + 12; ctx.fillStyle = '#0b101acc'; ctx.fillRect(w - R - tw, HB - 18, tw, 16); // prawy dolny róg (prośba użytkownika 17.12.2026)
      ctx.fillStyle = C.dim; ctx.textAlign = 'right'; ctx.fillText(txt, w - R - 6, HB - 10); ctx.textAlign = 'left'; ctx.font = '10px "JetBrains Mono",monospace'; }
    ctx.textAlign = 'left';
    // świece
    bars.forEach((b, i) => { const up = b.c >= b.o, col = up ? C.buy : C.sell, xx = x(i);
      ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(xx, y(b.h)); ctx.lineTo(xx, y(b.l)); ctx.stroke();
      ctx.fillStyle = live0 && i === bars.length - 1 && (a.cur || !nat) ? col + '88' : col; const y0 = y(Math.max(b.o, b.c)), y1 = y(Math.min(b.o, b.c));
      ctx.fillRect(xx - Math.max(1, cw * 0.32), y0, Math.max(2, cw * 0.64), Math.max(1, y1 - y0)); });
    // EMA
    for (const [s, col] of [[eF, C.cyan], [eS, C.accent]]) { ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.beginPath(); s.forEach((v, i) => i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))); ctx.stroke(); }
    // sygnały
    for (const s of SIM.signals) { if (s.sym !== a.sym) continue; const i = idx(sigAt(s)); if (i < 0 || i >= bars.length) continue;
      const b = bars[i], buy = s.side === 'BUY', yy = buy ? y(b.l) + 10 : y(b.h) - 10;
      ctx.fillStyle = s.muted ? C.dim : buy ? C.buy : C.sell; ctx.beginPath();
      if (buy) { ctx.moveTo(x(i), yy - 6); ctx.lineTo(x(i) - 5, yy + 3); ctx.lineTo(x(i) + 5, yy + 3); } else { ctx.moveTo(x(i), yy + 6); ctx.lineTo(x(i) - 5, yy - 3); ctx.lineTo(x(i) + 5, yy - 3); }
      ctx.fill(); }
    // SL/TP ostatniego sygnału
    // to tylko podgląd sygnału, nie zlecenie u brokera — opis mówi to wprost (użytkownik wziął te linie za zlecenie oczekujące, 16.12.2026)
    const sgn = sigLines ? `sygnał ${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'}${sig.stratName ? ' · ' + sig.stratName : ''}` : '';
    if (sigLines) { for (const [p, col, lab] of [[sig.tp, C.buy, `TP ${sgn}`], [sig.sl, C.sell, `SL ${sgn}`], [sig.price, C.ink, `wejście ${sgn} (podgląd, nie zlecenie)`]]) {
      ctx.strokeStyle = col; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(L, y(p)); ctx.lineTo(w - R, y(p)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(lab, L + 4, y(p) - 7); } }
    ctx.restore();
    // etykiety przy LEWEJ krawędzi (z prawej zasłaniały ostatnie świece): zlecenia oczekujące (✕ = skasuj), pozycje (✕ = zamknij) oraz ich SL i TP (przeciągnij linię albo etykietę)
    const yTop = T + (live0 && !vs ? 8 : 26), yBot = HB - 8, bw = 18, items = [], fmtU = u => Math.round(u).toLocaleString('pl-PL') + ' j.';
    for (const o of mine) {
      const gone = busy.has(o.id), size = o.lots != null ? (+o.lots.toFixed(2)).toLocaleString('pl-PL') + ' lot' : fmtU(o.units);
      items.push({ raw: y(o.price), col: o.side === 'BUY' ? C.buy : C.sell, dash: [2, 3], dim: gone, btn: gone ? null : { type: 'order', id: o.id }, hov: 'o' + o.id,
        txt: `${o.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${o.type === 'STOP_LIMIT' ? 'STOP LIMIT' : o.type} ${size} @ ${UI.px(a, o.price)}${gone ? ' · kasuję…' : ''}` });
    }
    for (const p of poss) {
      const buy = p.side === 'BUY', shut = closing.has(p.id), pl = p.pnl == null ? '' : ` · ${p.pnl >= 0 ? '+' : '−'}${Math.abs(p.pnl).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${W.ccy || ''}`;
      items.push({ raw: y(p.price), col: buy ? C.buy : C.sell, dash: [], width: 1.4, dim: shut, btn: shut ? null : { type: 'close', id: p.id }, hov: 'p' + p.id,
        txt: `${buy ? 'KUP' : 'SPRZEDAJ'} ${fmtU(p.units)} @ ${UI.px(a, p.price)}${pl}${shut ? ' · zamykam…' : ''}` });
      for (const kind of ['sl', 'tp']) {
        const v = lvl(p, kind); if (!(v > 0)) continue;
        const dragging = drag2 && drag2.id === p.id && drag2.kind === kind, sent = pend.has(pkey(p.id, kind)), pp = SLTP.pips(p.side, p.price, v, a.pip);
        const bad = dragging ? drag2.bad : null, K = kind.toUpperCase();
        items.push({ raw: y(v), col: bad ? C.warn : kind === 'sl' ? C.sell : C.buy, dash: dragging ? [] : [6, 3], width: dragging ? 1.6 : 1, dim: shut, grip: shut || sent ? null : { id: p.id, kind, price: v, side: p.side },
          txt: `⇕ ${K} ${UI.px(a, v)}${pp == null ? '' : ` · ${pp >= 0 ? '+' : '−'}${Math.abs(pp).toFixed(1).replace('.', ',')} p`}${bad ? ' · ' + bad : sent ? ' · wysyłam…' : dragging && p[kind] != null ? ` (było ${UI.px(a, p[kind])})` : ''}` });
      }
    }
    // opisy blisko siebie rozsuwamy (min. 17 px), linia zostaje na swojej cenie
    let prev = -1e9; const ord = [...items].sort((p, q) => p.raw - q.raw);
    for (const it of ord) { it.ly = Math.max(UI.clamp(it.raw, yTop, yBot), prev + 17); prev = it.ly; }
    prev = 1e9; for (const it of ord.reverse()) { it.ly = Math.min(it.ly, prev - 17, yBot); prev = it.ly; } // nie wychodź poza dół
    grips = [];
    for (const it of items) {
      const out = it.raw < yTop ? '↑ ' : it.raw > yBot ? '↓ ' : '', yl = it.raw, yy = it.ly, col = it.col;
      ctx.globalAlpha = it.dim ? 0.45 : 1;
      if (!out) { ctx.strokeStyle = col; ctx.lineWidth = it.width || 1; ctx.setLineDash(it.dash); ctx.beginPath(); ctx.moveTo(L, yl); ctx.lineTo(w - R, yl); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1; }
      const txt = out + it.txt;
      ctx.font = '600 10px "JetBrains Mono",monospace'; const tw = ctx.measureText(txt).width + 10, bx = L + 4, lx = it.btn ? bx + bw + 2 : L + 4;
      const hot = it.grip && hover === 'g' + it.grip.id + it.grip.kind;
      ctx.fillStyle = hot ? '#141c2b' : '#0b101a'; ctx.fillRect(lx, yy - 8, tw, 16); ctx.strokeStyle = col; ctx.strokeRect(lx + 0.5, yy - 7.5, tw - 1, 15);
      ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, lx + 5, yy + 0.5);
      if (it.btn) {
        const on = hover === it.hov;
        ctx.fillStyle = on ? col : '#0b101a'; ctx.fillRect(bx, yy - 8, bw, 16); ctx.strokeStyle = col; ctx.strokeRect(bx + 0.5, yy - 7.5, bw - 1, 15);
        ctx.fillStyle = on ? '#07090f' : col; ctx.textAlign = 'center'; ctx.fillText('✕', bx + bw / 2, yy + 0.5);
        hits.push({ x0: bx, x1: bx + bw, y0: yy - 8, y1: yy + 8, ...it.btn, hov: it.hov });
      }
      if (it.grip && !out) grips.push({ ...it.grip, ly: yl, x0: lx, x1: lx + tw, y0: yy - 8, y1: yy + 8 });
      ctx.globalAlpha = 1;
    }
    ctx.font = '10px "JetBrains Mono",monospace'; ctx.textBaseline = 'middle';
    // bid / ask
    for (const [p, col] of [[a.bid, C.sell], [a.ask, C.buy]]) { if (y(p) < T || y(p) > HB) continue; ctx.fillStyle = col; ctx.fillRect(w - R, y(p) - 7, R - 2, 14); ctx.fillStyle = '#07090f'; ctx.textAlign = 'left'; ctx.fillText(p.toFixed(a.digits), w - R + 3, y(p)); }
    ctx.fillStyle = C.dim; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    const note = SIM.mode === 'live' ? (nat ? '' : ' · sygnały liczone na M15/M5') : nat ? ' (symulacja: świeca = 3 s)' : ' (symulacja: świece losowe)';
    if (!live0 || vs) { // przewinięte w przeszłość albo w pionie: opis i podpowiedź powrotu
      const f = t => new Date(t).toLocaleString('pl-PL', X.ms >= 86400e3 ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const txt = `${live0 ? '' : `◀ ${f(t0)} – ${f(tEnd)} · o ${off} świec wstecz · `}${vs ? '↕ przesunięty w pionie · ' : ''}dwuklik: teraz ▶`;
      ctx.font = '600 10px "JetBrains Mono",monospace'; const tw = ctx.measureText(txt).width + 12; ctx.fillStyle = '#0b101acc'; ctx.fillRect(L, T, tw, 17);
      ctx.fillStyle = C.warn; ctx.textBaseline = 'middle'; ctx.fillText(txt, L + 6, T + 9); ctx.font = '10px "JetBrains Mono",monospace'; ctx.textBaseline = 'bottom';
    }
    ctx.fillText(`${a.sym} · ${X.name}${note} · ${bars.length} świec · EMA${pf} ━ EMA${ps} ━ · ▲ KUP ▼ SPRZEDAJ (szare: wyciszone)${mine.length ? ' · ┅ zlecenia oczekujące (✕ = skasuj)' : ''}${poss.length ? ' · ━ pozycja (✕ zamknij · ⇕ SL/TP)' : ''}`, L, h - 2);
  }
  Panels.register('chart', {
    init(body) {
      tabs = document.createElement('div'); tabs.className = 'ch-t';
      // pary nie są tu pokazywane: parę wybiera się kliknięciem wiersza w Kwotowaniach (UI.setFocus)
      tabs.innerHTML = CHART_TF.LIST.map(x => `<button type="button" data-tf="${x.id}" title="Interwał wykresu: ${x.name}${x.n > 1 ? ' (sklejony z ' + x.n + ' świec ' + x.base + ')' : ''}">${x.label}</button>`).join('')
        + '<button type="button" data-sr="1" title="Wsparcia (zielone) i opory (czerwone) aktywnej strategii">S/R</button>';
      const mark = () => tabs.querySelectorAll('button').forEach(b => { const on = b.dataset.sr ? srOn : b.dataset.s ? b.dataset.s === UI.focus : b.dataset.tf === tf; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      tabs.addEventListener('click', e => { const d = e.target.dataset || {};
        if (d.sr) { srOn = !srOn; try { localStorage.setItem('sgfx-wykres-sr', srOn ? '1' : '0'); } catch (err) {} mark(); draw(); }
        else if (d.s) UI.setFocus(d.s);
        else if (d.tf && CHART_TF.BY[d.tf]) { tf = d.tf; off = 0; vs = 0; try { localStorage.setItem('sgfx-wykres-tf', tf); } catch (err) {} mark(); draw(); } });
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
      // linia SL/TP pozycji pod kursorem: ±5 px od linii w obszarze świec albo na jej etykiecie
      const gripAt = e => { if (!geom) return null; const r = cwEl.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
        return grips.find(g => px >= g.x0 && px <= g.x1 && py >= g.y0 && py <= g.y1) || grips.filter(g => px >= geom.L && px <= geom.w - geom.R && Math.abs(py - g.ly) <= 5).sort((p, q) => Math.abs(py - p.ly) - Math.abs(py - q.ly))[0] || null; };
      const priceAt = py => { const G = geom; return +(G.top - (UI.clamp(py, G.T, G.HB) - G.T) / (G.HB - G.T) * G.span).toFixed(G.digits); };
      // przeciąganie myszą: w prawo = starsze świece, w lewo = nowsze; w górę / w dół = przesunięcie skali cen
      let drag = null, moved = false;
      cwEl.addEventListener('pointerdown', e => { if (e.button !== 0 || hitAt(e)) return; moved = false;
        const g = gripAt(e); if (g && window.fx) { drag2 = { ...g, y0: e.clientY, sym: geom.sym, price: g.price, from: g.price, bad: null, moved: false }; cwEl.setPointerCapture(e.pointerId); draw(); return; }
        drag = { x: e.clientX, y: e.clientY, off, vs }; cwEl.setPointerCapture(e.pointerId); });
      cwEl.addEventListener('pointermove', e => {
        if (drag2) { if (Math.abs(e.clientY - drag2.y0) > 3) drag2.moved = moved = true; if (!drag2.moved) return;
          const r = cwEl.getBoundingClientRect(), a = SIM.asset(drag2.sym); drag2.price = priceAt(e.clientY - r.top);
          drag2.bad = a ? SLTP.check({ side: drag2.side, kind: drag2.kind, price: drag2.price, bid: a.bid, ask: a.ask, pip: a.pip }) : 'brak ceny'; draw(); return; }
        if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true; if (!moved) return;
        cwEl.style.cursor = 'grabbing'; const n = Math.max(0, drag.off + Math.round(dx / barPx())), v = geom ? UI.clamp(drag.vs + dy / (geom.HB - geom.T), -20, 20) : vs;
        if (n !== off || v !== vs) { off = n; vs = Math.abs(v) < 1e-3 ? 0 : v; draw(); } });
      const endDrag = () => { if (drag) { drag = null; cwEl.style.cursor = ''; } };
      // puszczenie linii SL/TP: niedozwolony albo niezmieniony poziom wraca na miejsce; inaczej potwierdzenie i zmiana robi proces główny
      const endGrip = async (e, cancel) => { const g = drag2; drag2 = null; if (!g) return;
        const a = SIM.asset(g.sym), tick = a ? 10 ** -a.digits : 1e-5;
        if (cancel || !g.moved || g.bad || Math.abs(g.price - g.from) < tick / 2) { draw(); return; }
        const k = pkey(g.id, g.kind); pend.set(k, { price: g.price, t: Date.now() }); draw();
        let r = null; try { r = await window.fx.cmd('amend-position', { id: g.id, kind: g.kind, price: g.price }); } catch (err) { r = { error: err && err.message }; }
        if (!r || !r.ok) pend.delete(k); draw(); }; // anulowane albo błąd: linia wraca (komunikat pokazuje pasek u góry)
      cwEl.addEventListener('pointerup', e => { endDrag(); endGrip(e, false); }); cwEl.addEventListener('pointercancel', e => { endDrag(); endGrip(e, true); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && drag2) { drag2.bad = 'anulowano'; draw(); } }); // Esc w trakcie: puszczenie nic nie zmieni
      cwEl.addEventListener('mousemove', e => { if (drag) return; if (drag2) { cwEl.style.cursor = 'ns-resize'; return; }
        const k = hitAt(e), g = k ? null : gripAt(e), id = k ? k.hov : g ? 'g' + g.id + g.kind : null; cwEl.style.cursor = k ? 'pointer' : g ? 'ns-resize' : 'grab'; if (id !== hover) { hover = id; draw(); } });
      cwEl.addEventListener('mouseleave', () => { if (hover != null) { hover = null; cwEl.style.cursor = ''; draw(); } });
      cwEl.addEventListener('click', async e => {
        if (moved) { moved = false; return; } // koniec przeciągania to nie kliknięcie
        const k = hitAt(e); if (!k || !window.fx) return;
        const set = k.type === 'close' ? closing : busy; if (set.has(k.id)) return;
        e.stopPropagation(); set.add(k.id); draw();
        let r = null; try { r = await window.fx.cmd(k.type === 'close' ? 'close-position' : 'cancel-order', { id: k.id }); } catch (err) { r = { error: err && err.message }; }
        if (!r || !r.ok) { set.delete(k.id); draw(); } // anulowane albo błąd (komunikat pokazuje pasek u góry); po sukcesie linia znika z listą zleceń / pozycji
      });
      cwEl.addEventListener('dblclick', e => { if (hitAt(e) || gripAt(e)) return; if (off || vs) { off = 0; vs = 0; } else N = 90; draw(); try { localStorage.setItem('sgfx-wykres-n', N); } catch (err) {} });
      cwEl.title = 'Kółko myszy: przybliż / oddal · przeciągnij w bok albo Shift + kółko (gest w poziomie): przewiń w czasie · przeciągnij w górę / w dół: przesuń ceny · dwuklik: wróć do teraz, drugi dwuklik: domyślna wielkość · ✕ przy zleceniu oczekującym: skasuj · pozycja: przeciągnij linię SL albo TP, ✕ = zamknij (zawsze z potwierdzeniem)';
      mark(); UI.onFocus(() => { off = 0; vs = 0; mark(); draw(); });
    },
    frame(now) { if (now - last > 250) { last = now; draw(); } }
  });
}
