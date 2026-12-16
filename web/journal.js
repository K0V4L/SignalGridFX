/* ===== DZIENNIK SYGNAŁÓW: próbne transakcje (bez pieniędzy) na prawdziwych cenach z cTradera =====
   Każdy niewyciszony sygnał KUP albo SPRZEDAJ na danych na żywo otwiera próbną transakcję:
     wejście po ask (KUP) albo bid (SPRZEDAJ), SL = 1,5 × ATR, TP = 3 × SL, prowizja IC Markets Raw za wejście i wyjście.
   Dwa warianty obok siebie: A „bez filtra” (każdy sygnał) i B „z filtrem H4” (zgodny z EMA20/EMA50 na H4).
   W każdym wariancie najwyżej jedna otwarta próbna pozycja na parę (tak jak w handlu).
   Rozliczenie: KUP zamyka się na cenie bid, SPRZEDAJ na cenie ask. Po przerwie (aplikacja zamknięta) otwarte pozycje
   są rozliczane ze świec M1 z cTradera; gdy świeca dotknęła SL i TP naraz, liczony jest SL.
   Wynik w pipsach netto. Ocena przewagi dopiero po 30 rozliczonych transakcjach. Ceny z symulacji nigdy tu nie trafiają.
   Strategie: dziennik zbiera sygnały wszystkich strategii naraz (pole strat; stare wpisy = Swing H4), każda ma własne statystyki
   i własny limit jednej otwartej pozycji na parę. Strategie z limitem czasu zamykają próbną pozycję po cenie rynkowej (wynik CZAS).
   Sygnał, przy którym spread + prowizja to za duża część SL (costly), nie jest zapisywany.
   Trailing stop (shared/trailing.js): każda próbna transakcja jest równolegle prowadzona drugi raz z trailing stopem (pole ts:
   break-even po beR × SL, potem atrK × ATR za ceną; parametry zapisane przy wejściu w tcfg). Główny wynik (st, pips) jest bez
   trailingu, więc oba wyniki dotyczą tych samych sygnałów i da się je porównać. Limit jednej otwartej pozycji liczy się po wersji bez trailingu.
   Scalping M1 (sx): bez wersji z trailingiem; na każdej zamkniętej świecy M1 macierz wyjścia (STRAT.sxExit): ≥ 75 → wyjście całości po cenie rynkowej (WYJŚCIE),
   50–74 → połowa zamknięta po tej cenie i stop na wejście (wynik = średnia obu połówek).
   Zapis w localStorage 'sgfx-dziennik-v1', eksport CSV. */
const JOURNAL = (() => {
  const TR = typeof TRAIL !== 'undefined' ? TRAIL : (typeof require !== 'undefined' ? require('../shared/trailing.js') : null);
  const KEY = 'sgfx-dziennik-v1', MAX = 5000;
  const J = { data: null, onchange: null, store: null, trail: TR ? { ...TR.DEF } : null }; // J.trail: parametry trailingu z ustawień aplikacji
  const store = () => { if (J.store) return J.store; try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } };
  J.load = () => { let d = null; try { d = JSON.parse(store().getItem(KEY) || 'null'); } catch (e) {}
    J.data = d && Array.isArray(d.entries) ? d : { v: 1, since: new Date().toISOString(), seq: 0, entries: [] }; return J.data; };
  let dirty = false;
  J.save = () => { dirty = false; try { store().setItem(KEY, JSON.stringify(J.data)); } catch (e) {} };
  const changed = () => { dirty = true; try { J.onchange && J.onchange(J); } catch (e) {} };
  const stratOf = e => e.strat || 'grid';
  const isOpen = (sym, v, strat) => J.data.entries.some(e => e.st === 'open' && e.sym === sym && e[v] && stratOf(e) === strat);

  // sig: obiekt sygnału z core.js; zwraca wpis albo null
  J.record = (sig, { now = Date.now(), src = '', decision = null } = {}) => {
    if (!J.data) J.load();
    if (!sig || !sig.live || sig.muted || sig.closed || sig.costly || !(sig.price > 0) || !(sig.atr > 0)) return null;
    const strat = sig.strat || 'grid', inA = !isOpen(sig.sym, 'inA', strat), inB = sig.passH4 === true && !isOpen(sig.sym, 'inB', strat);
    if (!inA && !inB) return null;
    const p = FX.pair(sig.sym), pip = (sig.pip || p.pip);
    const e = { id: ++J.data.seq, t: now, strat, exp: sig.exp || null, sym: sig.sym, side: sig.side, src, px: sig.price, bid: sig.bid, ask: sig.ask, spread: +(+sig.spread || 0).toFixed(2),
      comm: +(+sig.comm || 0).toFixed(3), pip, conf: +(+sig.conf || 0).toFixed(3), score: +(+sig.score || 0).toFixed(3), dec: decision, tf: sig.tf,
      trend: sig.trendH4, inA, inB, sl: sig.sl, tp: sig.tp, slPips: +sig.slPips.toFixed(1), tpPips: +sig.tpPips.toFixed(1),
      st: 'open', chk: now, exitT: null, exitPx: null, pips: null, gap: false, ...(sig.sx ? { sx: { bars: 0, stale: 0, best: sig.price, half: null, lastT: null } } : {}),
      ...(sig.dt ? { dt: { bars: 0, stale: 0, best: sig.price, half: null, lastT: null, mr: !!sig.dt.mr, tp1: sig.dt.tp1R ? sig.price + (sig.side === 'BUY' ? 1 : -1) * sig.dt.tp1R * Math.abs(sig.price - sig.sl) : null } } : {}) };
    if (TR && J.trail && J.trail.on && sig.atr > 0 && !sig.sx && !sig.dt) { const c = TR.cfg(J.trail); e.tcfg = { beR: c.beR, atrK: c.atrK };
      e.ts = { ...TR.init({ side: e.side, entry: e.px, sl: e.sl, atr: sig.atr }), st: 'open', exitT: null, exitPx: null, pips: null }; }
    J.data.entries.unshift(e); if (J.data.entries.length > MAX) J.data.entries.length = MAX;
    changed(); J.save(); return e;
  };
  // wynik netto w pipsach przy wyjściu po cenie px
  J.net = (e, px) => { const d = e.side === 'BUY' ? 1 : -1, g = (px - e.px) * d / e.pip;
    const h = e.sx && e.sx.half != null ? e.sx.half : e.dt && e.dt.half != null ? e.dt.half : null;
    return (h != null ? 0.5 * (h - e.px) * d / e.pip + 0.5 * g : g) - e.comm; };
  // Scalping M1: dane wyjścia z zamkniętej świecy M1 (x = exitBar ze STRAT.sxModel, ceny BID)
  J.sxBar = (sym, x) => {
    if (!J.data || !x || typeof STRAT === 'undefined') return;
    for (const e of J.data.entries) { if (e.st !== 'open' || e.sym !== sym || !e.sx) continue;
      if (!(x.t + (x.dur || 60e3) > e.t) || (e.sx.lastT != null && x.t <= e.sx.lastT)) continue;
      e.sx.lastT = x.t; STRAT.sxTrack(e.sx, e.side, x); const X = STRAT.sxExit(x, e.side, e.sx), px = e.side === 'BUY' ? x.c : x.c + e.spread * e.pip;
      if (X.act === 'close') close(e, 'WYJŚCIE', px, x.t + (x.dur || 60e3));
      else if (X.act === 'half' && e.sx.half == null) { e.sx.half = px; if ((e.side === 'BUY' ? 1 : -1) * (e.px - e.sl) > 0) e.sl = e.px; changed(); } }
  };
  // Daytrading: zamknięta świeca M15 — TP1 (1,5R → połowa + stop na wejście, z maksimum/minimum świecy) i macierz wyjścia STRAT.dtExit
  J.dtBar = (sym, x) => {
    if (!J.data || !x || typeof STRAT === 'undefined') return;
    for (const e of J.data.entries) { if (e.st !== 'open' || e.sym !== sym || !e.dt) continue;
      const dur = x.dur || 15 * 60e3; if (!(x.t + dur > e.t) || (e.dt.lastT != null && x.t <= e.dt.lastT)) continue;
      const d = e.side === 'BUY' ? 1 : -1, sp = e.spread * e.pip; e.dt.lastT = x.t;
      if (e.dt.half == null && e.dt.tp1 != null && (d > 0 ? x.h >= e.dt.tp1 : x.l + sp <= e.dt.tp1)) { e.dt.half = e.dt.tp1; if (d * (e.px - e.sl) > 0) e.sl = e.px; changed(); }
      STRAT.sxTrack(e.dt, e.side, x); const X = STRAT.dtExit(x, e.side, e.dt), px = d > 0 ? x.c : x.c + sp;
      if (X.act === 'close') close(e, 'WYJŚCIE', px, x.t + dur);
      else if (X.act === 'half' && e.dt.half == null) { e.dt.half = px; if (d * (e.px - e.sl) > 0) e.sl = e.px; changed(); } }
  };
  function close(e, kind, px, t) { e.st = kind; e.exitPx = px; e.exitT = t; e.pips = +J.net(e, px).toFixed(2);
    if (e.ts && e.ts.st === 'open') closeT(e, kind, px, t); // trailing nie może trwać dłużej niż wersja bez niego
    changed(); }
  function closeT(e, kind, px, t) { const T = e.ts; T.st = kind; T.exitPx = px; T.exitT = t; T.pips = +J.net(e, px).toFixed(2); changed(); }
  // wersja z trailingiem: fav = korzystna cena (KUP bid/szczyt, SPRZEDAJ ask/dołek), adv = niekorzystna, exp = czy minął czas
  function stepT(e, fav, adv, t, expPx) {
    const T = e.ts; if (!T || T.st !== 'open') return;
    if (TR.hit(T, adv)) return closeT(e, TR.result(T), T.stop, t);
    if (e.side === 'BUY' ? fav >= e.tp : fav <= e.tp) return closeT(e, 'TP', e.tp, t);
    if (expPx != null) return closeT(e, 'CZAS', expPx, t);
    TR.update(T, fav, e.tcfg || TR.DEF);
  }
  // kwotowanie na żywo (co tick)
  J.mark = (sym, bid, ask, now = Date.now()) => {
    if (!J.data || !(bid > 0 && ask > 0)) return;
    for (const e of J.data.entries) { if (e.st !== 'open' || e.sym !== sym) continue;
      if (now - e.chk > 90e3) { if (!J.histFail) continue; e.gap = true; } // po przerwie najpierw rozliczenie ze świec M1
      const px = e.side === 'BUY' ? bid : ask; stepT(e, px, px, now, e.exp && now >= e.exp ? px : null);
      if (e.side === 'BUY') { if (bid <= e.sl) close(e, 'SL', e.sl, now); else if (bid >= e.tp) close(e, 'TP', e.tp, now); else e.chk = now; }
      else { if (ask >= e.sl) close(e, 'SL', e.sl, now); else if (ask <= e.tp) close(e, 'TP', e.tp, now); else e.chk = now; }
      if (e.st === 'open' && e.exp && now >= e.exp) close(e, 'CZAS', e.side === 'BUY' ? bid : ask, now); }
  };
  // rozliczenie ze świec M1 (bid). Dla SPRZEDAJ cena ask ≈ bid + spread z chwili wejścia.
  J.applyBars = (e, bars) => {
    const sp = e.spread * e.pip;
    for (const b of bars) { const end = b.t + 60e3; if (end <= e.chk) continue; if (b.t < e.t - 60e3) continue;
      if (e.ts && e.ts.st === 'open') { const B = e.side === 'BUY'; // stop ze świec wcześniejszych, przesunięcie po świecy (ostrożnie)
        stepT(e, B ? b.h : b.l + sp, B ? b.l : b.h + sp, end, e.exp && end >= e.exp ? (B ? b.c : b.c + sp) : null); }
      if (e.side === 'BUY') { if (b.l <= e.sl) { close(e, 'SL', e.sl, end); return true; } if (b.h >= e.tp) { close(e, 'TP', e.tp, end); return true; } }
      else { if (b.h + sp >= e.sl) { close(e, 'SL', e.sl, end); return true; } if (b.l + sp <= e.tp) { close(e, 'TP', e.tp, end); return true; } }
      if (e.exp && end >= e.exp) { close(e, 'CZAS', e.side === 'BUY' ? b.c : b.c + sp, end); return true; }
      e.chk = end; }
    return false;
  };
  let catching = false;
  // history(sym, fromMs, toMs) → Promise<świece M1>; dostarcza aplikacja (window.fx.history)
  J.catchUp = async (history, now = Date.now()) => {
    if (!J.data || catching || !history) return; catching = true;
    try {
      for (const e of J.data.entries.filter(e => e.st === 'open' && now - e.chk > 90e3)) {
        for (let guard = 0; guard < 30 && e.st === 'open' && now - e.chk > 90e3; guard++) {
          let bars; try { bars = await history(e.sym, Math.floor(e.chk), Math.min(now, e.chk + 7 * 86400e3)); } catch (err) { J.histFail = true; return; }
          if (!Array.isArray(bars)) { J.histFail = true; return; } J.histFail = false;
          const before = e.chk; J.applyBars(e, bars.filter(b => b.t + 60e3 <= now));
          if (e.st === 'open' && e.chk === before) { if (e.chk + 7 * 86400e3 < now) e.chk += 7 * 86400e3; else break; }
        }
      }
      changed(); J.save();
    } finally { catching = false; }
  };
  // v: 'inA' (bez filtra) | 'inB' (z filtrem H4); strat: id strategii (domyślnie Swing H4); trail: wynik z trailing stopem
  // (tylko wpisy, które mają wersję z trailingiem — dla porównania ta sama grupa sygnałów bez trailingu: same=true)
  J.stats = (v, strat = 'grid', trail = false, same = false) => {
    let E = (J.data || J.load()).entries.filter(e => e[v] && stratOf(e) === strat);
    if (trail) E = E.filter(e => e.ts).map(e => ({ ...e, st: e.ts.st, pips: e.ts.pips }));
    else if (same) E = E.filter(e => e.ts);
    const closed = E.filter(e => e.st !== 'open');
    const winE = closed.filter(e => e.pips > 0), lossE = closed.filter(e => !(e.pips > 0)), n = closed.length, w = winE.length, tp = closed.filter(e => e.st === 'TP').length;
    const sum = closed.reduce((s, e) => s + e.pips, 0), [lo, hi] = FX.wilson(w, n);
    // trafność = odsetek transakcji na plusie po kosztach; próg opłacalności ze średniego zysku i straty, bez danych z planowanych SL/TP
    const avgW = w ? winE.reduce((s, e) => s + e.pips, 0) / w : null, avgL = lossE.length ? -lossE.reduce((s, e) => s + e.pips, 0) / lossE.length : null;
    const plan = E.length ? E.reduce((s, e) => s + FX.breakeven(e.tpPips - e.comm, e.slPips + e.comm), 0) / E.length : 1 / (1 + (typeof STRAT !== 'undefined' ? STRAT.get(strat).rr : FX.CFG.rr));
    const be = avgW != null && avgL != null && avgW + avgL > 0 ? FX.breakeven(avgW, avgL) : plan;
    return { n, tp, sl: closed.filter(e => e.st === 'SL').length, ts: closed.filter(e => e.st === 'TS').length, time: closed.filter(e => e.st === 'CZAS').length, wins: w, open: E.length - n, all: E.length, hit: n ? w / n : null, avg: n ? sum / n : null, sum, lo, hi, be,
      buy: E.filter(e => e.side === 'BUY').length, sell: E.filter(e => e.side === 'SELL').length };
  };
  J.verdict = s => FX.edgeVerdict(s, s.be);
  J.csv = () => {
    const iso = t => t ? new Date(t).toISOString() : '', num = (x, d = 7) => x == null ? '' : String(+(+x).toPrecision(d));
    const rows = [['id', 'czas_sygnalu', 'strategia', 'para', 'kierunek', 'interwal', 'zrodlo', 'cena_wejscia', 'bid', 'ask', 'spread_pips', 'prowizja_pips', 'pewnosc', 'ocena', 'werdykt', 'trend_h4',
      'wariant_bez_filtra', 'wariant_z_filtrem_h4', 'sl', 'tp', 'sl_pips', 'tp_pips', 'wynik', 'czas_wyjscia', 'cena_wyjscia', 'wynik_pips_netto', 'minuty', 'luka_w_danych',
      'trailing_wynik', 'trailing_stop', 'trailing_czas_wyjscia', 'trailing_cena_wyjscia', 'trailing_pips_netto', 'trailing_be_x_sl', 'trailing_x_atr']];
    for (const e of [...J.data.entries].reverse()) rows.push([e.id, iso(e.t), typeof STRAT !== 'undefined' ? STRAT.get(stratOf(e)).short : stratOf(e), e.sym, e.side === 'BUY' ? 'KUP' : 'SPRZEDAJ', e.tf || '', e.src, num(e.px), num(e.bid), num(e.ask), e.spread, e.comm, e.conf, e.score, e.dec || '',
      e.trend === true ? 'wzrost' : e.trend === false ? 'spadek' : 'brak', e.inA ? 1 : 0, e.inB ? 1 : 0, num(e.sl), num(e.tp), e.slPips, e.tpPips,
      e.st === 'open' ? 'otwarta' : e.st, iso(e.exitT), num(e.exitPx), e.pips == null ? '' : e.pips, e.exitT ? Math.round((e.exitT - e.t) / 60e3) : '', e.gap ? 1 : 0,
      e.ts ? (e.ts.st === 'open' ? 'otwarta' : e.ts.st) : '', e.ts ? num(e.ts.stop) : '', e.ts ? iso(e.ts.exitT) : '', e.ts ? num(e.ts.exitPx) : '', e.ts && e.ts.pips != null ? e.ts.pips : '',
      e.tcfg ? e.tcfg.beR : '', e.tcfg ? e.tcfg.atrK : '']);
    return rows.map(r => r.map(x => /[",;\n]/.test(String(x)) ? '"' + String(x).replace(/"/g, '""') + '"' : x).join(',')).join('\n') + '\n';
  };
  J.clear = () => { J.data = { v: 1, since: new Date().toISOString(), seq: 0, entries: [] }; changed(); J.save(); };
  J.attach = S => {
    J.load();
    S.on('signal', s => { const v = typeof VERD !== 'undefined' && VERD.by ? VERD.by[s.sym] : null;
      const e = J.record(s, { src: S.account ? (S.account.isLive ? 'cTrader live' : 'cTrader demo') : '', decision: v ? v.decision : null }); s.journaled = !!e; });
    S.on('signal-bg', s => { const e = J.record(s, { src: S.account ? (S.account.isLive ? 'cTrader live' : 'cTrader demo') : '' }); s.journaled = !!e; });
    S.on('sx-manage', m => { if (S.mode === 'live' && m) J.sxBar(m.sym, m.e); });
    S.on('dt-manage', m => { if (S.mode === 'live' && m) J.dtBar(m.sym, m.e); });
    S.on('tick', () => { if (S.mode !== 'live') return; const now = Date.now(); for (const a of S.assets) J.mark(a.sym, a.bid, a.ask, now); });
    setInterval(() => { if (dirty) J.save(); }, 10e3);
    if (typeof addEventListener !== 'undefined') addEventListener('beforeunload', () => { if (dirty) J.save(); });
    const hist = typeof window !== 'undefined' && window.fx && window.fx.history ? (sym, a, b) => window.fx.history(sym, 'M1', a, b) : null;
    if (hist) { setTimeout(() => J.catchUp(hist), 8000); setInterval(() => J.catchUp(hist), 5 * 60e3); }
  };
  return J;
})();
if (typeof SIM !== 'undefined' && SIM.on) JOURNAL.attach(SIM);
if (typeof module !== 'undefined') module.exports = { JOURNAL };
