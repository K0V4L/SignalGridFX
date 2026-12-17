// Połączenie z IC Markets przez cTrader Open API: logowanie (tokeny w safeStorage), wybór konta demo/live,
// kwotowania na żywo, świece (historia i odświeżanie po zamknięciu świecy), dane kosztów symboli, zlecenia.
// Wszystko w procesie głównym; strona z dashboardem dostaje tylko ceny i świece.
'use strict';
const fs = require('fs'), path = require('path');
const { createClient, decodeBars, PT, PERIOD, SIDE, HOSTS } = require('./ctrader');
const oauth = require('./oauth');
const FX = require('./shared/fx.js');
const CHART_TF = require('./shared/charttf.js');

const TF_MS = { M1: 60e3, M5: 5 * 60e3, M15: 15 * 60e3, M30: 30 * 60e3, H1: 3600e3, H4: 4 * 3600e3, H12: 12 * 3600e3, D1: 86400e3, W1: 7 * 86400e3, MN1: 30 * 86400e3 };
// bezpieczne okna jednego zapytania o świece (cTrader ogranicza zakres czasu zależnie od interwału)
// M5: ~2,4 dnia świec, żeby scalping miał VWAP od początku dnia handlowego, a sieć CPR z pełnego poprzedniego dnia
const M5_KEEP = 700;
// M1 (Scalping M1): 1500 świec = 25 h, żeby VWAP liczył się od początku dnia handlowego (17:00 NY)
const M1_KEEP = 1500;
const KEEP = k => k === 'D1' ? 3 : k === 'M5' ? M5_KEEP : k === 'M1' ? M1_KEEP : 400;
const CHUNK = { M1: 3 * 86400e3, M5: 10 * 86400e3, M15: 28 * 86400e3, M30: 56 * 86400e3, H1: 100 * 86400e3, H4: 300 * 86400e3, H12: 900 * 86400e3, D1: 1000 * 86400e3, W1: 5000 * 86400e3, MN1: 10000 * 86400e3 };
const COMMISSION_TYPE = { USD_PER_MILLION_USD: 1, USD_PER_LOT: 2, PERCENTAGE_OF_VALUE: 3, QUOTE_CCY_PER_LOT: 4 };
const ORDER_TYPE = { MARKET: 1, LIMIT: 2, STOP: 3, STOP_LOSS_TAKE_PROFIT: 4, MARKET_RANGE: 5, STOP_LIMIT: 6 };
const ORDER_STATUS = { ACCEPTED: 1, FILLED: 2, REJECTED: 3, EXPIRED: 4, CANCELLED: 5 };
const EXEC = { ACCEPTED: 2, FILLED: 3, REPLACED: 4, CANCELLED: 5, EXPIRED: 6, REJECTED: 7, PARTIAL: 11 };
const num = x => x == null ? x : Number(x);

// Koszt prowizji z danych symbolu cTradera. Zwraca {rate} (ułamek wartości za stronę) albo {commissionPipsRT} albo null.
function costFromSymbol(s, pip, price) {
  const precise = num(s.preciseTradingCommissionRate), base = precise != null ? precise / 1e8 : num(s.commission) != null ? num(s.commission) / 100 : null;
  const type = num(s.commissionType); if (base == null || !type) return null;
  if (type === COMMISSION_TYPE.USD_PER_MILLION_USD) return { rate: base / 1e6 };
  if (type === COMMISSION_TYPE.PERCENTAGE_OF_VALUE) return { rate: base / 100 };
  const lotUnits = num(s.lotSize) / 100; if (!(lotUnits > 0) || !(pip > 0)) return null;
  if (type === COMMISSION_TYPE.QUOTE_CCY_PER_LOT) return { commissionPipsRT: 2 * base / lotUnits / pip };
  if (type === COMMISSION_TYPE.USD_PER_LOT && /USD$/.test(s._name || '')) return { commissionPipsRT: 2 * base / lotUnits / pip };
  return null; // inne przypadki: domyślna stawka IC Markets Raw
}

function createBroker({ dir, crypt, openExternal = () => {}, WebSocketImpl, fetchImpl = (...a) => fetch(...a), log = () => {}, now = () => Date.now(), tf = 'M15', extras = () => [] }) {
  const cfgFile = path.join(dir, 'ctrader.json'), appFile = path.join(dir, 'ctrader-app.bin'), tokFile = path.join(dir, 'ctrader-token.bin');
  let cfg = { accountId: null, clientId: '' }; try { Object.assign(cfg, JSON.parse(fs.readFileSync(cfgFile, 'utf8'))); } catch {}
  const saveCfg = () => { try { fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2)); } catch {} };
  const readEnc = f => { try { if (!crypt.available()) return null; return JSON.parse(crypt.decrypt(fs.readFileSync(f))); } catch { return null; } };
  const writeEnc = (f, o) => { if (!o) { try { fs.rmSync(f, { force: true }); } catch {} return true; } if (!crypt.available()) return false; fs.writeFileSync(f, crypt.encrypt(JSON.stringify(o))); return true; };

  const listeners = {};
  const B = {
    state: 'off', text: '', missing: null, accounts: [], account: null, symbols: {}, bySymId: {}, quotes: {}, bars: {}, positions: [], orders: [], ccy: null, moneyDigits: 2,
    on(e, f) { (listeners[e] = listeners[e] || []).push(f); },
    emit(e, d) { for (const f of listeners[e] || []) { try { f(d); } catch (err) { log('emit', e, err); } } }
  };
  let client = null, retry = 0, retryT = null, barT = null, closedT = null, closedI = null, stopped = false, lastBarFetch = {};
  const setState = (state, text = '') => { B.state = state; B.text = text; B.emit('status', B.status()); };
  B.status = () => ({ state: B.state, text: B.text, account: B.account ? { id: B.account.id, login: B.account.login, isLive: B.account.isLive, broker: B.account.broker, ccy: B.ccy, balance: B.balance } : null,
    accounts: B.accounts.map(a => ({ id: a.id, login: a.login, isLive: a.isLive, broker: a.broker })), extras: FX.extrasFrom(extras()), missing: B.missing ? B.missing.slice() : null, /* null = jeszcze nie sprawdzone w tej sesji */ hasApp: !!B.app(), hasToken: !!readEnc(tokFile), clientId: cfg.clientId || '', redirect: oauth.REDIRECT });
  B.app = () => readEnc(appFile);
  B.setApp = (clientId, clientSecret) => { clientId = String(clientId || '').trim(); clientSecret = String(clientSecret || '').trim();
    if (!clientId || !clientSecret) return { error: 'Podaj Client ID i Client Secret.' };
    if (!writeEnc(appFile, { clientId, clientSecret })) return { error: 'Szyfrowanie w pęku kluczy jest niedostępne.' };
    cfg.clientId = clientId; saveCfg(); B.emit('status', B.status()); return { ok: true }; };

  async function tokens() {
    let t = readEnc(tokFile); const app = B.app(); if (!t || !app) return null;
    if (t.expiresAt - now() < 7 * 86400e3 && t.refreshToken) { // odświeżenie z wyprzedzeniem (token ważny ~30 dni)
      try { t = await oauth.refresh({ refreshToken: t.refreshToken, clientId: app.clientId, clientSecret: app.clientSecret, fetchImpl }); writeEnc(tokFile, t); }
      catch (e) { log('refresh', e.message); if (t.expiresAt < now()) return null; }
    }
    return t;
  }
  B.login = async () => {
    const app = B.app(); if (!app) return { error: 'Najpierw zapisz Client ID i Client Secret.' };
    setState('login', 'Czekam na zgodę w przeglądarce…');
    try { const t = await oauth.login({ clientId: app.clientId, clientSecret: app.clientSecret, openExternal, fetchImpl }); writeEnc(tokFile, t); }
    catch (e) { setState('need-login', e.message); return { error: e.message }; }
    B.start(); return { ok: true };
  };
  B.logout = () => { writeEnc(tokFile, null); cfg.accountId = null; saveCfg(); B.stop(); B.accounts = []; B.account = null; setState('need-login', 'Wylogowano.'); };
  B.setAccount = id => { cfg.accountId = Number(id); saveCfg(); B.start(); };

  B.stop = () => { stopped = true; clearTimeout(retryT); clearInterval(barT); clearInterval(closedI); clearTimeout(closedT); if (client) { try { client.close(); } catch {} } client = null; };
  B.start = async () => {
    B.stop(); stopped = false; B.missing = null; if (B.orders.length) setOrders([]);
    if (!B.app()) return setState('need-app', 'Podaj Client ID i Client Secret aplikacji z openapi.ctrader.com.');
    const t = await tokens(); if (!t) return setState('need-login', 'Zaloguj się do cTradera.');
    setState('connecting', 'Łączenie z cTraderem…');
    try { await session(t); retry = 0; }
    catch (e) {
      log('session', e.message);
      if (/ACCESS_TOKEN|token/i.test(String(e.code || e.message))) { writeEnc(tokFile, null); return setState('need-login', 'Logowanie wygasło. Zaloguj się ponownie.'); }
      setState('error', e.message); schedule();
    }
  };
  function schedule() { if (stopped) return; clearTimeout(retryT); const d = Math.min(60e3, 2000 * 2 ** retry++); retryT = setTimeout(() => B.start(), d); }

  async function open(host) {
    const c = createClient({ host, WebSocketImpl, log });
    await c.connect();
    c.onClose(() => { if (client === c && !stopped) { setState('error', 'Połączenie przerwane. Ponawiam…'); schedule(); } });
    const app = B.app();
    await c.send(PT.APP_AUTH_REQ, { clientId: app.clientId, clientSecret: app.clientSecret });
    return c;
  }
  async function session(t) {
    // 1) lista kont (ten sam token działa na serwerze demo i live)
    let c = await open(HOSTS.demo);
    const acc = (await c.send(PT.GET_ACCOUNTS_BY_TOKEN_REQ, { accessToken: t.accessToken })).payload;
    B.accounts = (acc.ctidTraderAccount || []).map(a => ({ id: num(a.ctidTraderAccountId), login: num(a.traderLogin), isLive: !!a.isLive, broker: a.brokerTitleShort || '' }));
    if (!B.accounts.length) { c.close(); throw new Error('Token nie ma dostępu do żadnego konta cTrader.'); }
    // domyślnie pierwsze konto demo (bezpieczniej)
    const pick = B.accounts.find(a => a.id === cfg.accountId) || B.accounts.find(a => !a.isLive) || B.accounts[0];
    cfg.accountId = pick.id; saveCfg(); B.account = pick;
    if (pick.isLive) { c.close(); c = await open(HOSTS.live); }
    client = c;
    await c.send(PT.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: pick.id, accessToken: t.accessToken });
    c.on(PT.ACCOUNTS_TOKEN_INVALIDATED_EVENT, () => { if (client === c) B.start(); });
    c.on(PT.ACCOUNT_DISCONNECT_EVENT, () => { if (client === c) { setState('error', 'Konto rozłączone przez serwer.'); schedule(); } });
    c.on(PT.CLIENT_DISCONNECT_EVENT, p => { if (client === c) { setState('error', 'Serwer rozłączył aplikację: ' + (p.reason || '')); } });
    c.on(PT.SPOT_EVENT, onSpot);
    c.on(PT.EXECUTION_EVENT, p => { onOrderEvent(p); B.emit('execution', p); if (p.deal && p.deal.closePositionDetail) { clearTimeout(closedT); closedT = setTimeout(() => B.refreshClosed().catch(e => log('deals', e.message)), 1500); } });
    c.on(PT.TRADER_UPDATE_EVENT, p => { if (p.trader) setTrader(p.trader); });
    // 2) konto: saldo i waluta
    const tr = (await c.send(PT.TRADER_REQ, { ctidTraderAccountId: pick.id })).payload.trader || {};
    const assets = (await c.send(PT.ASSET_LIST_REQ, { ctidTraderAccountId: pick.id })).payload.asset || [];
    const dep = assets.find(a => num(a.assetId) === num(tr.depositAssetId)); B.ccy = dep ? (dep.displayName || dep.name) : null; setTrader(tr);
    // 3) symbole: nasze 8 par po nazwie + instrumenty dodatkowe wybrane przez użytkownika (inne pary, surowce, indeksy — tylko Swing H4, Scalping M1, PA i Daytrading)
    const list = (await c.send(PT.SYMBOLS_LIST_REQ, { ctidTraderAccountId: pick.id })).payload.symbol || [];
    const ids = []; B.symbols = {}; B.bySymId = {}; B.missing = [];
    const keyOf = x => FX.symKey(x.symbolName);
    for (const p of FX.PAIRS.concat(FX.extrasFrom(extras()).map(FX.pair))) {
      const names = FX.brokerNames(p);
      // instrumenty dodatkowe: tylko dokładna nazwa (albo alternatywna z katalogu), żeby np. US30 nie trafił na inny symbol
      const s = names.map(n => list.find(x => keyOf(x) === n)).find(Boolean) || (p.extra ? null : list.find(x => String(x.symbolName || '').toUpperCase().startsWith(p.name)));
      if (s) { B.symbols[p.sym] = { id: num(s.symbolId), name: s.symbolName, sym: p.sym, extra: !!p.extra }; B.bySymId[num(s.symbolId)] = p.sym; ids.push(num(s.symbolId)); }
      else if (p.extra) B.missing.push(p.sym);
    }
    if (B.missing.length) log('brak symboli u brokera', B.missing.join(', '));
    if (!ids.length) throw new Error('Na koncie nie znaleziono par EURUSD, GBPUSD itd.');
    const det = (await c.send(PT.SYMBOL_BY_ID_REQ, { ctidTraderAccountId: pick.id, symbolId: ids })).payload.symbol || [];
    for (const d of det) { const sym = B.bySymId[num(d.symbolId)]; if (!sym) continue; const S = B.symbols[sym];
      S.digits = num(d.digits); S.pip = 10 ** -num(d.pipPosition); S.lotSize = num(d.lotSize); S.minVolume = num(d.minVolume); S.maxVolume = num(d.maxVolume); S.stepVolume = num(d.stepVolume) || num(d.minVolume);
      d._name = S.name; S.cost = costFromSymbol(d, S.pip, FX.pair(sym).seed);
      if (S.extra) { const P = FX.pair(sym); if (S.pip > 0) P.pip = S.pip; if (S.digits >= 0) P.digits = S.digits; } } // instrumenty dodatkowe: pip i cyfry z cTradera
    B.emit('symbols', Object.values(B.symbols).map(S => ({ sym: S.sym, pip: S.pip, digits: S.digits, rate: S.cost && S.cost.rate != null ? S.cost.rate : undefined, commissionPipsRT: S.cost && S.cost.commissionPipsRT != null ? S.cost.commissionPipsRT : undefined, src: S.cost ? 'ctrader' : undefined })));
    // 4) kwotowania na żywo
    await c.send(PT.SUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: pick.id, symbolId: ids });
    // 5) historia świec: interwał sygnałów, M1 (scalping), M5 (CPR w sieci), H4 (filtr) i D1 (otwarcie dnia)
    // instrumenty dodatkowe: z M1 (Scalping M1, od 17.12.2026), bez M5 (używa go tylko CPR; mniej zapytań do cTradera)
    for (const sym of Object.keys(B.symbols)) for (const [k, cnt] of [...new Set([tf, 'M1', ...(B.symbols[sym].extra ? [] : ['M5'])])].map(k => [k, KEEP(k)]).concat([['H4', 300], ['D1', 3]])) {
      const bars = await B.history(sym, k, now() - TF_MS[k] * (k === 'D1' ? 5 : cnt * 1.6), now()); B.bars[sym + k] = closedOnly(bars, k).slice(-cnt); B.emit('bars', { sym, tf: k, bars: B.bars[sym + k] });
    }
    await B.reconcile().catch(() => {});
    setState('live', `Połączono: ${pick.isLive ? 'konto LIVE' : 'konto demo'} ${pick.login}`);
    B.closedHist = null; setTimeout(() => B.refreshClosed().catch(e => log('deals', e.message)), 2000);
    clearInterval(closedI); closedI = setInterval(() => B.refreshClosed().catch(e => log('deals', e.message)), 10 * 60e3);
    clearInterval(barT); barT = setInterval(() => refreshBars().catch(e => log('bars', e.message)), 3e3); // co 3 s: świeca M1 dociera najwyżej ~5 s po zamknięciu
  }
  function setTrader(tr) { B.moneyDigits = num(tr.moneyDigits) || 2; if (tr.balance != null) B.balance = num(tr.balance) / 10 ** B.moneyDigits; if (tr.leverageInCents) B.leverage = num(tr.leverageInCents) / 100; B.emit('account', B.status().account); }
  const closedOnly = (bars, k) => bars.filter(b => b.t + TF_MS[k] <= now());
  function onSpot(p) {
    const sym = B.bySymId[num(p.symbolId)]; if (!sym) return; const S = B.symbols[sym], q = B.quotes[sym] || (B.quotes[sym] = {});
    const d = 10 ** (S.digits || 5), r = v => Math.round(num(v) / 100000 * d) / d;
    if (p.bid != null) q.bid = r(p.bid); if (p.ask != null) q.ask = r(p.ask); const rx = now(), srv = num(p.timestamp) || null; q.t = srv || rx; q.rx = rx;
    if (q.bid > 0 && q.ask > 0) { q.spreadPips = (q.ask - q.bid) / S.pip; (q.sp || (q.sp = [])).push(q.spreadPips); if (q.sp.length > 2000) q.sp.shift(); B.emit('tick', { sym, bid: q.bid, ask: q.ask, t: q.t, rx, srv }); }
  }
  // po zamknięciu świecy pobierz ostatnie zamknięte świece (te same, które widzi backtest)
  let barsBusy = false;
  async function refreshBars() {
    if (B.state !== 'live' || barsBusy) return; barsBusy = true;
    try { await refreshBarsNow(); } finally { barsBusy = false; }
  }
  async function refreshBarsNow() {
    for (const k of [...new Set([tf, 'M1', 'M5', 'H4', 'D1'])]) {
      const boundary = Math.floor(now() / TF_MS[k]) * TF_MS[k];
      if (lastBarFetch[k] === boundary || now() - boundary < 2500) continue;
      lastBarFetch[k] = boundary;
      for (const sym of Object.keys(B.symbols)) {
        if (B.symbols[sym].extra && k !== tf && k === 'M5') continue;
        const fresh = closedOnly(await B.history(sym, k, boundary - TF_MS[k] * 4, now()), k), old = B.bars[sym + k] || [];
        const m = new Map(old.map(b => [b.t, b])); for (const b of fresh) m.set(b.t, b);
        B.bars[sym + k] = [...m.values()].sort((a, b) => a.t - b.t).slice(-KEEP(k));
        B.emit('bars', { sym, tf: k, bars: B.bars[sym + k] });
      }
    }
  }
  // historia świec w kawałkach (z kolejką limitu 5 zapytań/s w kliencie)
  B.history = async (sym, k, from, to, onProgress) => {
    if (!client || !B.symbols[sym]) throw new Error('Brak połączenia z cTraderem');
    const S = B.symbols[sym], out = new Map(); let step = CHUNK[k];
    for (let a = from; a < to;) {
      const b = Math.min(to, a + step);
      let res;
      try { res = (await client.send(PT.GET_TRENDBARS_REQ, { ctidTraderAccountId: B.account.id, symbolId: S.id, period: PERIOD[k], fromTimestamp: Math.floor(a), toTimestamp: Math.floor(b) }, { timeoutMs: 45000 })).payload; }
      catch (e) { if (step > TF_MS[k] * 50 && /range|interval|period|INVALID_REQUEST/i.test(String(e.code || e.message))) { step = Math.floor(step / 2); continue; } throw e; }
      for (const bar of decodeBars(res.trendbar, S.digits)) out.set(bar.t, bar);
      a = b; if (onProgress) onProgress((a - from) / (to - from));
    }
    return [...out.values()].sort((x, y) => x.t - y.t);
  };
  // świece do wykresu w wybranym interwale (tylko wyświetlanie): z formującą się ostatnią świecą, 3h i 3D sklejone z H1 i D1
  B.chartBars = async (sym, id, count = 200) => {
    const x = CHART_TF.BY[id]; if (!x) throw new Error('Nieznany interwał wykresu');
    const r = CHART_TF.range(id, count, now());
    const bars = (await B.history(sym, x.base, r.from, r.to)).filter(b => b.t <= now());
    return CHART_TF.aggregate(id, bars).slice(-count);
  };
  B.spreadStats = sym => { const q = B.quotes[sym]; if (!q || !q.sp || q.sp.length < 20) return null; const s = [...q.sp].sort((a, b) => a - b); return { median: s[s.length >> 1], mean: s.reduce((x, y) => x + y, 0) / s.length, n: s.length }; };
  B.replay = () => { // dla nowo wczytanej strony
    B.emit('status', B.status());
    if (Object.keys(B.symbols).length) B.emit('symbols', Object.values(B.symbols).map(S => ({ sym: S.sym, pip: S.pip, digits: S.digits, rate: S.cost && S.cost.rate != null ? S.cost.rate : undefined, commissionPipsRT: S.cost && S.cost.commissionPipsRT != null ? S.cost.commissionPipsRT : undefined, src: S.cost ? 'ctrader' : undefined })));
    for (const key in B.bars) { const sym = Object.keys(B.symbols).find(s => key.startsWith(s)); if (sym) B.emit('bars', { sym, tf: key.slice(sym.length), bars: B.bars[key] }); }
    for (const sym in B.quotes) { const q = B.quotes[sym]; if (q.bid > 0 && q.ask > 0) B.emit('tick', { sym, bid: q.bid, ask: q.ask, t: q.t }); }
    B.emit('orders', B.orders);
  };

  // ===== handel =====
  const accId = () => B.account.id;
  B.reconcile = async () => {
    const r = (await client.send(PT.RECONCILE_REQ, { ctidTraderAccountId: accId() })).payload;
    B.positions = (r.position || []).map(p => B.mapPosition(p)).filter(Boolean);
    setOrders((r.order || []).filter(isPending).map(B.mapOrder)); return B.positions;
  };
  // ===== zlecenia oczekujące (limit, stop, stop-limit) — złożone w aplikacji cTrader albo tutaj =====
  // ProtoOAOrder: orderType 2 LIMIT, 3 STOP, 6 STOP_LIMIT; orderStatus 1 = ACCEPTED (czeka). Zlecenia SL/TP pozycji (4, closingOrder) pomijamy.
  const isPending = o => !!o && [ORDER_TYPE.LIMIT, ORDER_TYPE.STOP, ORDER_TYPE.STOP_LIMIT].includes(num(o.orderType)) && !o.closingOrder && (o.orderStatus == null || num(o.orderStatus) === ORDER_STATUS.ACCEPTED);
  B.mapOrder = o => { const td = o.tradeData || {}, sym = B.bySymId[num(td.symbolId)], S = sym && B.symbols[sym], type = num(o.orderType);
    return { id: num(o.orderId), sym, symbolId: num(td.symbolId), side: num(td.tradeSide) === SIDE.BUY ? 'BUY' : 'SELL', type: type === ORDER_TYPE.LIMIT ? 'LIMIT' : type === ORDER_TYPE.STOP ? 'STOP' : 'STOP_LIMIT',
      price: num(type === ORDER_TYPE.LIMIT ? o.limitPrice : o.stopPrice) || num(o.limitPrice) || num(o.stopPrice) || null, limitPrice: num(o.limitPrice) || null,
      units: num(td.volume) / 100, lots: S && S.lotSize ? num(td.volume) / S.lotSize : null, sl: num(o.stopLoss) || null, tp: num(o.takeProfit) || null,
      expires: num(o.expirationTimestamp) || null, label: td.label || '', comment: td.comment || '', openT: num(td.openTimestamp) || null }; };
  function setOrders(list) { B.orders = list.sort((a, b) => a.id - b.id); B.emit('orders', B.orders); }
  // zdarzenie wykonania: zlecenie oczekujące przyjęte / zmienione (zostaje) albo wykonane / skasowane / wygasłe (znika)
  function onOrderEvent(p) {
    const o = p && p.order; if (!o || o.orderId == null) return;
    const id = num(o.orderId), rest = B.orders.filter(x => x.id !== id);
    if (isPending(o) && num(o.orderStatus) === ORDER_STATUS.ACCEPTED) setOrders([...rest, B.mapOrder(o)]);
    else if (rest.length !== B.orders.length) setOrders(rest);
  }
  // kasowanie zlecenia oczekującego (ProtoOACancelOrderReq); odpowiedź: zdarzenie wykonania ORDER_CANCELLED albo błąd
  B.cancelOrder = async orderId => {
    if (!client || !B.account) throw new Error('Brak połączenia z cTraderem');
    const id = num(orderId);
    try { await client.send(PT.CANCEL_ORDER_REQ, { ctidTraderAccountId: accId(), orderId: id }); }
    catch (e) { await B.reconcile().catch(() => {}); throw e; } // np. zlecenie właśnie się wykonało — odśwież listę
    if (B.orders.some(x => x.id === id)) setOrders(B.orders.filter(x => x.id !== id));
    return { ok: true };
  };
  B.mapPosition = p => { const td = p.tradeData || {}, sym = B.bySymId[num(td.symbolId)];
    return { id: num(p.positionId), sym, symbolId: num(td.symbolId), side: num(td.tradeSide) === SIDE.BUY ? 'BUY' : 'SELL', units: num(td.volume) / 100, price: num(p.price), sl: num(p.stopLoss) || null, tp: num(p.takeProfit) || null,
      label: td.label || '', comment: td.comment || '', openT: num(td.openTimestamp), status: num(p.positionStatus),
      ...money(p) }; };
  // kwoty pozycji (depozyt, swap, prowizja) w walucie konta; cTrader podaje je w groszach (moneyDigits)
  const money = p => { const md = num(p.moneyDigits) || B.moneyDigits || 2, m = v => v == null || isNaN(num(v)) ? 0 : num(v) / 10 ** md;
    return { usedMargin: m(p.usedMargin), swap: m(p.swap), commission: m(p.commission) }; };
  // świeże saldo i dźwignia (np. po zamknięciu pozycji albo wpłacie)
  // Historia zamkniętych pozycji konta z cTradera (ProtoOADealListReq), niezależnie od tego, który program je otworzył i czy aplikacja
  // działała w chwili zamknięcia (np. pozycje serwera VPS). Etykieta i komentarz z transakcji otwierającej (ta sama pozycja).
  // Zakres najwyżej tydzień na zapytanie, więc pobieramy po tygodniu wstecz.
  B.closedHist = null;
  B.refreshClosed = async (days = 14) => {
    if (!client || !B.account) return null; const acc = accId(), c = client, end = now(), W = 7 * 86400e3, deals = [];
    for (let to = end; to > end - days * 86400e3; to -= W) {
      const r = (await c.send(PT.DEAL_LIST_REQ, { ctidTraderAccountId: acc, fromTimestamp: Math.max(0, to - W), toTimestamp: to, maxRows: 1000 })).payload;
      deals.push(...(r.deal || []));
    }
    if (client !== c || !B.account || accId() !== acc) return null;
    const opening = new Map(); for (const d of deals) if (!d.closePositionDetail && d.positionId != null) { const k = String(d.positionId), o = opening.get(k); if (!o || num(d.executionTimestamp) < num(o.executionTimestamp)) opening.set(k, d); }
    const list = [];
    for (const d of deals) {
      const cpd = d.closePositionDetail; if (!cpd || (d.dealStatus != null && num(d.dealStatus) !== 2 && num(d.dealStatus) !== 3)) continue; // 2 FILLED, 3 PARTIALLY_FILLED
      const sym = B.bySymId[num(d.symbolId)] || '?', S = B.symbols[sym], o = opening.get(String(d.positionId)) || null;
      const side = num(d.tradeSide) === SIDE.BUY ? 'SELL' : 'BUY'; // transakcja zamykająca ma kierunek przeciwny do pozycji
      const md = num(cpd.moneyDigits || d.moneyDigits || B.moneyDigits || 2), pnl = (num(cpd.grossProfit || 0) + num(cpd.swap || 0) + num(cpd.commission || 0)) / 10 ** md;
      const entry = num(cpd.entryPrice) || null, exit = num(d.executionPrice) || null;
      list.push({ t: num(d.executionTimestamp) || num(d.createTimestamp), id: num(d.positionId), acc, live: !!B.account.isLive, sym, side,
        units: num(cpd.closedVolume || d.filledVolume || d.volume || 0) / 100 || null, entry, exit,
        pips: S && S.pip && entry && exit ? +((exit - entry) * (side === 'BUY' ? 1 : -1) / S.pip).toFixed(1) : null, pnl: +pnl.toFixed(2),
        openT: o ? num(o.executionTimestamp) : null, label: (o && o.label) || d.label || '', comment: (o && o.comment) || d.comment || '' });
    }
    list.sort((a, b) => b.t - a.t); B.closedHist = list; B.emit('closed', list); return list;
  };
  B.refreshTrader = async () => { if (!client || !B.account) return; const tr = (await client.send(PT.TRADER_REQ, { ctidTraderAccountId: accId() })).payload.trader; if (tr) setTrader(tr); };
  // Zlecenie rynkowe z SL/TP od razu u brokera (dla zleceń rynkowych cTrader przyjmuje SL/TP jako odległość od ceny wejścia).
  B.placeMarket = async ({ sym, side, units, slDist, tpDist, label = 'SGFX', comment = '' }) => {
    const S = B.symbols[sym]; if (!S) throw new Error('Brak symbolu ' + sym);
    const rel = d => Math.round(d * 10 ** S.digits) * 10 ** (5 - S.digits); // w 1/100000, zaokrąglone do cyfr symbolu
    const volume = Math.round(units * 100);
    const waitFill = new Promise((res, rej) => {
      const off = client.on(PT.EXECUTION_EVENT, p => { const pos = p.position, et = num(p.executionType);
        if (!pos || !pos.tradeData || pos.tradeData.label !== label || num(pos.tradeData.symbolId) !== S.id) return;
        if (et === EXEC.FILLED || et === EXEC.PARTIAL) { off(); clearTimeout(t); res(B.mapPosition(pos)); }
        else if (et === EXEC.REJECTED || et === EXEC.CANCELLED || et === EXEC.EXPIRED) { off(); clearTimeout(t); const e = new Error('Zlecenie odrzucone: ' + (p.errorCode || et)); e.definitive = true; rej(e); } });
      const t = setTimeout(() => { off(); rej(new Error('Brak potwierdzenia wykonania w 15 s')); }, 15000);
    });
    waitFill.catch(() => {});
    await client.send(PT.NEW_ORDER_REQ, { ctidTraderAccountId: accId(), symbolId: S.id, orderType: 1, tradeSide: SIDE[side], volume, relativeStopLoss: rel(slDist), relativeTakeProfit: rel(tpDist), label, comment: String(comment).slice(0, 80) });
    return waitFill;
  };
  B.amendSLTP = (positionId, sl, tp) => client.send(PT.AMEND_POSITION_SLTP_REQ, { ctidTraderAccountId: accId(), positionId, stopLoss: sl, takeProfit: tp });
  B.closePosition = (positionId, units) => client.send(PT.CLOSE_POSITION_REQ, { ctidTraderAccountId: accId(), positionId, volume: Math.round(units * 100) });
  B.mids = () => { const m = {}; for (const s in B.quotes) { const q = B.quotes[s]; if (q.bid > 0 && q.ask > 0) m[s] = (q.bid + q.ask) / 2; } return m; };
  B.connected = () => B.state === 'live' && !!client;
  return B;
}

module.exports = { createBroker, costFromSymbol, TF_MS, CHUNK, EXEC, ORDER_TYPE };
