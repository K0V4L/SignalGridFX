// Handel na koncie IC Markets przez cTrader (domyślnie WYŁĄCZONY). Logika limitów i zleceń, bez interfejsu.
// Kolejność wymuszona: konto demo → tryb z potwierdzeniem → automat.
//   - konto live można włączyć dopiero po 10 zamkniętych transakcjach aplikacji na koncie demo,
//   - automat na koncie live dopiero po 5 zleceniach potwierdzonych ręcznie na tym koncie;
//     na koncie demo automat można włączyć od razu (decyzja użytkownika, 15.12.2026).
// Limity: ryzyko na transakcję w % salda (wielkość z odległości SL), dzienna strata w % (potem blokada do północy),
// maks. 5 pozycji (od 15.12.2026, wcześniej 3), jedna na parę, łączna dźwignia (wartość pozycji / saldo) najwyżej 1:500 na demo i na live (od 17.12.2026, wcześniej 1:100)
// (decyzje użytkownika 15.12.2026: najpierw demo, potem także live — LIVE_LEV).
// Źródło wejść (decyzja użytkownika 15.12.2026): domyślnie sieć decyzyjna — werdykt pary wchodzi w ALERT (≥ 70) → zlecenie rynkowe.
//   Sygnały strategii (reguła progu na świecy) są wtedy tylko informacją; ustawienie source = 'strat' przywraca stary sposób.
//   Aplikacja składa wyłącznie zlecenia rynkowe (żadnych oczekujących).
// Rotacja przy pełnym limicie (ROT): siła pozycji = bieżący werdykt sieci dla jej pary, gdy sieć wskazuje kierunek pozycji;
//   gdy wskazuje przeciwny — min(50, 100 − werdykt); brak danych — 50. Siła nowego sygnału = jego werdykt.
//   Zamykamy jedną pozycję, jeśli nowy sygnał jest silniejszy o co najmniej ROT.minEdge pkt, a pozycja trwa co najmniej ROT.minHoldMin min.
//   Spośród takich bierzemy najsłabszą; gdy kilka ma siłę w granicach ROT.tie pkt od najsłabszej — tę z największą stratą.
//   Najwyżej jedna rotacja na ROT.gapSec s. Po zamknięciu otwieramy nową pozycję.
// SL/TP idą razem ze zleceniem do brokera; gdy pozycja nie ma ich po wykonaniu, aplikacja je dopisuje albo zamyka pozycję.
// Strategie z limitem czasu (scalping, wybicie londyńskie): pozycja bez SL/TP do tej chwili jest zamykana po cenie rynkowej (sprawdzane co 10 s).
// Trailing stop (shared/trailing.js, domyślnie włączony): po zysku trailBeR × SL stop idzie na wejście, potem trailAtr × ATR za ceną.
// Nowy SL jest wysyłany do brokera (ProtoOAAmendPositionSLTPReq, z niezmienionym TP) najwyżej co 5 s na pozycję i tylko w stronę zysku.
// Dotyczy wyłącznie pozycji otwartych przez aplikację (etykieta SGFX). Wyłączenie trailingu zostawia SL u brokera tam, gdzie już jest.
// Price Action z sieci decyzyjnej (prośba użytkownika 16.12.2026, sig.pa):
//   - wielkość: setup A+ (≥ 85 pkt) pełne ryzyko riskPct, setup B (70–84) połowa (sig.riskMult) — B tylko ręcznie (automat pomija, 18.12.2026),
//   - wyjście wg priorytetu: 1) SL u brokera (unieważnienie formacji) — zawsze 100%; 2) TP1 = najbliższa przeciwna strefa H4:
//     zamknięcie 50% pozycji i stop na wejście, reszta do TP u brokera (kolejny poziom H4); 3) przed TP1 silna formacja przeciwna
//     (objęcie albo Fakey) na zamkniętej świecy H1 → zamknięcie całości; 4) po TP1 trailing po strukturze: stop pod kolejny dołek H1 (KUP)
//     albo nad kolejny szczyt H1 (SPRZEDAJ), tylko w stronę zysku. Break-even po 1 × SL (trailBeR) działa także przed TP1;
//     trailing ATR nie dotyczy tych pozycji. Dane o strukturze i formacjach przysyła strona (paManage), bo tam są świece.
// Scalping M1 (sig.sx, specyfikacja użytkownika 16.12.2026): wielkość jak wyżej (A+ ≥ 85 pełne ryzyko, 70–84 połowa).
//   Na każdej zamkniętej świecy M1 strona przysyła dane wyjścia (sxManage); macierz STRAT.sxExit liczy presję na zamknięcie:
//   ≥ 75 → zamknięcie całości po cenie rynkowej; 50–74 → zamknięcie 50% i stop na wejście (raz na pozycję). Trailing ATR nie dotyczy tych pozycji.
// Daytrading (sig.dt, prośba użytkownika 16.12.2026): wielkość jak wyżej (A+ ≥ 85 pełne ryzyko, 70–84 połowa). Bez pozycji na noc:
//   zamknięcie najpóźniej 16:55 czasu NY (jak scalping) i po 6 h. TP1 = 1,5R (gdy TP ≥ 2,5R): zamknięcie 50% i stop na wejście.
//   Na każdej zamkniętej świecy M15 strona przysyła dane wyjścia (dtManage); macierz STRAT.dtExit: ≥ 75 całość, 50–74 połowa + stop na wejście (raz).
//   Trailing ATR nie dotyczy tych pozycji.
'use strict';
const fs = require('fs'), path = require('path');
const FX = require('./shared/fx.js');
const MARKET = require('./shared/market.js');
const TRAIL = require('./shared/trailing.js');
const SCHED = require('./shared/schedule.js');
const STRAT = require('./shared/strategies.js');

const LABEL = 'SGFX';
// Zlecenia ręczne przy WYŁĄCZONYM handlu aplikacji (prośba użytkownika 17.12.2026, gdy handluje serwer VPS): osobna etykieta,
// więc ani handel aplikacji, ani serwer (server/) nie liczą ich do limitów, nie zamieniają i nie prowadzą trailingiem — chronią je SL i TP u brokera.
const LABEL_M = 'SGFX-M';
// pozycja otwarta ręcznie z aplikacji: etykieta SGFX-M (handel wyłączony) albo SGFX z komentarzem „SGFX R …” / „SGFX VPS R …” (handel włączony)
const isManualPos = (label, comment) => label === LABEL_M || (label === LABEL && /^SGFX( VPS)? R( |$)/.test(comment || ''));
// strategia zlecenia automatu (prośba użytkownika 18.12.2026: kolumna „strategia” w Dzienniku Taśmy): na końcu komentarza „ S:<id strategii>”,
// np. „SGFX VPS 12 S:pa”. Wejście z sieci decyzyjnej = strategia jej profilu (swing → grid). Zlecenia sprzed zmiany i ręczne nie mają znacznika.
const stratTag = sig => { const id = sig.src === 'net' ? (sig.profile === 'swing' ? 'grid' : sig.profile) : sig.strat; return id && STRAT.BY[id] ? ' S:' + id : ''; };
const stratOf = comment => { const m = / S:([a-z0-9]+)$/.exec(comment || ''); return m && STRAT.BY[m[1]] ? STRAT.BY[m[1]].short : null; };
const LIVE_LEV = 500;
const DEF = { v: 5, source: 'net', enabled: false, exec: 'confirm', riskPct: 1, dailyLossPct: 5, maxOpen: 5, maxLeverage: 500, useH4: true, minConf: 0.6, confirmSec: 30, maxSlipPips: 3, accountId: null, trailOn: TRAIL.DEF.on, trailBeR: TRAIL.DEF.beR, trailAtr: TRAIL.DEF.atrK, manualNoConfirm: false };
const CAP = { riskPct: [0.05, 2], dailyLossPct: [0.5, 10], maxOpen: [1, 5], maxLeverage: [1, 500], minConf: [0, 0.99], confirmSec: [5, 120], maxSlipPips: [0.2, 20], trailBeR: TRAIL.CAP.beR, trailAtr: TRAIL.CAP.atrK };
const GATE = { demoClosed: 10, confirmed: 5 };
const ROT = { minEdge: 10, tie: 3, minHoldMin: 5, gapSec: 60 };
const SOURCES = { net: 'sieć decyzyjna (ALERT)', strat: 'sygnały strategii' };

function createTrader({ dir, broker, origin = '', confirm = async () => false, notify = () => {}, onChange = () => {}, now = () => Date.now(), log = () => {}, calendar = () => [] }) {
  const file = path.join(dir, 'handel.json');
  let dtStorageFault = false;
  let st = { settings: { ...DEF }, counters: { demoClosed: 0, confirmed: {} }, day: null, history: [], expiry: {}, trail: {}, closed: [] };
  try { const s = JSON.parse(fs.readFileSync(file, 'utf8')); if (s.settings && !(s.settings.v >= 2)) { s.settings.maxOpen = DEF.maxOpen; s.settings.source = DEF.source; } // migracja: limit 3 → 5, wejścia z sieci
    if (s.settings && !(s.settings.v >= 3)) s.settings.maxLeverage = DEF.maxLeverage; // migracja: dźwignia 1:10 → 1:100 (teraz od razu domyślna)
    if (s.settings && !(s.settings.v >= 4)) { s.settings.v = 4; s.settings.riskPct = DEF.riskPct; s.settings.dailyLossPct = DEF.dailyLossPct; } // migracja: ryzyko 0,5% → 1%, dzienna strata 2% → 5% (decyzja użytkownika 15.12.2026)
    if (s.settings && !(s.settings.v >= 5)) { s.settings.v = 5; s.settings.maxLeverage = DEF.maxLeverage; } // migracja: dźwignia 1:100 → 1:500 (decyzja użytkownika 17.12.2026)
    st = { ...st, ...s, settings: { ...DEF, ...(s.settings || {}) }, counters: { demoClosed: 0, confirmed: {}, ...(s.counters || {}) } }; }
  catch (e) { if (e.code !== 'ENOENT') { dtStorageFault = true; log('Daytrading: błąd odczytu stanu: ' + e.message); notify('Handel wstrzymany', 'Nie udało się odczytać stanu Daytradingu: ' + e.message); } }
  if (!SOURCES[st.settings.source]) st.settings.source = DEF.source;
  if (!st.expiry || typeof st.expiry !== 'object') st.expiry = {};
  if (!st.trail || typeof st.trail !== 'object') st.trail = {};
  if (!st.nyCut || typeof st.nyCut !== 'object') st.nyCut = {}; // pozycje scalpingu zamykane 5 min przed zamknięciem NY
  if (!Array.isArray(st.closed)) st.closed = [];
  if (!st.sx || typeof st.sx !== 'object') st.sx = {}; // pozycje Scalping M1: śledzenie świec i macierz wyjścia
  if (!st.dt || typeof st.dt !== 'object') st.dt = {}; // pozycje Daytradingu: TP1, śledzenie świec M15 i macierz wyjścia
  if (!st.dtLedger || typeof st.dtLedger !== 'object') st.dtLedger = { day: null, n: 0, per: {}, pending: null };
  if (!st.pa || typeof st.pa !== 'object') st.pa = {}; // pozycje Price Action z sieci: TP1, częściowe zamknięcie, trailing po strukturze
  st.settings.enabled = false; // po uruchomieniu aplikacji handel zawsze startuje wyłączony
  let asking = false, busy = false, lastRot = 0;
  const save = () => { if (!dtStorageFault) persistDt(); };
  const changed = () => { save(); try { onChange(); } catch {} };
  const hist = (kind, text, extra = {}) => { st.history.unshift({ t: now(), kind, text, ...extra }); if (st.history.length > 300) st.history.length = 300; changed(); };
  function persistDt() {
    if (dtStorageFault) return false;
    try { const tmp = file + '.dt.tmp'; fs.writeFileSync(tmp, JSON.stringify(st, null, 1)); fs.renameSync(tmp, file); return true; }
    catch (e) { dtStorageFault = true; st.settings.enabled = false; log('Daytrading: błąd zapisu stanu: ' + e.message); notify('Handel wstrzymany', 'Nie udało się zapisać stanu Daytradingu: ' + e.message); return false; }
  }
  function dtRoll() {
    const L = st.dtLedger, day = STRAT.tradingDay(now());
    if (L.day !== day && !L.pending) { L.day = day; L.n = 0; L.per = {}; }
    return L;
  }
  function dtCount(L, sym) { L.n++; L.per[sym] = (L.per[sym] || 0) + 1; L.pending = null; }
  function initDtPosition(pos, sig, openT) {
    const d = sig.side === 'BUY' ? 1 : -1, slD = Math.abs(pos.price - pos.sl);
    st.dt[pos.id] = { sym: sig.sym, side: sig.side, entry: pos.price, openT, bars: 0, stale: 0, best: null, half: false, lastT: null, units0: pos.units, mr: !!sig.dt.mr,
      tp1: sig.dt.tp1R ? +(pos.price + d * sig.dt.tp1R * slD).toFixed((broker.symbols[sig.sym] || {}).digits || 5) : null, name: sig.dt.name || '' };
  }
  function recoverDtPending() {
    const L = st.dtLedger, pending = L.pending;
    if (!pending) return null;
    const found = appPositions().find(p => p.comment === pending.comment && broker.account && broker.account.id === pending.account);
    if (!found) return 'niepotwierdzone zlecenie Daytradingu: sprawdź stan u brokera';
    if (!pending.dt || !(found.sl > 0) || !(found.tp > 0)) return 'niepotwierdzone SL/TP lub dane pozycji Daytradingu: sprawdź stan u brokera';
    initDtPosition(found, pending, found.openT || pending.started);
    if (pending.exp) st.expiry[found.id] = pending.exp;
    if (pending.nyCut) st.nyCut[found.id] = true;
    if (pending.counted) L.pending = null; else dtCount(L, pending.sym);
    if (!persistDt()) return 'błąd zapisu limitu Daytradingu';
    dtRoll(); return null;
  }
  const acct = () => broker.account;
  const localDate = t => { const d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };

  function rollDay() {
    const d = localDate(now());
    if (!st.day || st.day.date !== d) { st.day = { date: d, startBalance: broker.balance || null, realized: 0, halted: false }; changed(); }
    if (st.day.startBalance == null && broker.balance) st.day.startBalance = broker.balance;
  }
  // wartość 1 jednostki ruchu ceny w walucie konta (dla pary QUOTE: 1 jednostka ceny = 1 QUOTE na jednostkę wolumenu)
  const quoteCcy = sym => FX.quoteOf(sym); // para: druga waluta; surowiec/indeks: waluta kwotowania z katalogu (FX.EXTRA)
  const toAcc = (amount, ccy) => FX.convert(amount, ccy, broker.ccy, broker.mids());
  function upnl(p) { const q = broker.quotes[p.sym]; if (!q || !(q.bid > 0)) return 0; const px = p.side === 'BUY' ? q.bid : q.ask, v = (px - p.price) * (p.side === 'BUY' ? 1 : -1) * p.units; return toAcc(v, quoteCcy(p.sym)) || 0; }
  const appPositions = () => (broker.positions || []).filter(p => p.label === LABEL && p.sym);
  // pula automatu (prośba użytkownika 18.12.2026): pozycje otwarte ręcznie (KUP/SPRZEDAJ, panel Handel; komentarz „SGFX R …” albo etykieta SGFX-M)
  // nie liczą się do limitu pozycji, blokady „para ma już otwartą pozycję”, zamiany przy pełnym limicie ani dziennego limitu straty
  const autoPositions = () => appPositions().filter(p => !isManualPos(p.label, p.comment));
  const manualPositions = () => (broker.positions || []).filter(p => p.sym && isManualPos(p.label, p.comment));
  function dayPnl() { rollDay(); const u = autoPositions().reduce((s, p) => s + upnl(p), 0); return { realized: st.day.realized, upnl: u, pnl: st.day.realized + u }; }
  function checkDailyLoss() {
    const d = dayPnl(), lim = (st.day.startBalance || broker.balance || 0) * st.settings.dailyLossPct / 100;
    if (!st.day.halted && lim > 0 && d.pnl <= -lim) { st.day.halted = true; hist('blokada', `Dzienna strata ${d.pnl.toFixed(2)} ${broker.ccy} przekroczyła limit ${st.settings.dailyLossPct}% (${lim.toFixed(2)}). Nowe zlecenia wstrzymane do północy. Otwarte pozycje mają SL/TP u brokera.`); notify('Handel: blokada do północy', 'Przekroczono dzienny limit straty.'); }
    return st.day.halted;
  }
  function gates() { const a = acct(); const conf = a ? (st.counters.confirmed[a.id] || 0) : 0;
    const demo = !!a && !a.isLive;
    return { demoClosed: st.counters.demoClosed, liveUnlocked: st.counters.demoClosed >= GATE.demoClosed, confirmedHere: conf, autoUnlocked: demo || conf >= GATE.confirmed, autoFree: demo, need: GATE }; }

  const lev = () => acct() && acct().isLive ? Math.min(LIVE_LEV, st.settings.maxLeverage) : st.settings.maxLeverage;
  // Wielkość pozycji (jednostki) z ryzyka i odległości SL, z limitem dźwigni i krokami wolumenu symbolu.
  function size(sig, exceptId = null) {
    const S = broker.symbols[sig.sym], bal = broker.balance, qc = quoteCcy(sig.sym);
    if (!S || !(bal > 0)) return { error: 'brak danych konta albo symbolu' };
    const perUnit = toAcc(1, qc); if (!perUnit) return { error: `brak kursu do przeliczenia ${qc} → ${broker.ccy}` };
    const slDist = Math.abs(sig.price - sig.sl), rm = sig.riskMult > 0 && sig.riskMult <= 1 ? sig.riskMult : 1, riskAmt = bal * st.settings.riskPct * rm / 100;
    let units = riskAmt / (slDist * perUnit);
    const notionalPerUnit = toAcc(sig.price, qc), used = appPositions().filter(p => p.id !== exceptId).reduce((s, p) => s + (toAcc(p.price, quoteCcy(p.sym)) || 0) * p.units, 0);
    const levMax = (lev() * bal - used) / notionalPerUnit, capped = units > levMax;
    units = Math.min(units, levMax, (S.maxVolume || Infinity) / 100);
    const step = (S.stepVolume || S.minVolume || 100000) / 100, min = (S.minVolume || 100000) / 100;
    units = Math.floor(units / step + 1e-9) * step;
    if (!(units >= min)) return { error: capped ? 'limit dźwigni 1:' + lev() + ' nie pozwala na minimalną pozycję' : `przy ryzyku ${+(st.settings.riskPct * rm).toFixed(2)}% pozycja byłaby mniejsza niż minimum brokera (${min} jedn.)` };
    return { units, riskAmt: units * slDist * perUnit, notional: units * notionalPerUnit, lev: (used + units * notionalPerUnit) / bal, capped };
  }

  // siła 0–100: werdykt sieci w kierunku pozycji (patrz ROT na górze pliku)
  function strength(p, map) { const x = map && map[p.sym]; if (!x || !isFinite(x.v)) return 50;
    const d = p.side === 'BUY' ? 1 : -1; return x.dir === d ? x.v : Math.min(50, 100 - x.v); }
  // którą pozycję zamknąć dla nowego sygnału (albo null + powód)
  function pickRotation(sig, open) {
    const nv = Number(sig.verdict); if (!isFinite(nv)) return { why: 'brak werdyktu sieci dla nowego sygnału' };
    if (now() - lastRot < ROT.gapSec * 1e3) return { why: `ostatnia zamiana mniej niż ${ROT.gapSec} s temu` };
    const all = open.map(p => ({ p, s: strength(p, sig.strengths), u: upnl(p), age: p.openT ? (now() - p.openT) / 60e3 : Infinity }));
    const c = all.filter(x => x.age >= ROT.minHoldMin && nv >= x.s + ROT.minEdge);
    if (!c.length) { const w = all.reduce((m, x) => x.s < m.s ? x : m, all[0]);
      return { why: `nowy sygnał (siła ${nv}) nie jest o ${ROT.minEdge} pkt silniejszy od żadnej pozycji trzymanej ≥ ${ROT.minHoldMin} min (najsłabsza ${w ? w.p.sym + ' ' + w.s : '–'})` }; }
    const min = Math.min(...c.map(x => x.s)), weak = c.filter(x => x.s <= min + ROT.tie).sort((x, y) => x.u - y.u);
    return { pick: weak[0], nv, tie: weak.length > 1 };
  }

  // zlecenia ręczne bez okienka potwierdzenia (prośba użytkownika 17.12.2026): tylko na koncie demo; na live zawsze z potwierdzeniem
  const noAsk = a => !!(st.settings.manualNoConfirm && a && !a.isLive);
  async function onSignal(sig) {
    const s = st.settings; if (!s.enabled) return sig.src === 'manual' && !origin ? manualOff(sig) : { skip: 'handel wyłączony' };
    if (dtStorageFault) return { skip: 'błąd zapisu lub odczytu stanu Daytradingu' };
    const manual = sig.src === 'manual'; // kliknięcie w Kwotowaniach: zawsze z okienkiem potwierdzenia, bez filtrów źródła, pewności i H4
    const src = sig.src === 'net' ? 'net' : 'strat';
    if (!manual && src !== s.source) return { skip: `źródło wejść: ${SOURCES[s.source]}` }; // bez wpisu w dzienniku — to normalne
    const a = acct(), skip = why => { hist('pominięto', `${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym}: ${why}`); return { skip: why }; };
    if (!sig.live) return skip('sygnał z symulacji');
    // instrumenty dodatkowe (inne pary, surowce, indeksy): tylko Swing H4, Scalping M1, Price Action i Daytrading; zlecenie ręczne zawsze dozwolone
    if (!manual && FX.isExtra(sig.sym) && !(src === 'net' ? ['swing', 'sx', 'pa', 'dt'].includes(sig.profile) : STRAT.allows(sig.strat, sig.sym))) return skip('instrument dodatkowy: tylko strategie Swing H4, Scalping M1, Price Action i Daytrading');
    if (!broker.connected() || !a) return skip('brak połączenia z cTraderem');
    if (s.accountId !== a.id) return skip('zmieniono konto: włącz handel ponownie');
    if (sig.closed || !MARKET.isOpen(sig.sym, now())) return skip('rynek zamknięty');
    // prośba użytkownika 17.12.2026: między sesjami (po zamknięciu NY, przed Tokio) automat nie otwiera nowych pozycji; otwarte i ich SL/TP bez zmian, zlecenie ręczne dozwolone
    if (!manual && MARKET.betweenSessions(now())) return skip('między sesjami (po zamknięciu Nowego Jorku, przed Tokio): mała płynność, nowych pozycji nie otwieram');
    if (sig.muted) return skip('wyciszony: ' + sig.muted);
    if (sig.costly) return skip(`spread + prowizja to ${Math.round((sig.costShare || 0) * 100)}% SL — za drogo dla tej strategii`);
    if (SCHED.isIntraday(sig) && SCHED.inScalpCutoff(now())) return skip(`${SCHED.isDay(sig) ? 'daytrading' : 'scalping'}: 5 min przed zamknięciem sesji NY nie otwieram nowych pozycji`);
    if (SCHED.isIntraday(sig)) { const cut = SCHED.scalpCutoff(now()); if (!sig.exp || cut < sig.exp) sig = { ...sig, exp: cut, nyCut: true }; }
    if (sig.exp && sig.exp <= now() + 60e3) return skip('za mało czasu do wyjścia po czasie');
    if (!manual && s.useH4 && !sig.passH4) return skip(sig.trendH4 == null ? 'brak danych trendu H4' : 'kierunek przeciw trendowi H4');
    // decyzja użytkownika 18.12.2026: setup B (70–84 pkt, połowa ryzyka) automat NIE otwiera — tylko ręcznie (KUP/SPRZEDAJ w kolumnie Stan Kwotowań); automat otwiera wyłącznie A+ (≥ 85)
    if (!manual && sig.riskMult > 0 && sig.riskMult < 1) return skip(`setup ${(sig.pa && sig.pa.grade) || (sig.dt && sig.dt.grade) || sig.grade || 'B'} (70–84 pkt): tylko ręcznie — przycisk KUP/SPRZEDAJ w Kwotowaniach`);
    if (!manual && sig.conf < s.minConf) return skip(`pewność ${Math.round(sig.conf * 100)}% < ${Math.round(s.minConf * 100)}%`);
    if (a.isLive && !gates().liveUnlocked) return skip('konto live jeszcze zablokowane');
    if (s.exec === 'auto' && !gates().autoUnlocked) { s.exec = 'confirm'; changed(); }
    if (checkDailyLoss()) return skip('dzienny limit straty — blokada do północy');
    if (asking || busy) return skip('trwa inne zlecenie');
    busy = true;
    try {
      try { await broker.reconcile(); }
      catch (e) { if (SCHED.isDay(sig)) return skip(`nie udało się uzgodnić pozycji: ${e.message}`); }
      const isDay = SCHED.isDay(sig), L = isDay ? dtRoll() : null;
      if (L) {
        if (dtStorageFault) return skip('błąd zapisu stanu Daytradingu');
        const pendingError = recoverDtPending(); if (pendingError) return skip(pendingError);
        if (!sig.dt) return skip('brak danych zarządzania pozycją Daytradingu');
        if (L.n >= STRAT.DT.maxDay) return skip(`limit ${STRAT.DT.maxDay} pozycji Daytradingu dziennie`);
        if ((L.per[sig.sym] || 0) >= STRAT.DT.maxPairDay) return skip(`limit ${STRAT.DT.maxPairDay} pozycji Daytradingu na parę`);
        const event = MARKET.mutedBy(sig.sym, now(), calendar(), STRAT.DT.calMin, FX.CFG.muteAfterMin);
        if (event) return skip('wyciszony: ' + event.title);
      }
      const open = autoPositions(), mine = manualPositions();
      if (!manual && open.some(p => p.sym === sig.sym)) return skip('para ma już otwartą pozycję'); // ręcznie wolno dobierać (prośba użytkownika 17.12.2026)
      let rot = null;
      if (manual && mine.length >= s.maxOpen) return skip(`ręcznych pozycji ${mine.length}/${s.maxOpen} — zamknij którąś`);
      if (!manual && open.length >= s.maxOpen) {
        if (open.length > s.maxOpen) return skip(`otwartych pozycji ${open.length}/${s.maxOpen}`);
        const r = pickRotation(sig, open); if (!r.pick) return skip(`otwartych pozycji ${open.length}/${s.maxOpen}; ${r.why}`);
        rot = r;
      }
      const drift = () => { const q = broker.quotes[sig.sym], S = broker.symbols[sig.sym]; if (!q || !S) return Infinity; return Math.abs((sig.side === 'BUY' ? q.ask : q.bid) - sig.price) / S.pip; };
      if (drift() > s.maxSlipPips) return skip(`cena uciekła o ${drift().toFixed(1)} pips od sygnału`);
      const z = size(sig, rot ? rot.pick.p.id : null); if (z.error) return skip(z.error);
      const rotTxt = rot ? `${rot.pick.p.sym} ${rot.pick.p.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} (siła ${rot.pick.s}, wynik ${rot.pick.u >= 0 ? '+' : ''}${rot.pick.u.toFixed(2)} ${broker.ccy}${rot.tie ? ', najbardziej stratna z równie słabych' : ''}) → nowy sygnał siła ${rot.nv}` : '';
      const text = `${sig.side === 'BUY' ? 'Kupić' : 'Sprzedać'} ${sig.sym}: ${z.units.toLocaleString('pl-PL')} jedn. (ryzyko ok. ${z.riskAmt.toFixed(2)} ${broker.ccy}${sig.pa && sig.pa.grade ? `, Price Action ${sig.pa.grade} ${sig.pa.score} pkt${sig.riskMult < 1 ? ' — połowa ryzyka' : ''}` : ''}${sig.sx ? `, scalping ${sig.grade || ''}${sig.verdict != null ? ` ${sig.verdict} pkt` : ''}${sig.riskMult < 1 ? ' — połowa ryzyka' : ''}` : ''}${sig.dt ? `, Daytrading ${sig.dt.grade || ''}${sig.dt.score != null ? ` ${sig.dt.score} pkt` : ''}${sig.riskMult < 1 ? ' — połowa ryzyka' : ''}` : ''}, dźwignia ${z.lev.toFixed(1)}:1)?${rot ? ` Najpierw zamknę ${rotTxt}.` : ''}`;
      if ((s.exec !== 'auto' || manual) && !(manual && noAsk(a))) {
        asking = true; changed();
        let ok = false; try { ok = await confirm(sig, text, { ...s, isLive: a.isLive, units: z.units, ccy: broker.ccy, riskAmt: z.riskAmt }); } finally { asking = false; changed(); }
        if (!ok) return skip('nie potwierdzono');
        if (!s.enabled) return skip('handel wyłączono w trakcie');
        if (drift() > s.maxSlipPips) return skip(`po potwierdzeniu cena uciekła o ${drift().toFixed(1)} pips`);
      }
      if (L) {
        const event = MARKET.mutedBy(sig.sym, now(), calendar(), STRAT.DT.calMin, FX.CFG.muteAfterMin);
        if (event) return skip('wyciszony po potwierdzeniu: ' + event.title);
      }
      if (rot) {
        const v = rot.pick.p;
        try { await broker.closePosition(v.id, v.units); lastRot = now(); delete st.expiry[v.id]; delete st.trail[v.id];
          hist('zamiana', `Limit ${s.maxOpen} pozycji: zamykam ${rotTxt} ${sig.sym}.`, { sym: v.sym }); }
        catch (e) { hist('błąd', `Nie udało się zamknąć ${v.sym} przed zamianą: ${e.message}. Nowej pozycji nie otwieram.`, { sym: v.sym }); return { error: e.message }; }
        await broker.reconcile().catch(() => {});
        if (autoPositions().length >= s.maxOpen) return skip('po zamknięciu nadal pełny limit pozycji');
      }
      const slDist = Math.abs(sig.price - sig.sl), tpDist = Math.abs(sig.tp - sig.price);
      let pos, dtInitialized = false;
      const tag = (origin ? `SGFX ${origin}` : 'SGFX') + (manual ? ' R' : ''), comment = (L ? `${tag} DT ${now()} ${sig.id}` : `${tag} ${sig.id}`) + (manual ? '' : stratTag(sig)); // origin 'VPS' = serwer (server/core.js), podpis „serwer” w kolumnie „kto”
      if (L) {
        const event = MARKET.mutedBy(sig.sym, now(), calendar(), STRAT.DT.calMin, FX.CFG.muteAfterMin);
        if (event) return skip('wyciszony przed wysłaniem zlecenia: ' + event.title);
        dtRoll(); L.pending = { sym: sig.sym, side: sig.side, account: a.id, comment, dt: sig.dt, exp: sig.exp, nyCut: !!sig.nyCut, started: now() };
        if (!persistDt()) return skip('błąd zapisu limitu Daytradingu');
      }
      try { pos = await broker.placeMarket({ sym: sig.sym, side: sig.side, units: z.units, slDist, tpDist, label: LABEL, comment }); }
      catch (e) {
        if (L && e.definitive === true) { L.pending = null; persistDt(); }
        hist('błąd', `Zlecenie ${sig.sym} nie przeszło: ${e.message}${L && L.pending ? ' (wynik niepewny; Daytrading wstrzymany do uzgodnienia)' : ''}`); notify('Błąd zlecenia', `${sig.sym}: ${e.message}`); return { error: e.message };
      }
      if (L) {
        L.n++; L.per[sig.sym] = (L.per[sig.sym] || 0) + 1; L.pending.counted = true;
        if (pos.sl > 0 && pos.tp > 0) {
          initDtPosition(pos, sig, pos.openT || now());
          if (sig.exp) st.expiry[pos.id] = sig.exp;
          if (sig.nyCut) st.nyCut[pos.id] = true;
          L.pending = null; dtInitialized = true;
        }
        if (!persistDt()) hist('błąd', `${sig.sym}: otwarto pozycję, ale nie zapisano limitu Daytradingu; handel wyłączony.`);
      }
      if (s.exec !== 'auto' || manual) { st.counters.confirmed[a.id] = (st.counters.confirmed[a.id] || 0) + 1; }
      // kontrola SL/TP u brokera
      if (!pos.sl || !pos.tp) {
        const d = sig.side === 'BUY' ? 1 : -1, sl = +(pos.price - d * slDist).toFixed(broker.symbols[sig.sym].digits), tp = +(pos.price + d * tpDist).toFixed(broker.symbols[sig.sym].digits);
        try { await broker.amendSLTP(pos.id, sl, tp); pos.sl = sl; pos.tp = tp; hist('uwaga', `${sig.sym}: broker nie potwierdził SL/TP, dopisano je osobno.`); }
        catch (e) {
          let closed = false, closeError = '';
          try { await broker.closePosition(pos.id, pos.units); await broker.reconcile(); closed = !appPositions().some(p => p.id === pos.id); }
          catch (err) { closeError = ` (${err.message})`; }
          if (L && closed) { L.pending = null; persistDt(); }
          const outcome = closed ? 'pozycja zamknięta' : `zamknięcie niepotwierdzone${closeError}; sprawdź pozycję u brokera`;
          hist('błąd', `${sig.sym}: nie udało się ustawić SL/TP (${e.message}), ${outcome}.`);
          notify('Brak SL/TP', `${sig.sym}: ${outcome}.`);
          return { error: 'brak SL/TP' };
        }
      }
      if (L && !dtInitialized) {
        initDtPosition(pos, sig, pos.openT || now());
        if (sig.exp) st.expiry[pos.id] = sig.exp;
        if (sig.nyCut) st.nyCut[pos.id] = true;
        L.pending = null; dtInitialized = true; persistDt();
      }
      if (sig.exp) st.expiry[pos.id] = sig.exp;
      if (sig.nyCut) st.nyCut[pos.id] = true;
      if (sig.pa && Number.isFinite(sig.pa.tp1) && sig.pa.tp1 > 0 && pos.sl) { // Sygnały strategii bez TP1 używają zwykłego trailingu.
        st.trail[pos.id] = { sym: sig.sym, ...TRAIL.init({ side: sig.side, entry: pos.price, sl: pos.sl, atr: 0 }), sent: pos.sl, tp: pos.tp || null, pa: true };
        st.pa[pos.id] = { sym: sig.sym, side: sig.side, entry: pos.price, tp1: sig.pa.tp1, partial: sig.pa.partial || 0.5, done: false, openT: now(), units0: pos.units, name: sig.pa.name, grade: sig.pa.grade };
      } else if (sig.dt) {
        if (!dtInitialized) initDtPosition(pos, sig, now());
      } else if (sig.sx) st.sx[pos.id] = { sym: sig.sym, side: sig.side, entry: pos.price, openT: now(), bars: 0, stale: 0, best: null, half: false, lastT: null, units0: pos.units };
      else if (sig.atr > 0 && pos.sl) st.trail[pos.id] = { sym: sig.sym, ...TRAIL.init({ side: sig.side, entry: pos.price, sl: pos.sl, atr: sig.atr }), sent: pos.sl, tp: pos.tp || null };
      hist('zlecenie', `${sig.stratName ? sig.stratName + ': ' : ''}${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym} ${pos.units} jedn. @ ${pos.price} · SL ${pos.sl} · TP ${pos.tp}${sig.exp ? ' · wyjście najpóźniej ' + new Date(sig.exp).toTimeString().slice(0, 5) : ''} (${a.isLive ? 'LIVE' : 'demo'}, ${manual ? (sig.via === 'ticket' ? 'ręcznie z panelu Handel' : 'ręcznie z Kwotowań') : s.exec === 'auto' ? 'automat' : 'potwierdzone'})`, { sym: sig.sym });
      notify(`Zlecenie: ${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym}`, `${pos.units} jedn. @ ${pos.price} · SL ${pos.sl} · TP ${pos.tp}`);
      await broker.reconcile().catch(() => {});
      return { ok: true, pos, rotated: rot ? rot.pick.p.id : null };
    } finally { busy = false; changed(); }
  }

  // zlecenie ręczne przy wyłączonym handlu (LABEL_M): okienko potwierdzenia, ryzyko z ustawień, SL/TP u brokera, bez trailingu i zarządzania
  async function manualOff(sig) {
    const s = st.settings, a = acct(), skip = why => { hist('pominięto', `${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym} (ręcznie): ${why}`); return { skip: why }; };
    if (!sig.live) return skip('sygnał z symulacji');
    if (!broker.connected() || !a) return skip('brak połączenia z cTraderem');
    if (a.isLive && !gates().liveUnlocked) return skip('konto live jeszcze zablokowane');
    if (sig.closed || !MARKET.isOpen(sig.sym, now())) return skip('rynek zamknięty');
    if (!(sig.price > 0 && sig.sl > 0 && sig.tp > 0)) return skip('brak ceny, SL albo TP');
    if (checkDailyLoss()) return skip('dzienny limit straty — blokada do północy');
    if (asking || busy) return skip('trwa inne zlecenie');
    busy = true;
    try {
      await broker.reconcile().catch(() => {});
      const mine = manualPositions();
      if (mine.length >= s.maxOpen) return skip(`ręcznych pozycji ${mine.length}/${s.maxOpen} — zamknij którąś`);
      const drift = () => { const q = broker.quotes[sig.sym], S = broker.symbols[sig.sym]; if (!q || !S) return Infinity; return Math.abs((sig.side === 'BUY' ? q.ask : q.bid) - sig.price) / S.pip; };
      if (drift() > s.maxSlipPips) return skip(`cena uciekła o ${drift().toFixed(1)} pips`);
      const z = size(sig); if (z.error) return skip(z.error);
      const text = `${sig.side === 'BUY' ? 'Kupić' : 'Sprzedać'} ${sig.sym}: ${z.units.toLocaleString('pl-PL')} jedn. (ryzyko ok. ${z.riskAmt.toFixed(2)} ${broker.ccy}, dźwignia ${z.lev.toFixed(1)}:1)? Handel aplikacji jest wyłączony: pozycję chronią tylko SL i TP u brokera (bez trailingu), serwer jej nie rusza.`;
      if (!noAsk(a)) {
      asking = true; changed();
      let ok = false; try { ok = await confirm(sig, text, { ...s, isLive: a.isLive, units: z.units, ccy: broker.ccy, riskAmt: z.riskAmt }); } finally { asking = false; changed(); }
      if (!ok) return skip('nie potwierdzono');
      }
      if (drift() > s.maxSlipPips) return skip(`po potwierdzeniu cena uciekła o ${drift().toFixed(1)} pips`);
      const slDist = Math.abs(sig.price - sig.sl), tpDist = Math.abs(sig.tp - sig.price);
      let pos;
      try { pos = await broker.placeMarket({ sym: sig.sym, side: sig.side, units: z.units, slDist, tpDist, label: LABEL_M, comment: `SGFX M ${sig.id || now()}` }); }
      catch (e) { hist('błąd', `Zlecenie ręczne ${sig.sym} nie przeszło: ${e.message}`); notify('Błąd zlecenia', `${sig.sym}: ${e.message}`); return { error: e.message }; }
      if (!pos.sl || !pos.tp) {
        const d = sig.side === 'BUY' ? 1 : -1, dg = broker.symbols[sig.sym].digits, sl = +(pos.price - d * slDist).toFixed(dg), tp = +(pos.price + d * tpDist).toFixed(dg);
        try { await broker.amendSLTP(pos.id, sl, tp); pos.sl = sl; pos.tp = tp; hist('uwaga', `${sig.sym}: broker nie potwierdził SL/TP, dopisano je osobno.`); }
        catch (e) {
          let closed = false; try { await broker.closePosition(pos.id, pos.units); closed = true; } catch {}
          hist('błąd', `${sig.sym}: nie udało się ustawić SL/TP (${e.message}), ${closed ? 'pozycja zamknięta' : 'sprawdź pozycję u brokera'}.`); notify('Brak SL/TP', sig.sym); return { error: 'brak SL/TP' };
        }
      }
      hist('zlecenie', `${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym} ${pos.units} jedn. @ ${pos.price} · SL ${pos.sl} · TP ${pos.tp} (${a.isLive ? 'LIVE' : 'demo'}, ręcznie przy wyłączonym handlu aplikacji: tylko SL/TP u brokera)`, { sym: sig.sym });
      notify(`Zlecenie: ${sig.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sig.sym}`, `${pos.units} jedn. @ ${pos.price} · SL ${pos.sl} · TP ${pos.tp}`);
      await broker.reconcile().catch(() => {});
      return { ok: true, pos };
    } finally { busy = false; changed(); }
  }

  // zamknięcie pozycji (z dowolnego powodu) — zdarzenie wykonania z cTradera
  function onExecution(p) {
    const pos = p.position, deal = p.deal;
    const fresh = () => Promise.all([broker.reconcile(), broker.refreshTrader && broker.refreshTrader()]).then(changed).catch(() => {});
    if (!pos || !pos.tradeData || !(pos.tradeData.label === LABEL || (pos.tradeData.label === LABEL_M && !origin))) return void fresh(); // pozycja otwarta poza aplikacją: tylko odśwież portfel
    const cpd = deal && deal.closePositionDetail, hand = isManualPos(pos.tradeData.label, pos.tradeData.comment);
    if (cpd) {
      const md = Number(cpd.moneyDigits || broker.moneyDigits || 2), v = (Number(cpd.grossProfit || 0) + Number(cpd.swap || 0) + Number(cpd.commission || 0)) / 10 ** md;
      rollDay(); if (!hand) st.day.realized += v; // wynik pozycji ręcznej nie wchodzi do dziennego limitu straty automatu
      const a = acct(); if (!hand && a && !a.isLive && Number(pos.positionStatus) === 2) st.counters.demoClosed++;
      const sym = broker.bySymId[Number(pos.tradeData.symbolId)] || '?';
      // zapis zamkniętej transakcji aplikacji (taśma transakcji i wynik od początku w Portfelu), osobno dla każdego konta
      const S = broker.symbols && broker.symbols[sym], side = Number(pos.tradeData.tradeSide) === 2 ? 'SELL' : 'BUY', entry = Number(cpd.entryPrice || pos.price) || null, exit = Number(deal.executionPrice) || null;
      st.closed.unshift({ t: now(), acc: a ? a.id : null, live: !!(a && a.isLive), sym, side, units: Number(cpd.closedVolume || pos.tradeData.volume || 0) / 100 || null, entry, exit,
        pips: S && S.pip && entry && exit ? +((exit - entry) * (side === 'BUY' ? 1 : -1) / S.pip).toFixed(1) : null, pnl: +v.toFixed(2), openT: Number(pos.tradeData.openTimestamp) || null, strat: hand ? null : stratOf(pos.tradeData.comment) });
      if (st.closed.length > 500) st.closed.length = 500;
      hist('zamknięta', `${sym}: ${v >= 0 ? '+' : ''}${v.toFixed(2)} ${broker.ccy || ''} (z prowizją i swapem)`, { sym, pnl: v });
      if (!hand) checkDailyLoss();
    }
    fresh();
  }
  broker.on('execution', onExecution);

  // ===== trailing stop =====
  const trailCfg = () => TRAIL.cfg({ on: st.settings.trailOn, beR: st.settings.trailBeR, atrK: st.settings.trailAtr });
  const rt = new Map(); // stan w pamięci: trwające wysyłki i błędy (nie zapisywany)
  function trailTick({ sym, bid, ask }) {
    const c = trailCfg(); if (!c.on || !(bid > 0 && ask > 0) || !broker.connected()) return;
    for (const p of appPositions()) { if (p.sym !== sym) continue; const T = st.trail[p.id]; if (!T || T.manual || T.pa) continue;
      TRAIL.update(T, p.side === 'BUY' ? bid : ask, c); amendTrail(p, T, bid, ask).catch(() => {}); }
  }
  async function amendTrail(p, T, bid, ask) {
    const S = broker.symbols[p.sym]; if (!S || !T.be) return;
    const d = p.side === 'BUY' ? 1 : -1, cur = p.sl != null ? p.sl : T.sent, stop = +T.stop.toFixed(S.digits), tick = 10 ** -S.digits;
    if (cur != null && (stop - cur) * d < Math.max(0.5 * S.pip, tick) - 1e-12) return;  // brak istotnej poprawy (min. 0,5 pipsa)
    if (p.side === 'BUY' ? stop > bid - 0.2 * S.pip : stop < ask + 0.2 * S.pip) return; // stop musi być po właściwej stronie ceny
    const R = rt.get(p.id) || {}; rt.set(p.id, R);
    if (R.busy || now() - (R.last || 0) < (R.fail ? 30e3 : 5e3)) return;
    R.busy = true; R.last = now();
    const tp = p.tp || T.tp || undefined, wasBe = T.sent != null && (T.sent - T.entry) * d >= -1e-12;
    try {
      await broker.amendSLTP(p.id, stop, tp); p.sl = stop; T.sent = stop; R.fail = 0;
      if (T.pa) hist('trailing', T.why || `${p.sym}: stop przesunięty na ${stop}.`, { sym: p.sym });
      else if (!wasBe) hist('trailing', `${p.sym}: zysk doszedł do ${String(trailCfg().beR).replace('.', ',')} × SL, stop przesunięty na ${stop} (break-even). Dalej idzie ${String(trailCfg().atrK).replace('.', ',')} × ATR za ceną.`, { sym: p.sym });
      else changed();
    } catch (e) {
      R.fail = (R.fail || 0) + 1;
      if (R.fail === 1 || R.fail % 10 === 0) hist('błąd', `${p.sym}: nie udało się przesunąć stopu na ${stop} (${e.message}). SL u brokera bez zmian: ${cur}.`, { sym: p.sym });
    } finally { R.busy = false; }
  }
  broker.on('tick', trailTick);

  // ===== Price Action: zarządzanie wyjściem =====
  const paBusy = new Set();
  async function closePart(p, units, why) {
    if (paBusy.has(p.id)) return false; paBusy.add(p.id);
    try { await broker.closePosition(p.id, units); hist('wyjście', why, { sym: p.sym }); return true; }
    catch (e) { hist('błąd', `${p.sym}: nie udało się zamknąć (${e.message}).`, { sym: p.sym }); return false; }
    finally { paBusy.delete(p.id); }
  }
  function paTick({ sym, bid, ask }) {
    if (!(bid > 0 && ask > 0) || !broker.connected()) return;
    for (const p of appPositions()) {
      if (p.sym !== sym) continue; const R = st.pa[p.id], T = st.trail[p.id]; if (!R || !T || !T.pa) continue;
      const d = p.side === 'BUY' ? 1 : -1, px = d > 0 ? bid : ask;
      if (!T.manual && !T.be && TRAIL.update(T, px, { beR: trailCfg().beR, atrK: 0 })) T.why = `${p.sym}: Price Action — zysk ${String(trailCfg().beR).replace('.', ',')} × SL, stop na wejście (break-even).`;
      if (!T.manual && T.be) amendTrail(p, T, bid, ask).catch(() => {}); // wysyłka nowego stopu (BE, po TP1, po strukturze); bez zmian — nic nie robi
      if (!R.done && R.tp1 != null && d * (px - R.tp1) >= 0) {
        R.done = true; changed();
        const S = broker.symbols[p.sym] || {}, step = (S.stepVolume || S.minVolume || 100000) / 100, min = (S.minVolume || 100000) / 100;
        const part = Math.floor(p.units * R.partial / step + 1e-9) * step, rest = p.units - part;
        if (part >= min && rest >= min) closePart(p, part, `${p.sym}: Price Action — cena doszła do pierwszej strefy H4 (${R.tp1}), zamykam ${Math.round(R.partial * 100)}% (${part} jedn.); reszta z trailingiem po strukturze.`);
        else closePart(p, p.units, `${p.sym}: Price Action — cena doszła do pierwszej strefy H4 (${R.tp1}); pozycji nie da się podzielić (minimum brokera), zamykam całość.`);
        if (!T.manual && d * (T.stop - p.price) < 0) { T.stop = p.price; T.be = true; T.why = `${p.sym}: Price Action — po częściowym zamknięciu stop na wejście.`; }
      }
    }
  }
  broker.on('tick', paTick);
  // dane ze strony (sieć decyzyjna, ostatnia zamknięta świeca): struct = { low, high } ostatnich potwierdzonych dołka i szczytu H1 z buforem,
  // exitBuy / exitSell = nazwa silnej formacji przeciwnej na właśnie zamkniętej świecy H1 (oppT = czas jej otwarcia)
  function paManage(m) {
    if (!m || typeof m.sym !== 'string' || !broker.connected()) return;
    for (const p of appPositions()) {
      if (p.sym !== m.sym) continue; const R = st.pa[p.id], T = st.trail[p.id]; if (!R) continue;
      const d = p.side === 'BUY' ? 1 : -1, opp = d > 0 ? m.exitBuy : m.exitSell;
      if (opp && !R.done && m.oppT >= R.openT - 3600e3 && m.oppT + 3600e3 > R.openT) { // formacja z H1 zamkniętej po wejściu
        closePart(p, p.units, `${p.sym}: Price Action — ${opp} w przeciwną stronę na H1 przed pierwszym celem, zamykam całą pozycję.`); continue;
      }
      if (R.done && T && !T.manual && m.struct) {
        const lvl = d > 0 ? m.struct.low : m.struct.high;
        if (lvl > 0 && d * (lvl - T.stop) > 0) { T.stop = lvl; T.be = true; T.why = `${p.sym}: Price Action — stop ${d > 0 ? 'pod kolejny wyższy dołek' : 'nad kolejny niższy szczyt'} H1: ${+lvl.toFixed((broker.symbols[p.sym] || {}).digits || 5)}.`;
          const q = broker.quotes[p.sym]; if (q) amendTrail(p, T, q.bid, q.ask).catch(() => {}); }
      }
    }
  }

  // ===== Scalping M1: macierz wyjścia na zamkniętej świecy M1 =====
  // m = { sym, e } — e = STRAT.sxModel(...).exitBar(ostatnia zamknięta świeca)
  async function sxManage(m) {
    if (!m || typeof m.sym !== 'string' || !m.e || !broker.connected()) return;
    const e = m.e, dur = e.dur || 60e3;
    for (const p of appPositions()) {
      if (p.sym !== m.sym) continue; const R = st.sx[p.id]; if (!R) continue;
      if (!(e.t + dur > R.openT) || (R.lastT != null && e.t <= R.lastT)) continue; // tylko świece zamknięte po wejściu, każda raz
      R.lastT = e.t; if (R.best == null) R.best = R.entry; STRAT.sxTrack(R, p.side, e);
      const X = STRAT.sxExit(e, p.side, R); changed();
      if (X.act === 'close') { await closePart(p, p.units, `${p.sym}: scalping — presja wyjścia ${X.score}% (${X.why.join(', ')}), zamykam całą pozycję.`); continue; }
      if (X.act === 'half' && !R.half) {
        R.half = true; changed();
        const S = broker.symbols[p.sym] || {}, step = (S.stepVolume || S.minVolume || 100000) / 100, min = (S.minVolume || 100000) / 100;
        const part = Math.floor(p.units * 0.5 / step + 1e-9) * step, rest = p.units - part;
        if (part >= min && rest >= min) await closePart(p, part, `${p.sym}: scalping — presja wyjścia ${X.score}% (${X.why.join(', ')}), zamykam 50% (${part} jedn.) i stop na wejście.`);
        else hist('wyjście', `${p.sym}: scalping — presja wyjścia ${X.score}% (${X.why.join(', ')}); pozycji nie da się podzielić (minimum brokera), tylko stop na wejście.`, { sym: p.sym });
        const d = p.side === 'BUY' ? 1 : -1, be = +R.entry.toFixed((S.digits) || 5);
        if (!(p.sl != null && d * (p.sl - be) >= 0)) { try { await broker.amendSLTP(p.id, be, p.tp == null ? undefined : p.tp); p.sl = be; } catch (err) { hist('błąd', `${p.sym}: nie udało się przesunąć stopu na wejście (${err.message}).`, { sym: p.sym }); } }
      }
    }
  }

  // ===== Daytrading: TP1 na tickach, macierz wyjścia na zamkniętej świecy M15 =====
  const dtBusy = new Set();
  async function halfAndBe(p, R, why) {
    if (dtBusy.has(p.id) || dtStorageFault) return;
    const id = p.id; dtBusy.add(id);
    try {
      const S = broker.symbols[p.sym] || {}, step = (S.stepVolume || S.minVolume || 100000) / 100, min = (S.minVolume || 100000) / 100;
      if (R.halfPending) {
        try { await broker.reconcile(); } catch (err) { hist('błąd', `${p.sym}: nie udało się uzgodnić częściowego zamknięcia (${err.message}).`, { sym: p.sym }); return; }
        p = appPositions().find(x => x.id === p.id);
        if (!p) return;
        if (p.units > R.halfPending.remaining + 1e-9) return;
        R.halfPending = null; R.half = true; R.bePending = true;
        if (!persistDt()) return;
      }
      if (!R.half) {
        const part = Math.floor(p.units * 0.5 / step + 1e-9) * step, rest = p.units - part;
        if (part >= min && rest >= min) {
          R.halfPending = { remaining: rest };
          if (!persistDt()) return;
          try { await broker.closePosition(p.id, part); }
          catch (err) {
            if (err.definitive === true) { R.halfPending = null; persistDt(); }
            hist('błąd', `${p.sym}: częściowe zamknięcie niepotwierdzone (${err.message}); ${R.halfPending ? 'oczekuję uzgodnienia z brokerem' : 'możliwa ponowna próba'}.`, { sym: p.sym });
            notify('Daytrading: błąd zamknięcia', `${p.sym}: ${err.message}`);
            return;
          }
          try { await broker.reconcile(); } catch (err) { hist('błąd', `${p.sym}: nie udało się potwierdzić częściowego zamknięcia (${err.message}).`, { sym: p.sym }); return; }
          p = appPositions().find(x => x.id === id);
          if (!p || p.units > rest + 1e-9) return;
          R.halfPending = null; R.half = true; R.bePending = true;
          if (!persistDt()) return;
          hist('wyjście', `${p.sym}: daytrading — ${why}, zamknięto 50% (${part} jedn.).`, { sym: p.sym });
        } else {
          R.half = true; R.bePending = true;
          if (!persistDt()) return;
          hist('wyjście', `${p.sym}: daytrading — ${why}; pozycji nie da się podzielić, tylko stop na wejście.`, { sym: p.sym });
        }
      }
      if (!R.bePending) return;
      try { await broker.reconcile(); } catch (err) { hist('błąd', `${p.sym}: nie udało się uzgodnić stopu (${err.message}).`, { sym: p.sym }); return; }
      p = appPositions().find(x => x.id === p.id); if (!p) return;
      const d = p.side === 'BUY' ? 1 : -1, be = +R.entry.toFixed(S.digits || 5);
      if (!(p.sl != null && d * (p.sl - be) >= 0)) {
        try { await broker.amendSLTP(p.id, be, p.tp == null ? undefined : p.tp); p.sl = be; }
        catch (err) { hist('błąd', `${p.sym}: nie udało się przesunąć stopu na wejście (${err.message}); ponowię po uzgodnieniu.`, { sym: p.sym }); notify('Daytrading: błąd stopu', `${p.sym}: ${err.message}`); return; }
      }
      R.bePending = false; persistDt();
    } finally { dtBusy.delete(id); }
  }
  function dtTick({ sym, bid, ask }) {
    if (!(bid > 0 && ask > 0) || !broker.connected()) return;
    for (const p of appPositions()) {
      if (p.sym !== sym) continue; const R = st.dt[p.id]; if (!R) continue;
      const d = p.side === 'BUY' ? 1 : -1, px = d > 0 ? bid : ask;
      if (!R.halfPending && !R.bePending && (R.half || R.tp1 == null || d * (px - R.tp1) < 0)) continue;
      halfAndBe(p, R, `cena doszła do TP1 (${R.tp1}, 1,5R)`).catch(err => hist('błąd', `${sym}: błąd zarządzania Daytradingiem (${err.message}).`, { sym }));
    }
  }
  broker.on('tick', dtTick);
  // m = { sym, e } — e = STRAT.dtModel(...).exitBar(ostatnia zamknięta świeca M15)
  async function dtManage(m) {
    if (!m || typeof m.sym !== 'string' || !m.e || !broker.connected()) return;
    const e = m.e, dur = e.dur || 15 * 60e3;
    for (const p of appPositions()) {
      if (p.sym !== m.sym) continue; const R = st.dt[p.id]; if (!R || dtBusy.has(p.id)) continue;
      if (R.halfPending || R.bePending) { await halfAndBe(p, R, 'ponowienie zarządzania pozycją'); continue; }
      if (!(e.t + dur > R.openT) || (R.lastT != null && e.t <= R.lastT)) continue; // tylko świece zamknięte po wejściu, każda raz
      R.lastT = e.t; if (R.best == null) R.best = R.entry; STRAT.sxTrack(R, p.side, e);
      const X = STRAT.dtExit(e, p.side, R); changed();
      if (X.act === 'close') { await closePart(p, p.units, `${p.sym}: daytrading — presja wyjścia ${X.score}% (${X.why.join(', ')}), zamykam całą pozycję.`); continue; }
      if (X.act === 'half' && !R.half) await halfAndBe(p, R, `presja wyjścia ${X.score}% (${X.why.join(', ')})`);
    }
  }

  // ręczna zmiana SL/TP z wykresu (dowolna pozycja na koncie, także otwarta ręcznie). Przesunięcie SL pozycji aplikacji
  // wyłącza dla niej trailing stop (T.manual), żeby nie cofnął ustawienia użytkownika przy następnym ticku. TP nie rusza trailingu.
  async function amendManual(id, sl, tp) {
    const p = (broker.positions || []).find(x => x.id === Number(id)); if (!p) throw new Error('Tej pozycji już nie ma');
    await broker.amendSLTP(p.id, sl == null ? undefined : sl, tp == null ? undefined : tp);
    const T = st.trail[p.id], slMoved = sl !== p.sl, paused = !!(T && slMoved && !T.manual && trailCfg().on);
    if (T && slMoved) { T.manual = true; T.sent = sl; }
    const what = [slMoved ? `SL ${p.sl == null ? 'brak' : p.sl} → ${sl}` : '', tp !== p.tp ? `TP ${p.tp == null ? 'brak' : p.tp} → ${tp}` : ''].filter(Boolean).join(', ');
    p.sl = sl; p.tp = tp;
    hist('ręcznie', `${p.sym}: ${what || 'bez zmian'} (z wykresu)${paused ? '. Trailing stop tej pozycji wyłączony.' : ''}`, { sym: p.sym });
    changed(); return { ok: true, paused };
  }
  // czy trailing stop prowadzi tę pozycję (do opisu w okienku potwierdzenia)
  const trailActive = id => { const T = st.trail[Number(id)]; return !!(T && !T.manual && trailCfg().on); };

  function setSettings(patch = {}) {
    const s = st.settings, a = acct();
    for (const k of Object.keys(CAP)) if (patch[k] != null) { const v = Number(patch[k]); if (isFinite(v)) s[k] = Math.min(CAP[k][1], Math.max(CAP[k][0], v)); }
    if (patch.maxOpen != null) s.maxOpen = Math.round(s.maxOpen);
    if (patch.useH4 != null) s.useH4 = !!patch.useH4;
    if (patch.manualNoConfirm != null && !!patch.manualNoConfirm !== !!s.manualNoConfirm) { s.manualNoConfirm = !!patch.manualNoConfirm; hist('ustawienia', s.manualNoConfirm ? 'Zlecenia ręczne bez potwierdzenia (tylko konto demo).' : 'Zlecenia ręczne z potwierdzeniem.'); }
    if (patch.source != null && SOURCES[patch.source] && patch.source !== s.source) { s.source = patch.source; hist('ustawienia', `Źródło wejść: ${SOURCES[s.source]}.`); }
    if (patch.trailOn != null && !!patch.trailOn !== s.trailOn) { s.trailOn = !!patch.trailOn; hist('ustawienia', s.trailOn ? 'Trailing stop włączony.' : 'Trailing stop wyłączony (SL otwartych pozycji zostaje tam, gdzie jest).'); }
    if (patch.enabled === true && !s.enabled) {
      if (!a || !broker.connected()) return { error: 'Najpierw połącz się z kontem cTrader.' };
      if (a.isLive && !gates().liveUnlocked) return { error: `Konto live odblokuje się po ${GATE.demoClosed} zamkniętych transakcjach na koncie demo (teraz ${st.counters.demoClosed}).` };
      s.enabled = true; s.accountId = a.id; s.exec = 'confirm';
      hist('ustawienia', `Handel włączony na koncie ${a.isLive ? 'LIVE' : 'demo'} ${a.login}${patch.exec === 'auto' ? '' : ' · tryb z potwierdzeniem'}`);
    } else if (patch.enabled === false && s.enabled) { s.enabled = false; hist('ustawienia', 'Handel wyłączony.'); }
    if (patch.exec === 'auto' && s.exec !== 'auto') {
      if (!s.enabled) return { error: 'Najpierw włącz handel (tryb z potwierdzeniem).' };
      if (!gates().autoUnlocked) return { error: `Automat odblokuje się po ${GATE.confirmed} potwierdzonych zleceniach na tym koncie (teraz ${gates().confirmedHere}).` };
      s.exec = 'auto'; hist('ustawienia', a && !a.isLive ? 'Automat włączony (konto demo: bez wymogu 5 potwierdzeń).' : 'Automat włączony.');
    } else if (patch.exec === 'confirm' && s.exec !== 'confirm') { s.exec = 'confirm'; hist('ustawienia', 'Tryb z potwierdzeniem.'); }
    changed(); return { ok: true, settings: { ...s } };
  }
  // wyłącznik awaryjny: najpierw wyłącza handel, opcjonalnie zamyka pozycje aplikacji
  async function kill({ close = false } = {}) {
    st.settings.enabled = false; st.settings.exec = 'confirm'; hist('STOP', 'Wyłącznik awaryjny: handel wyłączony.');
    if (close && broker.connected()) { await broker.reconcile().catch(() => {});
      for (const p of appPositions()) { try { await broker.closePosition(p.id, p.units); hist('STOP', `Zamykam ${p.sym} (${p.units} jedn.)`); } catch (e) { hist('błąd', `Nie udało się zamknąć ${p.sym}: ${e.message}`); } } }
    changed();
  }
  // wyjście po czasie: zamknięcie pozycji, której minął limit strategii
  async function expire() {
    const open = appPositions(), ids = new Set(open.map(p => String(p.id)));
    for (const id of Object.keys(st.expiry)) if (!ids.has(String(id))) delete st.expiry[id];
    for (const id of Object.keys(st.nyCut)) if (!ids.has(String(id))) delete st.nyCut[id];
    if (broker.connected()) for (const id of Object.keys(st.pa)) if (!ids.has(String(id))) delete st.pa[id];
    if (broker.connected()) for (const id of Object.keys(st.sx)) if (!ids.has(String(id))) delete st.sx[id];
    if (broker.connected()) for (const id of Object.keys(st.dt)) if (!ids.has(String(id))) delete st.dt[id];
    if (broker.connected()) for (const id of Object.keys(st.trail)) if (!ids.has(String(id))) { delete st.trail[id]; rt.delete(Number(id)); }
    for (const p of open) { const exp = st.expiry[p.id]; if (!exp || exp > now()) continue;
      try { await broker.closePosition(p.id, p.units); delete st.expiry[p.id];
        if (st.nyCut[p.id]) { delete st.nyCut[p.id]; hist('czas', `${p.sym}: ${st.dt[p.id] ? 'daytrading (bez pozycji na noc)' : 'scalping'} — 5 min przed zamknięciem sesji NY, pozycja zamknięta po cenie rynkowej.`, { sym: p.sym }); }
        else hist('czas', `${p.sym}: minął limit czasu strategii, pozycja zamknięta po cenie rynkowej.`, { sym: p.sym }); }
      catch (e) { hist('błąd', `${p.sym}: nie udało się zamknąć po czasie: ${e.message}`); } }
  }
  async function poll() { if (!broker.connected()) return; rollDay();
    try { await broker.reconcile(); } catch (e) { hist('błąd', `Nie udało się uzgodnić pozycji: ${e.message}`); return; }
    if (!busy) recoverDtPending();
    if (broker.refreshTrader) await broker.refreshTrader().catch(() => {}); await expire();
    for (const p of appPositions()) { const R = st.dt[p.id]; if (R && (R.halfPending || R.bePending)) await halfAndBe(p, R, 'ponowienie zarządzania pozycją'); }
    checkDailyLoss(); changed(); }
  function status() {
    rollDay(); const d = dayPnl(), a = acct();
    return { settings: { ...st.settings }, gates: gates(), asking, account: a ? { id: a.id, login: a.login, isLive: a.isLive, ccy: broker.ccy, balance: broker.balance } : null,
      positions: appPositions().map(p => { const T = st.trail[p.id]; return { ...p, upnl: upnl(p), trail: T ? { be: T.be, stop: T.stop, manual: !!T.manual } : null }; }), trail: trailCfg(), others: (broker.positions || []).filter(p => p.label !== LABEL).length,
      day: { ...d, limit: (st.day.startBalance || broker.balance || 0) * st.settings.dailyLossPct / 100, halted: st.day.halted }, history: st.history.slice(0, 120), connected: broker.connected() };
  }
  // kolumna „kto”: kto otworzył pozycję (etykieta i komentarz zlecenia)
  const byOf = (label, comment) => isManualPos(label, comment) ? 'aplikacja (ręcznie)' : label !== LABEL ? 'ręcznie' : / VPS( |$)/.test(comment || '') ? 'serwer' : 'aplikacja';
  // Portfel: stan całego konta (także pozycje otwarte ręcznie). Kapitał = saldo + wynik otwartych pozycji (z prowizją i swapem).
  function wallet() {
    const a = acct(), ccy = broker.ccy || '';
    if (!a || !broker.connected()) return { connected: false };
    let missing = 0;
    const positions = (broker.positions || []).map(p => {
      const gross = p.sym && broker.quotes[p.sym] && broker.quotes[p.sym].bid > 0 ? upnl(p) : null; if (gross == null) missing++;
      const q = p.sym && broker.quotes[p.sym], nowPx = q ? (p.side === 'BUY' ? q.bid : q.ask) : null;
      return { id: p.id, sym: p.sym || null, symbolId: p.symbolId, side: p.side, units: p.units, price: p.price, now: nowPx, sl: p.sl, tp: p.tp, openT: p.openT,
        app: p.label === LABEL || p.label === LABEL_M, by: byOf(p.label, p.comment), swap: p.swap || 0, commission: p.commission || 0, usedMargin: p.usedMargin || 0, pnl: gross == null ? null : gross + (p.swap || 0) + (p.commission || 0) };
    });
    const open = positions.reduce((s, p) => s + (p.pnl || 0), 0), margin = positions.reduce((s, p) => s + p.usedMargin, 0);
    const balance = broker.balance != null ? broker.balance : null, equity = balance == null ? null : balance + open;
    rollDay(); const d = dayPnl();
    // wynik na tym koncie: dziś (zamknięte transakcje aplikacji + wszystkie otwarte pozycje) i od początku zapisu (tylko zamknięte)
    // zamknięte: historia transakcji konta z cTradera (broker.refreshClosed — także pozycje serwera VPS i zamknięte, gdy aplikacja nie działała),
    // a gdy jej jeszcze nie ma — zapis z tej aplikacji (st.closed). Wynik „aplikacji” = pozycje z etykietą SGFX (aplikacja i serwer) i SGFX-M (ręczne z aplikacji).
    const H = Array.isArray(broker.closedHist) ? broker.closedHist.filter(c => c.acc === a.id).map(c => ({ ...c, by: byOf(c.label, c.comment), strat: isManualPos(c.label, c.comment) || c.label !== LABEL ? null : stratOf(c.comment), app: c.label === LABEL || c.label === LABEL_M })) : null;
    const mine = H ? H.filter(c => c.app) : st.closed.filter(c => c.acc === a.id), today = localDate(now()), T = mine.filter(c => localDate(c.t) === today);
    const sum = L => ({ n: L.length, wins: L.filter(c => c.pnl > 0).length, pnl: +L.reduce((x, c) => x + (c.pnl || 0), 0).toFixed(2) });
    // otwarte: wszystkie pozycje konta, także ręczne (prośba użytkownika 18.12.2026), z prowizją i swapem — tak samo jak „Wynik otwartych” i Taśma
    const closedToday = sum(T).pnl;
    const stats = { today: { ...sum(T), open: positions.length, upnl: +open.toFixed(2), pnl: +(closedToday + open).toFixed(2) }, all: { ...sum(mine), since: mine.length ? mine[mine.length - 1].t : null } };
    return { connected: true, stats, closed: (H || mine).slice(0, 60), account: { id: a.id, login: a.login, isLive: !!a.isLive, broker: a.broker || '' }, ccy, balance, equity, open, margin,
      free: equity == null ? null : equity - margin, level: margin > 0 && equity != null ? equity / margin * 100 : null, leverage: broker.leverage || null,
      positions, missing, day: { pnl: d.pnl, limit: (st.day.startBalance || balance || 0) * st.settings.dailyLossPct / 100, halted: st.day.halted }, t: now() };
  }
  return { onSignal, noAsk: () => noAsk(acct()), setSettings, kill, poll, expire, status, wallet, size, trailCfg, trailTick, paTick, paManage, sxManage, dtManage, dtTick, amendManual, trailActive, _st: () => st, LABEL, GATE };
}

module.exports = { createTrader, DEF, CAP, GATE, LABEL, LABEL_M, isManualPos, stratOf, ROT, SOURCES, LIVE_LEV };
