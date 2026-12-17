// Atrapa serwera cTrader Open API (JSON przez WebSocket) do testów bez sieci.
'use strict';
const { PT } = require('../ctrader');

function makeFake(opts = {}) {
  const S = {
    sockets: [], sent: [], orders: [], positions: [], pending: opts.pending || [], nextPos: 500, failSLTP: !!opts.failSLTP, rejectOrder: !!opts.rejectOrder,
    accounts: opts.accounts || [{ ctidTraderAccountId: 111, isLive: false, traderLogin: 9001, brokerTitleShort: 'IC Markets' }, { ctidTraderAccountId: 222, isLive: true, traderLogin: 7001, brokerTitleShort: 'IC Markets' }],
    symbols: opts.symbols || [['EURUSD', 1, 5, 4], ['GBPUSD', 2, 5, 4], ['USDJPY', 3, 3, 2], ['USDCHF', 4, 5, 4], ['AUDUSD', 5, 5, 4], ['USDCAD', 6, 5, 4], ['EURJPY', 7, 3, 2], ['XAUUSD', 41, 2, 1]],
    balance: opts.balance || 1000000, // w centach (moneyDigits 2) = 10 000,00
    barsFor: opts.barsFor || ((symbolId, period, from, to) => {
      const dur = { 1: 60e3, 5: 5 * 60e3, 7: 15 * 60e3, 8: 30 * 60e3, 9: 3600e3, 10: 4 * 3600e3, 11: 12 * 3600e3, 12: 86400e3, 13: 7 * 86400e3, 14: 30 * 86400e3 }[period], out = [];
      for (let t = Math.ceil(from / dur) * dur; t < to && out.length < 2000; t += dur) { const base = 108000 + Math.round(Math.sin(t / dur / 7) * 300); out.push({ low: base, deltaOpen: 40, deltaClose: 60, deltaHigh: 100, volume: 10, utcTimestampInMinutes: t / 60000 }); }
      return out;
    }),
    push(type, payload) { for (const s of S.sockets) s._recv({ payloadType: type, payload }); }
  };
  class FakeWS {
    constructor(url) { this.url = url; this.readyState = 0; S.sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 1); }
    close() { this.readyState = 3; setTimeout(() => this.onclose && this.onclose({}), 1); }
    _recv(obj) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(obj) }), 1); }
    send(raw) {
      const m = JSON.parse(raw), p = m.payload || {}, id = m.clientMsgId, reply = (type, payload) => this._recv({ clientMsgId: id, payloadType: type, payload });
      S.sent.push(m);
      switch (m.payloadType) {
        case PT.HEARTBEAT: return;
        case PT.DEAL_LIST_REQ: return reply(PT.DEAL_LIST_RES, { deal: (S.deals || []).filter(d => d.executionTimestamp >= p.fromTimestamp && d.executionTimestamp <= p.toTimestamp), hasMore: false });
        case PT.APP_AUTH_REQ: return p.clientSecret === 'zly' ? reply(PT.OA_ERROR_RES, { errorCode: 'CH_CLIENT_AUTH_FAILURE', description: 'Zły sekret' }) : reply(PT.APP_AUTH_RES, {});
        case PT.GET_ACCOUNTS_BY_TOKEN_REQ: return reply(PT.GET_ACCOUNTS_BY_TOKEN_RES, { ctidTraderAccount: S.accounts });
        case PT.ACCOUNT_AUTH_REQ: return reply(PT.ACCOUNT_AUTH_RES, { ctidTraderAccountId: p.ctidTraderAccountId });
        case PT.TRADER_REQ: return reply(PT.TRADER_RES, { trader: { balance: S.balance, moneyDigits: 2, depositAssetId: 1, leverageInCents: 50000 } });
        case PT.ASSET_LIST_REQ: return reply(PT.ASSET_LIST_RES, { asset: [{ assetId: 1, name: 'USD' }, { assetId: 2, name: 'EUR' }] });
        case PT.SYMBOLS_LIST_REQ: return reply(PT.SYMBOLS_LIST_RES, { symbol: S.symbols.map(([n, id]) => ({ symbolId: id, symbolName: n, enabled: true })) });
        case PT.SYMBOL_BY_ID_REQ: return reply(PT.SYMBOL_BY_ID_RES, { symbol: S.symbols.filter(x => p.symbolId.includes(x[1])).map(([n, id, d, pp]) => ({ symbolId: id, digits: d, pipPosition: pp, lotSize: 10000000, minVolume: 100000, maxVolume: 1000000000, stepVolume: 100000, commissionType: 1, preciseTradingCommissionRate: 3000000000 })) });
        case PT.SUBSCRIBE_SPOTS_REQ: return reply(PT.SUBSCRIBE_SPOTS_RES, {});
        case PT.GET_TRENDBARS_REQ: return reply(PT.GET_TRENDBARS_RES, { trendbar: S.barsFor(p.symbolId, p.period, p.fromTimestamp, p.toTimestamp) });
        case PT.RECONCILE_REQ: return reply(PT.RECONCILE_RES, { position: S.positions, order: S.pending });
        case PT.NEW_ORDER_REQ: {
          S.orders.push(p);
          if (S.rejectOrder) return reply(PT.ORDER_ERROR_EVENT, { errorCode: 'NOT_ENOUGH_MONEY', description: 'Brak środków' });
          const sym = S.symbols.find(x => x[1] === p.symbolId), d = sym[2], price = p.symbolId === 1 ? 1.08 : 1.25, dir = p.tradeSide === 1 ? 1 : -1;
          const pos = { positionId: S.nextPos++, tradeData: { symbolId: p.symbolId, volume: p.volume, tradeSide: p.tradeSide, label: p.label, comment: p.comment, openTimestamp: Date.now() }, positionStatus: 1, price,
            stopLoss: S.failSLTP ? undefined : +(price - dir * p.relativeStopLoss / 1e5).toFixed(d), takeProfit: S.failSLTP ? undefined : +(price + dir * p.relativeTakeProfit / 1e5).toFixed(d) };
          reply(PT.EXECUTION_EVENT, { executionType: 2, position: { ...pos }, order: { orderId: 1 } });
          setTimeout(() => { S.positions.push(pos); this._recv({ payloadType: PT.EXECUTION_EVENT, payload: { executionType: 3, position: pos, order: { orderId: 1 }, deal: { dealId: 9, executionPrice: price } } }); }, 5);
          return;
        }
        case PT.AMEND_POSITION_SLTP_REQ: { if (opts.failAmend) return reply(PT.OA_ERROR_RES, { errorCode: 'TRADING_BAD_STOPS', description: 'Złe poziomy' }); const pos = S.positions.find(x => x.positionId === p.positionId); if (pos) { pos.stopLoss = p.stopLoss; pos.takeProfit = p.takeProfit; } return reply(PT.EXECUTION_EVENT, { executionType: 4, position: pos }); }
        case PT.CLOSE_POSITION_REQ: { const i = S.positions.findIndex(x => x.positionId === p.positionId); const pos = S.positions[i]; if (i >= 0) S.positions.splice(i, 1);
          return reply(PT.EXECUTION_EVENT, { executionType: 3, position: { ...pos, positionStatus: 2 }, deal: { closePositionDetail: { grossProfit: -1500, swap: 0, commission: -300, moneyDigits: 2 } } }); }
        case PT.CANCEL_ORDER_REQ: { const i = S.pending.findIndex(x => x.orderId === p.orderId);
          if (i < 0) return reply(PT.ORDER_ERROR_EVENT, { errorCode: 'OA_ORDER_NOT_FOUND', description: 'Nie ma takiego zlecenia', orderId: p.orderId });
          const o = S.pending.splice(i, 1)[0]; return reply(PT.EXECUTION_EVENT, { executionType: 5, order: { ...o, orderStatus: 5 } }); }
        default: return reply(PT.OA_ERROR_RES, { errorCode: 'UNKNOWN', description: 'nieobsługiwane ' + m.payloadType });
      }
    }
  }
  return { S, FakeWS };
}
module.exports = { makeFake };
