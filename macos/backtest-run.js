// Uruchomienie backtestu z aplikacji: 2 lata świec M15, H1 i H4 z cTrader Open API (albo dane symulowane),
// te same reguły co na żywo (shared/backtest.js), zapis wyniki.csv, transakcje.csv i README.md.
'use strict';
const fs = require('fs'), path = require('path');
const FX = require('./shared/fx.js');
const MARKET = require('./shared/market.js');
const BT = require('./shared/backtest.js');

const TFS = ['M15', 'H1', 'H4'];
const DAY = 86400e3;

async function runBacktest({ broker = null, real, outRoot, onProgress = () => {}, version = '', extraEvents = [], now = Date.now(), years = 2, cacheDir = null }) {
  const to = Math.floor(now / (4 * 3600e3)) * 4 * 3600e3, from = to - years * 365 * DAY, warm = 40 * DAY;
  if (real && (!broker || !broker.connected())) throw new Error('Brak połączenia z cTraderem. Zaloguj się (menu Konto) albo uruchom wersję na danych symulowanych.');
  const pairs = FX.PAIRS.filter(p => !real || broker.symbols[p.sym]);
  const events = [...MARKET.nfpRule(from, to), ...extraEvents.filter(e => e.t >= from && e.t <= to)];
  const results = [], total = pairs.length * (TFS.length + 1); let done = 0;
  const step = (txt, part = 0) => onProgress({ pct: Math.min(99, Math.round((done + part) / total * 100)), text: txt });
  const cached = async (sym, tf, a, b) => {
    const f = cacheDir && path.join(cacheDir, `${sym.replace('/', '')}-${tf}.json`);
    if (f) try { const c = JSON.parse(fs.readFileSync(f, 'utf8')); if (c.from <= a && now - c.fetched < 12 * 3600e3) return c.bars.filter(x => x.t >= a); } catch {}
    const bars = await broker.history(sym, tf, a, b, p => step(`Pobieram ${sym} ${tf} z cTradera…`, p));
    if (f) try { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ from: a, fetched: now, bars })); } catch {}
    return bars;
  };
  for (const [i, p] of pairs.entries()) {
    step(`${p.sym}: świece H4…`);
    const h4 = real ? await cached(p.sym, 'H4', from - 2 * warm, to) : BT.synthBars(p.sym, 'H4', from - 2 * warm, to, 101 + i);
    done++;
    const spread = real && broker.spreadStats(p.sym) ? broker.spreadStats(p.sym).median : p.spread;
    const S = real ? broker.symbols[p.sym] : null, cost = S ? { pip: S.pip, ...(S.cost || {}) } : {};
    for (const tf of TFS) {
      step(`${p.sym}: ${tf}…`);
      const bars = tf === 'H4' ? h4 : real ? await cached(p.sym, tf, from - warm, to) : BT.synthBars(p.sym, tf, from - warm, to, 101 + i);
      if (bars.length < 200) { done++; continue; }
      results.push(BT.run({ sym: p.sym, tf, bars, h4, spreadPips: spread, cost, events, from }));
      done++;
    }
  }
  if (!results.length) throw new Error('Brak danych do backtestu.');
  const label = real ? `cTrader ${broker.account && broker.account.isLive ? 'live' : 'demo'} (IC Markets), ${new Date(from).toISOString().slice(0, 10)} – ${new Date(to).toISOString().slice(0, 10)}` : 'symulacja (bez sieci)';
  const stamp = new Date(now).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const dir = path.join(outRoot, `backtest-${real ? 'ctrader' : 'symulacja'}-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  const dataCol = real ? 'prawdziwe (cTrader)' : 'symulacja';
  fs.writeFileSync(path.join(dir, 'wyniki.csv'), '﻿' + BT.summaryCsv(results, dataCol));
  fs.writeFileSync(path.join(dir, 'transakcje.csv'), '﻿' + BT.tradesCsv(results, dataCol));
  fs.writeFileSync(path.join(dir, 'README.md'), BT.readme(results, { real, dataLabel: label, generated: now, version }));
  const rows = [];
  for (const tf of TFS) { const R = results.filter(r => r.tf === tf); if (!R.length) continue;
    for (const v of ['A', 'B']) { const s = BT.combine(R, v); rows.push({ tf, v, n: s.n, hit: s.hit, be: s.be, sum: s.sum, dd: s.maxDD, bh: R.reduce((x, r) => x + r.buyHoldPips, 0), verdict: s.verdict }); } }
  onProgress({ pct: 100, text: 'Gotowe.' });
  return { state: 'done', real, dataLabel: label, when: now, dir, rows };
}
module.exports = { runBacktest };
