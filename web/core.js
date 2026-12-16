/* ===== CORE: rynek (symulacja albo cTrader), świece, sygnały, szyna zdarzeń, pętla animacji =====
   Kontrakt dla paneli (jak w Signal Grid Crypto):
     Panels.register('nazwa', { init(body, SIM, UI){...}, frame(now, dt){...} })
     SIM.on('tick'|'signal'|'bar'|'calendar'|'status', fn)
   Dane na żywo przychodzą z aplikacji macOS (window.fx z preload-main.js): kwotowania bid/ask i zamknięte świece z cTradera.
   Bez aplikacji albo bez logowania działa symulacja (świeca trwa wtedy 3 s zamiast 15 min).
   Sygnał jest sprawdzany tylko na zamkniętej świecy, tym samym kodem co backtest (shared/fx.js).
   Ocena na bieżąco (werdykty, sieć decyzyjna, ślad decyzji) liczona jest dodatkowo co sekundę z formującej się świecy, ale sama nie daje sygnału.
   Strategie (shared/strategies.js): wszystkie liczone są na każdej zamkniętej świecy swojego interwału (Swing H4 i wybicie
   londyńskie na M15, scalping na M1). Sygnały wybranej strategii idą jako 'signal' (lista, wykres, powiadomienia, handel),
   sygnały pozostałych jako 'signal-bg' — tylko do dziennika, żeby każda strategia zbierała własne próbne transakcje.
*/
const C = {
  bg: '#07090f', panel: '#0c1019', grid: '#1a2130', line: '#243047', ink: '#d7e0ef', dim: '#6c7a93',
  buy: '#37e2a6', sell: '#ff5d73', accent: '#8f7bff', warn: '#ffcc4d', cyan: '#4cc9f0', asset: {}
};
for (const p of FX.PAIRS.concat(FX.EXTRA)) C.asset[p.sym] = p.color;
// Instrumenty dodatkowe wybrane przez użytkownika (FX.EXTRA, tylko Swing H4, Price Action i Daytrading). W aplikacji listę podaje proces główny
// w adresie strony (?x=US500,XTI/USD), poza aplikacją zapamiętuje ją przeglądarka. Zmiana listy przeładowuje stronę.
const SG_EXTRAS = (() => { let v = null;
  try { const q = new URLSearchParams(location.search); if (q.has('x')) v = q.get('x'); else if (!window.fx) v = localStorage.getItem('sgfx-instrumenty'); } catch (e) {}
  return FX.extrasFrom(v); })();
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fmt = (x, d = 2) => Number(x).toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
const INDICATORS = FX.INDICATORS;

const SIM = (() => {
  const S = {
    mode: 'init', tf: 'M15', strategy: STRAT.DEFAULT, tickMs: 250, simBarMs: 3000, t: 0,
    assets: [], signals: [], events: [], lat: [], calSrc: 'reguła', calUpdated: 0, account: null, conn: { state: 'off' },
    stats: { signals: 0, buy: 0, sell: 0, muted: 0, closed: 0, filtered: 0 },
    _h: {}, on(e, f) { (this._h[e] = this._h[e] || []).push(f); }, emit(e, d) { (this._h[e] || []).forEach(f => { try { f(d); } catch (err) { console.error(err); } }); },
    asset(sym) { return this.assets.find(a => a.sym === sym); }
  };
  try { const v = localStorage.getItem('sgfx-strategia'); if (v && (STRAT.BY[v] || STRAT.get(v).id !== STRAT.DEFAULT)) S.strategy = STRAT.get(v).id; } catch (e) {}
  S.setStrategy = (id, by) => { if (!STRAT.BY[id] || id === S.strategy) return; S.strategy = id; S.strategyBy = by || 'ręcznie'; try { localStorage.setItem('sgfx-strategia', id); } catch (e) {} S.emit('strategy', id); };
  // harmonogram strategii (shared/schedule.js): domyślnie włączony; ręczny wybór obowiązuje do najbliższego przełączenia
  S.sched = { on: true, applied: null, slot: null };
  try { if (localStorage.getItem('sgfx-harmonogram') === '0') S.sched.on = false; } catch (e) {}
  S.setSchedule = on => { on = !!on; if (on === S.sched.on) return; S.sched.on = on; S.sched.applied = null; try { localStorage.setItem('sgfx-harmonogram', on ? '1' : '0'); } catch (e) {} S.emit('schedule', S.sched); schedTick(); };
  function schedTick() {
    const sl = SCHED.slotAt(Date.now()), ch = !S.sched.slot || S.sched.slot.from !== sl.from; S.sched.slot = sl;
    if (S.sched.on && S.sched.applied !== sl.from) { S.sched.applied = sl.from; if (S.strategy !== sl.id) S.setStrategy(sl.id, 'harmonogram'); S.emit('schedule', S.sched); }
    else if (ch) S.emit('schedule', S.sched);
  }
  S.schedTick = schedTick;
  const dur = () => FX.TF_MIN[S.tf] * 60e3; // czas świecy (w symulacji tylko na osi wykresu)
  let sid = 1000;
  S.extras = SG_EXTRAS.slice(); S.missing = [];
  for (const p of FX.PAIRS.concat(SG_EXTRAS.map(FX.pair))) {
    S.assets.push({ sym: p.sym, name: p.name, color: p.color, pip: p.pip, digits: p.digits, cost: { pip: p.pip, rate: p.rate != null ? p.rate : FX.COMMISSION_RATE },
      extra: !!p.extra, kind: p.kind || 'fx', label: p.label || '',
      bid: p.seed, ask: p.seed + p.spread * p.pip, mid: p.seed, spread: p.spread, spreadHist: [], dayOpen: p.seed,
      bars: [], cur: null, m5: [], m5cur: null, m5LastT: 0, m1: [], m1LastT: 0, lastSig: {}, h4: [], h4cur: null, hist: [], ind: {}, score: 0, scoreHist: [], atr: 0, ev: null, trend: null,
      lastSignal: null, lastEvalT: 0, muted: null, open: true, drift: 0, regime: 'range', vol: p.vol, quoteT: 0 });
  }
  for (const a of S.assets) for (const k of INDICATORS) a.ind[k] = 0;

  // ===== wspólne: ocena, trend H4, sygnał na zamkniętej świecy =====
  function refreshClosed(a) {
    a.ev = FX.evaluate(a.bars); if (a.ev) a.atr = a.ev.atr;
    a.trend = FX.trendH4(a.h4);
  }
  function preview(a) { // ocena na bieżąco (z formującą się świecą) — do wizualizacji
    const b = a.cur ? a.bars.concat([a.cur]) : a.bars, e = FX.evaluate(b); if (!e) return;
    a.ind = e.ind; a.score = e.score; a.atr = e.atr; a.scoreHist.push(e.score); if (a.scoreHist.length > 600) a.scoreHist.shift();
  }
  function marketNow() { return Date.now(); }
  // sygnały wszystkich strategii danego interwału na zamkniętej świecy
  function checkTf(a, tf, tClose) {
    for (const st of STRAT.forTf(tf)) if (STRAT.allows(st.id, a.sym)) check(a, st.id, tClose, tf === 'M5' ? a.m5 : tf === 'M1' ? a.m1 : a.bars, tf);
    // Scalping M1: dane wyjścia z zamkniętej świecy M1 (macierz wyjścia w dzienniku i w handlu)
    if (tf === 'M1' && STRAT.SX.syms.includes(a.sym)) { const z = STRAT.sxState(a.m1, { sym: a.sym }); a.sx = z; if (z) S.emit('sx-manage', { sym: a.sym, t: z.t, e: z.exit }); }
    // Daytrading: dane wyjścia z zamkniętej świecy M15 (macierz wyjścia w dzienniku i w handlu)
    if (tf === 'M15' && !a.extra) { const z = STRAT.dtState(a.bars, { sym: a.sym, h4: a.h4 }); if (z) S.emit('dt-manage', { sym: a.sym, t: z.t, e: z.exit }); }
  }
  function check(a, id, tClose, bars, tf) {
    if (id === 'grid' && tf === S.tf) refreshClosed(a);
    const e = STRAT.evaluateLast(id, bars, tf, { h4: a.h4, sym: a.sym }); if (!e) return null;
    const now = marketNow(), prev = a.lastSig[id];
    if (prev && (now - prev.ts) / 1000 < FX.CFG.cooldownSec) return null;
    const st = STRAT.get(id), side = e.side, entry = side === 'BUY' ? a.ask : a.bid, d = side === 'BUY' ? 1 : -1, L = { sl: entry - d * e.slDist, tp: entry + d * e.tpDist };
    const muted = MARKET.mutedBy(a.sym, now, S.events, id === 'dt' ? STRAT.DT.calMin : FX.CFG.muteBeforeMin, FX.CFG.muteAfterMin);
    const closed = S.mode === 'live' && !MARKET.isOpen(a.sym, now);
    const tr = a.trend, pass = STRAT.h4Pass(id, side, tr), pip = a.cost.pip || a.pip, comm = FX.commissionPips(a.sym, entry, a.cost), slPips = e.slDist / pip;
    const costly = !STRAT.costOk(id, slPips, a.spread + comm) || (st.maxSpread != null && a.spread > st.maxSpread), active = id === S.strategy;
    const sig = { id: ++sid, strat: id, stratName: st.short, active, sym: a.sym, side, score: e.score, conf: FX.confidence(e.score), price: entry, bid: a.bid, ask: a.ask, spread: a.spread,
      atr: e.atr, sl: L.sl, tp: L.tp, slPips, tpPips: e.tpDist / pip, comm, exp: e.exp || null, costShare: STRAT.costShare(slPips, a.spread + comm), costly,
      reasons: e.reasons, setup: e.setup || null, pa: e.pa || null, ...(e.sx ? { sx: true, grade: e.grade, riskMult: e.riskMult } : {}), ...(e.dt ? { dt: e.dt, grade: e.grade, riskMult: e.riskMult } : {}), trendH4: tr ? tr.up : null, passH4: pass, muted: muted ? muted.title + ' (' + muted.ccy + ')' : null, closed,
      live: S.mode === 'live', tf, barT: tClose, ts: now, t: S.t, time: new Date(now), sessions: MARKET.activeSessions(now).map(s => s.name) };
    a.lastSig[id] = sig;
    if (!active) { S.emit('signal-bg', sig); return sig; }
    a.lastSignal = sig; S.signals.unshift(sig); if (S.signals.length > 300) S.signals.pop();
    S.stats.signals++; S.stats[side === 'BUY' ? 'buy' : 'sell']++; if (sig.muted) S.stats.muted++; if (!pass) S.stats.filtered++;
    S.emit('signal', sig);
    return sig;
  }
  function pushMid(a) { a.mid = (a.bid + a.ask) / 2; a.hist.push(a.mid); if (a.hist.length > 900) a.hist.shift(); }
  function addTick(a, bid, ask, t) { // formująca się świeca z cen bid (tak jak świece cTradera)
    const d = dur(), bt = Math.floor(t / d) * d;
    if (!a.cur || a.cur.t !== bt) a.cur = { t: bt, o: bid, h: bid, l: bid, c: bid };
    a.cur.h = Math.max(a.cur.h, bid); a.cur.l = Math.min(a.cur.l, bid); a.cur.c = bid;
  }

  // ===== symulacja =====
  let simClock = 0, simTicks = 0, simH4n = 0;
  function simWarmup() {
    const d = FX.TF_MIN[S.tf] * 60e3, n = 1100; simClock = Math.floor(Date.now() / d) * d - n * d;
    for (const a of S.assets) {
      const P = FX.pair(a.sym); let px = P.seed * (1 + gauss() * 0.01), drift = 0; a.bars = []; a.h4 = [];
      for (let i = 0; i < n; i++) {
        if (Math.random() < 0.02) drift = gauss() * a.vol * 0.15;
        const o = px, c = o + drift + gauss() * a.vol, h = Math.max(o, c) + Math.abs(gauss()) * a.vol * 0.5, l = Math.min(o, c) - Math.abs(gauss()) * a.vol * 0.5;
        a.bars.push({ t: simClock + i * d, o, h, l, c }); px = c;
      }
      for (let i = 0; i + 16 <= n; i += 16) { const g = a.bars.slice(i, i + 16); a.h4.push({ t: g[0].t, o: g[0].o, h: Math.max(...g.map(b => b.h)), l: Math.min(...g.map(b => b.l)), c: g[15].c }); }
      a.drift = drift; a.bid = px; a.spread = P.spread; a.ask = px + a.spread * a.pip; a.dayOpen = a.bars[a.bars.length - 97].c;
      for (let i = 0; i < 300; i++) a.hist.push(a.bars[n - 300 + i].c);
      a.bars = a.bars.slice(-400); a.lastEvalT = a.bars[a.bars.length - 1].t;
      // M5 (scalping): osobna historia z mniejszą zmiennością, kończąca się na tej samej cenie
      const d5 = 5 * 60e3, v5 = a.vol / Math.sqrt(3); a.m5 = []; let q = px;
      for (let i = 0; i < 700; i++) { const c = q, o = c - gauss() * v5, h = Math.max(o, c) + Math.abs(gauss()) * v5 * 0.5, l = Math.min(o, c) - Math.abs(gauss()) * v5 * 0.5; a.m5.unshift({ t: simClock + n * d - (i + 1) * d5, o, h, l, c }); q = o; }
      // M1 (scalping): historia 1500 świec, też kończąca się na tej samej cenie
      const d1 = 60e3, v1 = a.vol / Math.sqrt(15); a.m1 = []; q = px;
      for (let i = 0; i < 1500; i++) { const c = q, o = c - gauss() * v1, h = Math.max(o, c) + Math.abs(gauss()) * v1 * 0.5, l = Math.min(o, c) - Math.abs(gauss()) * v1 * 0.5; a.m1.unshift({ t: simClock + n * d - (i + 1) * d1, o, h, l, c }); q = o; }
      refreshClosed(a); preview(a);
    }
    simClock += n * d; simH4n = n % 16;
  }
  function simStep() {
    S.t += S.tickMs / 1000; simTicks++;
    const per = S.simBarMs / S.tickMs, d = FX.TF_MIN[S.tf] * 60e3, bt = simClock;
    for (const a of S.assets) {
      const P = FX.pair(a.sym);
      if (Math.random() < 0.004) { a.drift = gauss() * a.vol * 0.15; a.regime = Math.abs(a.drift) > a.vol * 0.08 ? (a.drift > 0 ? 'trend↑' : 'trend↓') : 'range'; }
      const shock = Math.random() < 0.004 ? gauss() * a.vol * 1.5 : 0;
      a.bid += a.drift / per + gauss() * a.vol / Math.sqrt(per) + shock;
      a.spread = Math.max(P.spread * 0.6, P.spread * (1 + gauss() * 0.25) + (shock ? P.spread * 2 : 0));
      a.ask = a.bid + a.spread * a.pip; pushMid(a); a.quoteT = a.rxT = Date.now();
      if (!a.cur) a.cur = { t: bt, o: a.bid, h: a.bid, l: a.bid, c: a.bid };
      a.cur.h = Math.max(a.cur.h, a.bid); a.cur.l = Math.min(a.cur.l, a.bid); a.cur.c = a.bid;
      const sub = Math.floor(((simTicks - 1) % per) / (per / 3)), t5 = bt + sub * 5 * 60e3; // trzy świece M5 w jednej M15
      if (!a.m5cur || a.m5cur.t !== t5) a.m5cur = { t: t5, o: a.bid, h: a.bid, l: a.bid, c: a.bid };
      a.m5cur.h = Math.max(a.m5cur.h, a.bid); a.m5cur.l = Math.min(a.m5cur.l, a.bid); a.m5cur.c = a.bid;
    }
    // M1 w symulacji: każdy tick zamyka jedną świecę M1 (12 ticków na świecę M15, więc minuty 12–14 każdej M15 są pominięte)
    { const k = (simTicks - 1) % per, t1 = bt + Math.floor(k * 15 / per) * 60e3;
      for (const a of S.assets) { const p = a.m1[a.m1.length - 1], o = p ? p.c : a.bid;
        a.m1.push({ t: t1, o, h: Math.max(o, a.bid), l: Math.min(o, a.bid), c: a.bid }); if (a.m1.length > 1500) a.m1.shift(); checkTf(a, 'M1', t1 + 60e3); } }
    if (simTicks % (per / 3) === 0) for (const a of S.assets) { // zamknięcie świecy M5
      if (!a.m5cur) continue; const t5 = a.m5cur.t; a.m5.push(a.m5cur); if (a.m5.length > 700) a.m5.shift(); a.m5cur = null; checkTf(a, 'M5', t5 + 5 * 60e3);
    }
    if (simTicks % per === 0) { // zamknięcie świecy
      simH4n++;
      for (const a of S.assets) {
        a.bars.push(a.cur); if (a.bars.length > 400) a.bars.shift();
        if (!a.h4cur) a.h4cur = { ...a.cur }; else { a.h4cur.h = Math.max(a.h4cur.h, a.cur.h); a.h4cur.l = Math.min(a.h4cur.l, a.cur.l); a.h4cur.c = a.cur.c; }
        if (simH4n % 16 === 0) { a.h4.push(a.h4cur); if (a.h4.length > 300) a.h4.shift(); a.h4cur = null; }
        a.cur = null; a.lastEvalT = bt;
        checkTf(a, S.tf, bt + d);
      }
      simClock += d; S.emit('bar', { tf: S.tf });
    }
    if (simTicks % 4 === 0) { for (const a of S.assets) preview(a); schedTick(); }
    for (const a of S.assets) a.muted = MARKET.mutedBy(a.sym, Date.now(), S.events, FX.CFG.muteBeforeMin, FX.CFG.muteAfterMin);
    S.emit('tick', S);
  }

  // ===== na żywo (cTrader przez aplikację macOS) =====
  let liveTimer = null;
  function onFx(m) {
    if (!m || !m.type) return;
    if (m.type === 'status') { S.conn = m; S.account = m.account || null; dropMissing(m); S.emit('status', m); return; }
    if (m.type === 'calendar') { setEvents(m.events || [], m.src || 'kalendarz', m.updated || Date.now()); return; }
    if (m.type === 'symbols') {
      for (const x of m.list || []) { const a = S.asset(x.sym); if (!a) continue; const P = FX.pair(a.sym);
        a.cost = { pip: x.pip || a.pip, rate: x.rate != null ? x.rate : P.rate != null ? P.rate : FX.COMMISSION_RATE, commissionPipsRT: x.commissionPipsRT != null ? x.commissionPipsRT : undefined, src: x.src };
        if (x.digits) a.digits = x.digits; if (x.pip) a.pip = x.pip;
        if (a.extra) { if (x.pip) P.pip = x.pip; if (x.digits) P.digits = x.digits; } } // instrumenty dodatkowe: pip i cyfry z cTradera
      return; }
    if (S.mode === 'sim') return;
    if (m.type === 'tick') {
      const a = S.asset(m.sym); if (!a) return;
      if (m.bid > 0) a.bid = m.bid; if (m.ask > 0) a.ask = m.ask; if (!(a.bid > 0 && a.ask > 0)) return;
      a.spread = (a.ask - a.bid) / (a.cost.pip || a.pip); a.spreadHist.push(a.spread); if (a.spreadHist.length > 500) a.spreadHist.shift();
      pushMid(a); a.quoteT = m.t || Date.now(); a.rxT = Date.now(); addTick(a, a.bid, a.ask, a.quoteT);
      // opóźnienie: serwer cTrader → aplikacja (gdy cTrader podał czas serwera; zawiera różnicę zegarów) i aplikacja → strona
      if (m.rx) { const L = { t: a.rxT, srv: m.srv ? m.rx - m.srv : null, ipc: Math.max(0, a.rxT - m.rx) }; a.lat = L; S.lat.push({ sym: a.sym, ...L }); if (S.lat.length > 3000) S.lat.splice(0, 500); }
      return;
    }
    if (m.type === 'bars') {
      const a = S.asset(m.sym); if (!a || !Array.isArray(m.bars)) return;
      if (m.tf === 'H4') { a.h4 = m.bars.slice(-300); a.trend = FX.trendH4(a.h4); return; }
      if (m.tf === 'D1') { const b = m.bars[m.bars.length - 1]; if (b) a.dayOpen = b.o; return; }
      if (m.tf === 'M1' && S.tf !== 'M1') { // scalping: osobny strumień świec M1
        const prev1 = a.m1LastT; a.m1 = m.bars.slice(-1500); const l1 = a.m1[a.m1.length - 1]; if (!l1) return;
        if (!prev1) { a.m1LastT = l1.t; return; }
        if (l1.t > prev1) { a.m1LastT = l1.t; if (Date.now() - (l1.t + 60e3) < 60e3) checkTf(a, 'M1', l1.t + 60e3); }
        return;
      }
      if (m.tf === 'M5' && S.tf !== 'M5') { // osobny strumień świec M5 (CPR w sieci decyzyjnej)
        const prev5 = a.m5LastT; a.m5 = m.bars.slice(-700); const l5 = a.m5[a.m5.length - 1]; if (!l5) return;
        if (!prev5) { a.m5LastT = l5.t; return; }
        if (l5.t > prev5) { a.m5LastT = l5.t; const d5 = 5 * 60e3; if (Date.now() - (l5.t + d5) < d5) checkTf(a, 'M5', l5.t + d5); }
        return;
      }
      if (m.tf !== S.tf) return;
      const prevLast = a.lastEvalT; a.bars = m.bars.slice(-400);
      const last = a.bars[a.bars.length - 1]; if (!last) return;
      if (!a.hist.length) for (const b of a.bars.slice(-300)) a.hist.push(b.c);
      if (!prevLast) { a.lastEvalT = last.t; refreshClosed(a); preview(a); return; } // historia startowa: bez sygnałów wstecz
      if (last.t > prevLast) { a.lastEvalT = last.t; const d = dur(); if (Date.now() - (last.t + d) < d) checkTf(a, S.tf, last.t + d); else refreshClosed(a); S.emit('bar', { tf: S.tf, sym: a.sym }); }
    }
  }
  // Instrumenty dodatkowe, których broker nie ma na koncie: usuwane z listy dopiero, gdy broker połączył się z tą samą listą
  // i sam je zgłosił (status.missing). Wcześniej strona usuwała je na podstawie listy symboli z poprzedniego połączenia
  // (odtworzonej zaraz po przeładowaniu, przed nowym połączeniem) — wtedy wszystkie nowe instrumenty znikały jako „brak u brokera”.
  function dropMissing(m) {
    if (m.state !== 'live' || !Array.isArray(m.missing) || !Array.isArray(m.extras) || m.extras.join(',') !== S.extras.join(',')) return;
    const gone = m.missing.filter(sym => S.asset(sym));
    S.missing = m.missing.slice();
    if (gone.length && S.mode === 'init') S.assets = S.assets.filter(a => !gone.includes(a.sym));
    S.emit('instruments', S);
  }
  function liveStep() {
    S.t += S.tickMs / 1000; simTicks++;
    if (simTicks % 4 === 0) { for (const a of S.assets) preview(a); schedTick(); }
    const now = Date.now();
    for (const a of S.assets) { a.open = MARKET.isOpen(a.sym, now); a.muted = MARKET.mutedBy(a.sym, now, S.events, FX.CFG.muteBeforeMin, FX.CFG.muteAfterMin); }
    S.emit('tick', S);
  }
  function setEvents(ev, src, updated) {
    const now = Date.now();
    S.events = ev.length ? ev : MARKET.nfpRule(now - 7 * 86400e3, now + 40 * 86400e3);
    S.calSrc = ev.length ? src : 'reguła (kalendarz niedostępny)'; S.calUpdated = updated || 0;
    S.emit('calendar', S.events);
  }
  setEvents([], '', 0);

  S.startSim = () => { S.mode = 'sim'; simWarmup(); setInterval(simStep, S.tickMs); };
  S.startLive = () => { S.mode = 'live'; if (!liveTimer) liveTimer = setInterval(liveStep, S.tickMs); };
  S.onFx = onFx;
  S.barDur = dur;
  return S;
})();

const UI = {
  C, fmt, clamp, rnd, gauss,
  px(a, x) { return Number(x).toFixed(a.digits); },
  pips(x, d = 1) { return (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d).replace('.', ','); },
  canvas(el) {
    const cv = document.createElement('canvas'); cv.style.cssText = 'display:block;width:100%;height:100%';
    el.appendChild(cv); const o = { cv, ctx: cv.getContext('2d'), w: 1, h: 1 };
    const fit = () => { const r = el.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
      o.w = Math.max(1, r.width); o.h = Math.max(1, r.height); cv.width = o.w * d; cv.height = o.h * d; o.ctx.setTransform(d, 0, 0, d, 0, 0); };
    fit(); new ResizeObserver(fit).observe(el); return o;
  },
  time(d) { return d.toTimeString().slice(0, 8); },
  hhmm(t) { return new Date(t).toTimeString().slice(0, 5); },
  css(id, text) { if (!document.getElementById(id)) { const s = document.createElement('style'); s.id = id; s.textContent = text; document.head.appendChild(s); } },
  esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  // wybrana para (wspólna dla wykresu i panelu oceny)
  focus: 'EUR/USD', _f: [], setFocus(s) { this.focus = s; this._f.forEach(f => f(s)); }, onFocus(f) { this._f.push(f); }
};

const Panels = (() => {
  const list = [];
  return {
    register(name, impl) { list.push({ name, impl }); },
    start() {
      const live = [];
      for (const { name, impl } of list) {
        const sec = document.querySelector(`[data-panel="${name}"] .body`);
        if (!sec) { console.warn('brak panelu', name); continue; }
        try { impl.init && impl.init(sec, SIM, UI); impl.__n = name; impl.__s = sec.parentElement; live.push(impl); } catch (e) { console.error(name, e); window.__errs = (window.__errs || []).concat(name + ': ' + e.message); }
      }
      list.length = 0; list.push(...live);
      let last = performance.now();
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const loop = now => { const dt = Math.min(0.1, (now - last) / 1000); last = now;
        for (const p of list) { if (p.__s && p.__s.hidden) continue; try { p.frame && p.frame(now, reduce ? dt * 0.25 : dt); } catch (e) { console.error(e); window.__errs = (window.__errs || []).concat(p.__n + ': ' + e.message); } }
        requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
  };
})();
