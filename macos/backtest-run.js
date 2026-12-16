// Uruchomienie backtestu z aplikacji: 2 lata świec z cTrader Open API (albo dane symulowane), wszystkie strategie
// (Swing H4 na M15/H1/H4, scalping na M1 — ostatnie 90 dni, wybicie londyńskie na M15), te same reguły co na żywo (shared/backtest.js),
// zapis wyniki.csv, transakcje.csv i README.md.
'use strict';
const fs = require('fs'), path = require('path');
const FX = require('./shared/fx.js');
const MARKET = require('./shared/market.js');
const BT = require('./shared/backtest.js');
const STRAT = require('./shared/strategies.js');

const DAY = 86400e3;

async function runBacktest({ broker = null, real, outRoot, onProgress = () => {}, version = '', extraEvents = [], now = Date.now(), years = 2, cacheDir = null, trail = undefined, strategies = STRAT.LIST.map(s => s.id) }) {
  const jobs = strategies.flatMap(id => STRAT.get(id).btTfs.map(tf => ({ id, tf }))), TFS = [...new Set(jobs.map(j => j.tf))];
  const to = Math.floor(now / (4 * 3600e3)) * 4 * 3600e3, from = to - years * 365 * DAY, warm = 40 * DAY;
  const M1_DAYS = Math.max(0, ...strategies.map(id => STRAT.get(id).btDays || 0)) || 90;
  if (real && (!broker || !broker.connected())) throw new Error('Brak połączenia z cTraderem. Zaloguj się (menu Konto) albo uruchom wersję na danych symulowanych.');
  const pairs = FX.PAIRS.filter(p => !real || broker.symbols[p.sym]);
  const events = [...MARKET.nfpRule(from, to), ...extraEvents.filter(e => e.t >= from && e.t <= to)];
  const results = [], total = pairs.length * (TFS.filter(t => t !== 'H4').length + jobs.length + 1); let done = 0;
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
    const data = { H4: h4 };
    // M1 (Scalping M1): tylko ostatnie dni z btDays strategii (2 lata M1 to ~700 tys. świec na parę)
    const tfFrom = tf => tf === 'M1' ? Math.max(from, to - M1_DAYS * DAY) : from;
    for (const tf of TFS) if (!data[tf]) { step(`${p.sym}: ${tf}…`); data[tf] = real ? await cached(p.sym, tf, tfFrom(tf) - (tf === 'M1' ? 2 * DAY : warm), to) : BT.synthBars(p.sym, tf, tfFrom(tf) - (tf === 'M1' ? 2 * DAY : warm), to, 101 + i); done++; }
    for (const j of jobs) {
      step(`${p.sym}: ${STRAT.get(j.id).short} ${j.tf}…`);
      const bars = data[j.tf];
      if (bars.length >= 200) results.push(BT.run({ strat: j.id, sym: p.sym, tf: j.tf, bars, h4, spreadPips: spread, cost, events, from: tfFrom(j.tf), trail }));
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
  const rows = BT.summaryRows(results);
  onProgress({ pct: 100, text: 'Gotowe.' });
  return { state: 'done', real, dataLabel: label, when: now, dir, rows };
}
module.exports = { runBacktest };
