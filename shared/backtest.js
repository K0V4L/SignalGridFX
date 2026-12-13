/* ===== BACKTEST: te same sygnały co na żywo, na historii świec, z kosztami =====
   Dla każdej pary i interwału (M15, H1, H4):
   - sygnał sprawdzany na zamknięciu świecy (ta sama funkcja FX.series co na żywo), próg ±0,38,
   - wejście po cenie otwarcia następnej świecy: KUP po ask (bid + spread), SPRZEDAJ po bid,
   - SL = 1,5 × ATR(14), TP = 3 × SL; gdy jedna świeca dotknęła SL i TP, liczony jest SL (ostrożnie),
   - koszty: spread (wbudowany w cenę wejścia/wyjścia) + prowizja IC Markets Raw za wejście i wyjście,
   - sygnały wyciszone wokół danych makro i najwyżej jedna otwarta pozycja na parę,
   - dwa warianty: „bez filtra” i „z filtrem H4” (EMA20/EMA50 na świecach H4), obie strony KUP i SPRZEDAJ,
   - porównanie z „kup i trzymaj” w tym samym okresie.
   Wynik w pipsach.
*/
(function (root) {
  const FX = typeof module !== 'undefined' && module.exports ? require('./fx.js') : root.FX;
  const MARKET = typeof module !== 'undefined' && module.exports ? require('./market.js') : root.MARKET;

  // indeks ostatniej zamkniętej świecy H4 przed chwilą t (wyszukiwanie binarne)
  function lastClosed(h4, t) { const dur = FX.TF_MIN.H4 * 60e3; let lo = 0, hi = h4.length - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (h4[m].t + dur <= t) { ans = m; lo = m + 1; } else hi = m - 1; } return ans; }

  function run({ sym, tf, bars, h4 = [], spreadPips, cost = {}, events = [], from = null }) {
    const P = FX.pair(sym), pip = cost.pip || P.pip, dur = FX.TF_MIN[tf] * 60e3;
    const sp = (spreadPips != null ? spreadPips : P.spread) * pip;
    const S = FX.series(bars);
    const hc = h4.map(b => b.c), he20 = FX.ema(hc, 20), he50 = FX.ema(hc, 50);
    const h4state = t => { const k = lastClosed(h4, t); return k >= 59 ? { up: he20[k] > he50[k] } : null; };
    const variants = { A: { trades: [], open: null, lastSig: -Infinity }, B: { trades: [], open: null, lastSig: -Infinity } };
    let signals = 0, muted = 0, start = -1;
    const commPips = px => FX.commissionPips(sym, px, cost);

    function settle(v, i) { // sprawdź otwartą pozycję na świecy i
      const o = v.open, b = bars[i]; if (!o || i < o.i0) return;
      let res = null, px = null;
      if (o.side === 'BUY') { if (b.l <= o.sl) { res = 'SL'; px = o.sl; } else if (b.h >= o.tp) { res = 'TP'; px = o.tp; } }
      else { if (b.h + sp >= o.sl) { res = 'SL'; px = o.sl; } else if (b.l + sp <= o.tp) { res = 'TP'; px = o.tp; } }
      if (res) close(v, res, px, b.t + dur);
    }
    function close(v, res, px, t) {
      const o = v.open, d = o.side === 'BUY' ? 1 : -1, c = commPips(o.entry);
      const gross = (px - o.entry) * d / pip;
      v.trades.push({ sym, tf, side: o.side, t: o.t, entry: o.entry, sl: o.sl, tp: o.tp, exitT: t, exit: px, res, gross, comm: c, pips: gross - c, spread: sp / pip, score: o.score, h4: o.h4 });
      v.open = null;
    }

    for (let i = 0; i < bars.length; i++) {
      for (const k in variants) settle(variants[k], i);
      const s = S[i]; if (!s || i >= bars.length - 1) continue;
      if (from != null && bars[i].t < from) continue;
      if (start < 0) start = i;
      if (Math.abs(s.score) <= FX.CFG.threshold) continue;
      const tClose = bars[i].t + dur, side = s.score > 0 ? 'BUY' : 'SELL';
      signals++;
      if (MARKET.mutedBy(sym, tClose, events, FX.CFG.muteBeforeMin, FX.CFG.muteAfterMin)) { muted++; continue; }
      const tr = h4state(tClose), nb = bars[i + 1];
      if (nb.t - tClose > 3 * dur) continue;                   // przerwa w danych (weekend, luka) — bez wejścia „po luce”
      const entry = side === 'BUY' ? nb.o + sp : nb.o, L = FX.levels(side, entry, s.atr);
      for (const k in variants) {
        const v = variants[k]; if (v.open) continue;
        if ((tClose - v.lastSig) / 1000 < FX.CFG.cooldownSec) continue;
        if (k === 'B' && !FX.passH4(side, tr)) continue;
        v.lastSig = tClose;
        v.open = { side, t: nb.t, i0: i + 1, entry, sl: L.sl, tp: L.tp, score: s.score, h4: tr ? (tr.up ? 'wzrost' : 'spadek') : 'brak' };
        settle(v, i + 1); // świeca wejścia też może dotknąć SL/TP
      }
    }
    const last = bars[bars.length - 1];
    for (const k in variants) if (variants[k].open) close(variants[k], 'KONIEC', variants[k].open.side === 'BUY' ? last.c : last.c + sp, last.t + dur);
    // kup i trzymaj: kupno po ask na początku okresu, sprzedaż po bid na końcu, z prowizją
    const b0 = bars[Math.max(0, start)], bh = b0 ? (last.c - (b0.o + sp)) / pip - commPips(b0.o) : 0;
    return { sym, tf, from: b0 ? b0.t : null, to: last ? last.t + dur : null, bars: bars.length, signals, muted, spreadPips: sp / pip,
      commPipsRT: b0 ? commPips(b0.o) : null, buyHoldPips: bh, A: stats(variants.A.trades), B: stats(variants.B.trades), trades: { A: variants.A.trades, B: variants.B.trades } };
  }

  function stats(tr) {
    const done = tr.filter(t => t.res !== 'KONIEC'), n = done.length, win = done.filter(t => t.pips > 0), loss = done.filter(t => t.pips <= 0);
    const sum = tr.reduce((s, t) => s + t.pips, 0), gw = win.reduce((s, t) => s + t.pips, 0), gl = -loss.reduce((s, t) => s + t.pips, 0);
    let eq = 0, peak = 0, dd = 0; for (const t of tr) { eq += t.pips; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); }
    const tp = done.filter(t => t.res === 'TP').length, [lo, hi] = FX.wilson(tp, n);
    const avgWin = tp ? done.filter(t => t.res === 'TP').reduce((s, t) => s + t.pips, 0) / tp : null;
    const sl = n - tp, avgLoss = sl ? -done.filter(t => t.res === 'SL').reduce((s, t) => s + t.pips, 0) / sl : null;
    // próg opłacalności z rzeczywistych średnich (gdy brak — teoretyczny 1:3 → 25%)
    const be = avgWin != null && avgLoss != null && avgWin + avgLoss > 0 ? FX.breakeven(avgWin, avgLoss) : 0.25;
    const s = { n, all: tr.length, tp, sl, buy: tr.filter(t => t.side === 'BUY').length, sell: tr.filter(t => t.side === 'SELL').length,
      hit: n ? tp / n : null, lo, hi, sum, avg: tr.length ? sum / tr.length : null, avgWin, avgLoss, pf: gl > 0 ? gw / gl : null, maxDD: dd, be };
    s.verdict = FX.edgeVerdict(s, be);
    return s;
  }

  // zsumowanie wielu par (ten sam interwał i wariant)
  function combine(results, v) { const all = []; for (const r of results) all.push(...r.trades[v]); all.sort((a, b) => a.exitT - b.exitT); return stats(all); }

  // ===== CSV i README =====
  const num = (x, d = 2) => x == null || !isFinite(x) ? '' : (+x).toFixed(d);
  const iso = t => t ? new Date(t).toISOString().replace('.000Z', 'Z') : '';
  const csvRow = r => r.map(x => /[",;\n]/.test(String(x)) ? '"' + String(x).replace(/"/g, '""') + '"' : x).join(',');
  function summaryCsv(results, dataLabel) {
    const rows = [['dane', 'para', 'interwal', 'wariant', 'od', 'do', 'swiece', 'sygnaly', 'wyciszone_makro', 'transakcje', 'rozliczone', 'kup', 'sprzedaj', 'tp', 'sl', 'trafnosc_proc', 'przedzial_95_od', 'przedzial_95_do', 'prog_oplacalnosci_proc', 'suma_pips', 'srednio_pips', 'sredni_zysk_pips', 'srednia_strata_pips', 'profit_factor', 'max_obsuniecie_pips', 'kup_i_trzymaj_pips', 'spread_pips', 'prowizja_pips_za_transakcje', 'ocena']];
    for (const r of results) for (const v of ['A', 'B']) { const s = r[v];
      rows.push([dataLabel, r.sym, r.tf, v === 'A' ? 'bez filtra' : 'z filtrem H4', iso(r.from), iso(r.to), r.bars, r.signals, r.muted, s.all, s.n, s.buy, s.sell, s.tp, s.sl,
        num(s.hit != null ? s.hit * 100 : null, 1), num(s.lo * 100, 1), num(s.hi * 100, 1), num(s.be * 100, 1), num(s.sum, 1), num(s.avg, 2), num(s.avgWin, 1), num(s.avgLoss, 1), num(s.pf, 2), num(s.maxDD, 1), num(r.buyHoldPips, 1), num(r.spreadPips, 2), num(r.commPipsRT, 2), s.verdict.text]); }
    return csvRow(rows[0]) + '\n' + rows.slice(1).map(csvRow).join('\n') + '\n';
  }
  function tradesCsv(results, dataLabel) {
    const rows = [['dane', 'para', 'interwal', 'wariant', 'kierunek', 'wejscie_czas', 'wejscie_cena', 'sl', 'tp', 'wyjscie_czas', 'wyjscie_cena', 'wynik', 'pips_brutto', 'prowizja_pips', 'pips_netto', 'spread_pips', 'ocena', 'trend_h4']];
    for (const r of results) for (const v of ['A', 'B']) for (const t of r.trades[v])
      rows.push([dataLabel, t.sym, t.tf, v === 'A' ? 'bez filtra' : 'z filtrem H4', t.side === 'BUY' ? 'KUP' : 'SPRZEDAJ', iso(t.t), +t.entry.toPrecision(7), +t.sl.toPrecision(7), +t.tp.toPrecision(7), iso(t.exitT), +t.exit.toPrecision(7), t.res, num(t.gross, 1), num(t.comm, 2), num(t.pips, 1), num(t.spread, 2), num(t.score, 3), t.h4]);
    return rows.map(csvRow).join('\n') + '\n';
  }
  const pl = (x, d = 1) => x == null || !isFinite(x) ? '–' : (+x).toFixed(d).replace('.', ',');
  const sg = (x, d = 1) => x == null || !isFinite(x) ? '–' : (x >= 0 ? '+' : '−') + pl(Math.abs(x), d);
  function readme(results, { real, dataLabel, generated = Date.now(), version = '' } = {}) {
    const tfs = [...new Set(results.map(r => r.tf))];
    const L = [];
    L.push('# Wyniki backtestu Signal Grid FX', '');
    L.push(real ? `**Dane: prawdziwa historia cen z cTrader Open API (${dataLabel}).**` : '**Dane: SYMULACJA. To nie są prawdziwe ceny — ten plik pokazuje tylko, jak wygląda raport.**', '');
    L.push(`Wygenerowano: ${new Date(generated).toLocaleString('pl-PL')}${version ? ' · wersja aplikacji ' + version : ''}.`, '');
    L.push('## Co tu jest sprawdzane, prostymi słowami', '',
      'Aplikacja przeszła po historycznych świecach i w każdym miejscu, gdzie dałaby sygnał KUP albo SPRZEDAJ, „udawała”, że zawiera transakcję. Potem sprawdziła, czy cena najpierw doszła do celu zysku (TP), czy do granicy straty (SL).', '',
      '- Granica straty (SL) jest 1,5 raza większa niż typowy ruch ceny jednej świecy (ATR). Cel zysku (TP) jest 3 razy dalej niż SL. Jedna wygrana pokrywa więc trzy przegrane.',
      '- Liczone są koszty: spread (różnica między ceną kupna i sprzedaży) i prowizja IC Markets Raw (3 USD za stronę od 100 000 USD obrotu, chyba że cTrader podał inną stawkę dla symbolu).',
      '- Gdy w jednej świecy cena dotknęła i SL, i TP, liczymy stratę (nie wiemy, co było pierwsze, więc zakładamy gorzej).',
      '- Wokół ważnych danych makro sygnały są wyciszone. W historii mamy tylko przybliżone terminy NFP (pierwszy piątek miesiąca), więc pozostałe wydarzenia (CPI, banki centralne) nie są tu wyciszane, a na żywo są.',
      '- Wariant **bez filtra** bierze każdy sygnał. Wariant **z filtrem H4** bierze KUP tylko, gdy na świecach 4-godzinnych średnia EMA20 jest nad EMA50, a SPRZEDAJ tylko, gdy jest pod.',
      '- „Kup i trzymaj” to dla porównania: kupno pary na początku okresu i sprzedaż na końcu.', '',
      'Wyniki są w **pipsach** (najmniejsza typowa zmiana ceny pary, np. 0,0001 dla EUR/USD, 0,01 dla USD/JPY, 0,1 USD dla złota). Pipsy różnych par nie są warte tyle samo pieniędzy, więc suma dla wszystkich par to tylko orientacja.', '');
    L.push('## Najważniejsze liczby', '');
    for (const tf of tfs) {
      const R = results.filter(r => r.tf === tf);
      L.push(`### Interwał ${tf}`, '', '| Para | Wariant | Transakcje | Trafność | Próg opłacalności | Suma pips | Kup i trzymaj (pips) | Ocena |', '|---|---|---:|---:|---:|---:|---:|---|');
      for (const r of R) for (const v of ['A', 'B']) { const s = r[v];
        L.push(`| ${r.sym} | ${v === 'A' ? 'bez filtra' : 'z filtrem H4'} | ${s.n} | ${s.hit == null ? '–' : pl(s.hit * 100) + '%'} | ${pl(s.be * 100)}% | ${sg(s.sum)} | ${sg(r.buyHoldPips)} | ${s.verdict.text} |`); }
      for (const v of ['A', 'B']) { const s = combine(R, v); L.push('', `Wszystkie pary razem, ${v === 'A' ? 'bez filtra' : 'z filtrem H4'}: ${s.n} transakcji, trafność ${s.hit == null ? '–' : pl(s.hit * 100) + '%'} (95% przedział ${pl(s.lo * 100)}–${pl(s.hi * 100)}%), próg opłacalności ${pl(s.be * 100)}%, suma ${sg(s.sum)} pips, największe obsunięcie ${pl(s.maxDD)} pips. Ocena: ${s.verdict.text}.`); }
      L.push('');
    }
    L.push('## Jak to czytać', '',
      '- **Trafność** to odsetek transakcji zakończonych na TP. Przy R:R 1:3 do wyjścia na zero wystarcza około 25–30% (dokładny próg w tabeli, po kosztach).',
      '- **Przedział 95%** mówi, jak bardzo trafność może być przypadkowa. Dopiero gdy cały przedział jest nad progiem, można mówić o prawdopodobnej przewadze. Poniżej 30 rozliczonych transakcji nie oceniamy wcale.',
      '- **Największe obsunięcie** to najgłębszy spadek wyniku od szczytu: tyle trzeba było przetrzymać po drodze.',
      '- Wynik z przeszłości nie mówi, co będzie dalej. To test reguł, a nie obietnica zysku i nie porada inwestycyjna.', '');
    L.push('## Pliki', '', '- `wyniki.csv`: jeden wiersz na parę, interwał i wariant (wszystkie liczby z tabel).', '- `transakcje.csv`: każda próbna transakcja z ceną wejścia, SL, TP, wyjściem i wynikiem w pipsach.', '- `README.md`: ten opis.', '');
    return L.join('\n');
  }

  // ===== dane symulowane (bez sieci): błądzenie losowe z reżimami trendu — tylko do testów i podglądu raportu =====
  function synthBars(sym, tf, from, to, seed = 1) {
    let s = seed >>> 0 || 1; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const g = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const P = FX.pair(sym), dur = FX.TF_MIN[tf] * 60e3, vol = P.vol * Math.sqrt(FX.TF_MIN[tf] / 15) * 0.9;
    const out = []; let px = P.seed, drift = 0;
    for (let t = Math.floor(from / dur) * dur; t < to; t += dur) {
      if (!MARKET.isOpen('EUR/USD', t)) continue;
      if (rnd() < 0.01) drift = g() * vol * 0.12;
      const o = px, c = o + drift + g() * vol, h = Math.max(o, c) + Math.abs(g()) * vol * 0.5, l = Math.min(o, c) - Math.abs(g()) * vol * 0.5;
      out.push({ t, o, h, l, c }); px = c;
    }
    return out;
  }

  const BT = { run, stats, combine, summaryCsv, tradesCsv, readme, synthBars };
  if (typeof module !== 'undefined' && module.exports) module.exports = BT; else root.BT = BT;
})(typeof window !== 'undefined' ? window : globalThis);
