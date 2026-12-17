// Klient cTrader Open API (Spotware) przez WebSocket i JSON.
// Wiadomość: {clientMsgId, payloadType, payload}. Ceny w 1/100000 jednostki, wolumen w 1/100 jednostki.
// Endpointy: wss://demo.ctraderapi.com:5036 i wss://live.ctraderapi.com:5036 (JSON). Heartbeat co ≤ 10 s.
// Limity: 50 zapytań/s, historyczne (świece, ticki) 5 zapytań/s — kolejka poniżej pilnuje odstępów.
'use strict';

const PT = {
  ERROR_RES: 50, HEARTBEAT: 51,
  APP_AUTH_REQ: 2100, APP_AUTH_RES: 2101, ACCOUNT_AUTH_REQ: 2102, ACCOUNT_AUTH_RES: 2103,
  NEW_ORDER_REQ: 2106, CANCEL_ORDER_REQ: 2108, AMEND_POSITION_SLTP_REQ: 2110, CLOSE_POSITION_REQ: 2111,
  ASSET_LIST_REQ: 2112, ASSET_LIST_RES: 2113, SYMBOLS_LIST_REQ: 2114, SYMBOLS_LIST_RES: 2115,
  SYMBOL_BY_ID_REQ: 2116, SYMBOL_BY_ID_RES: 2117, TRADER_REQ: 2121, TRADER_RES: 2122, TRADER_UPDATE_EVENT: 2123,
  RECONCILE_REQ: 2124, RECONCILE_RES: 2125, EXECUTION_EVENT: 2126,
  SUBSCRIBE_SPOTS_REQ: 2127, SUBSCRIBE_SPOTS_RES: 2128, SPOT_EVENT: 2131, ORDER_ERROR_EVENT: 2132,
  DEAL_LIST_REQ: 2133, DEAL_LIST_RES: 2134, GET_TRENDBARS_REQ: 2137, GET_TRENDBARS_RES: 2138, OA_ERROR_RES: 2142,
  ACCOUNTS_TOKEN_INVALIDATED_EVENT: 2147, CLIENT_DISCONNECT_EVENT: 2148,
  GET_ACCOUNTS_BY_TOKEN_REQ: 2149, GET_ACCOUNTS_BY_TOKEN_RES: 2150, ACCOUNT_DISCONNECT_EVENT: 2164,
  REFRESH_TOKEN_REQ: 2173, REFRESH_TOKEN_RES: 2174
};
// odpowiedź na zapytanie: typ odpowiedzi = typ zapytania + 1 (dla wymienionych wyżej par), błędy: 50 i 2142
const PERIOD = { M1: 1, M5: 5, M15: 7, M30: 8, H1: 9, H4: 10, H12: 11, D1: 12, W1: 13, MN1: 14 };
const SIDE = { BUY: 1, SELL: 2 };
const HOSTS = { demo: 'wss://demo.ctraderapi.com:5036', live: 'wss://live.ctraderapi.com:5036' };
const HISTORICAL = new Set([PT.GET_TRENDBARS_REQ]);

const n = x => x == null ? x : typeof x === 'string' ? Number(x) : x;

// świece z odpowiedzi: low + delty, ceny /100000; czas: utcTimestampInMinutes
function decodeBars(list, digits = 5) {
  const r = v => Math.round(v / 100000 * 10 ** digits) / 10 ** digits;
  return (list || []).map(b => { const low = n(b.low) || 0; return { t: n(b.utcTimestampInMinutes) * 60000, o: r(low + (n(b.deltaOpen) || 0)), h: r(low + (n(b.deltaHigh) || 0)), l: r(low), c: r(low + (n(b.deltaClose) || 0)), v: n(b.volume) || 0 }; })
    .sort((a, b) => a.t - b.t);
}

function createClient({ host, WebSocketImpl = globalThis.WebSocket, timeoutMs = 20000, log = () => {}, histGapMs = 220 } = {}) {
  let ws = null, seq = 0, hb = null, closed = false;
  const pending = new Map(), handlers = new Map(), onClose = [];
  let histChain = Promise.resolve(), lastHist = 0;

  function emit(type, payload) { for (const f of handlers.get(type) || []) { try { f(payload); } catch (e) { log('handler', e); } } for (const f of handlers.get('*') || []) { try { f(type, payload); } catch (e) {} } }
  function onMessage(raw) {
    let m; try { m = JSON.parse(typeof raw === 'string' ? raw : raw.toString()); } catch { return; }
    const type = n(m.payloadType), p = m.payload || {};
    if (type === PT.HEARTBEAT) return;
    if (m.clientMsgId && pending.has(m.clientMsgId)) {
      const q = pending.get(m.clientMsgId); pending.delete(m.clientMsgId); clearTimeout(q.t);
      if (type === PT.ERROR_RES || type === PT.OA_ERROR_RES || (type === PT.ORDER_ERROR_EVENT && !q.allowOrderError)) {
        const e = new Error(p.description || p.errorCode || 'błąd cTrader'); e.code = p.errorCode; e.payload = p; e.definitive = true; q.rej(e);
      } else q.res({ type, payload: p });
      if (type !== PT.ERROR_RES && type !== PT.OA_ERROR_RES) emit(type, p); // zdarzenia wykonania (2126) też idą do słuchaczy
      return;
    }
    emit(type, p);
  }
  function connect() {
    return new Promise((res, rej) => {
      closed = false;
      try { ws = new WebSocketImpl(host); } catch (e) { return rej(e); }
      let opened = false;
      const t = setTimeout(() => { if (!opened) { try { ws.close(); } catch {} rej(new Error('Przekroczono czas łączenia z cTraderem')); } }, timeoutMs);
      ws.onopen = () => { opened = true; clearTimeout(t); hb = setInterval(() => raw({ payloadType: PT.HEARTBEAT, payload: {} }), 9000); res(); };
      ws.onmessage = ev => onMessage(ev.data);
      ws.onerror = ev => { if (!opened) { clearTimeout(t); rej(new Error('Nie udało się połączyć z cTraderem')); } log('ws error', ev && ev.message); };
      ws.onclose = ev => { clearInterval(hb); hb = null; for (const [, q] of pending) { clearTimeout(q.t); q.rej(new Error('Połączenie zamknięte')); } pending.clear(); if (opened) onClose.forEach(f => { try { f(ev); } catch {} }); };
    });
  }
  function raw(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  function send(payloadType, payload = {}, opts = {}) {
    const go = () => new Promise((res, rej) => {
      if (!ws || ws.readyState !== 1) return rej(new Error('Brak połączenia z cTraderem'));
      const id = 'sgfx_' + (++seq);
      const t = setTimeout(() => { pending.delete(id); rej(new Error('cTrader nie odpowiedział w czasie')); }, opts.timeoutMs || timeoutMs);
      pending.set(id, { res, rej, t, allowOrderError: opts.allowOrderError });
      ws.send(JSON.stringify({ clientMsgId: id, payloadType, payload }));
    });
    if (!HISTORICAL.has(payloadType)) return go();
    // zapytania historyczne: kolejka z odstępem (limit 5/s)
    const p = histChain.then(async () => { const wait = lastHist + histGapMs - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); lastHist = Date.now(); return go(); });
    histChain = p.catch(() => {});
    return p;
  }
  return {
    connect, send,
    on(type, f) { if (!handlers.has(type)) handlers.set(type, []); handlers.get(type).push(f); return () => { const a = handlers.get(type); const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); }; },
    onClose(f) { onClose.push(f); },
    close() { closed = true; clearInterval(hb); try { ws && ws.close(); } catch {} },
    get open() { return !!ws && ws.readyState === 1 && !closed; },
    _onMessage: onMessage
  };
}

module.exports = { createClient, decodeBars, PT, PERIOD, SIDE, HOSTS };
