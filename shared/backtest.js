/* ===== BACKTEST: te same sygnały co na żywo, na historii świec, z kosztami =====
   Dla każdej pary i interwału (M15, H1, H4):
   - sygnał sprawdzany na zamknięciu świecy (ta sama funkcja FX.series co na żywo), próg ±0,38,
   - wejście po cenie otwarcia następnej świecy: KUP po ask (bid + spread), SPRZEDAJ po bid,
   - SL = 1,5 × ATR(14), TP = 3 × SL; gdy jedna świeca dotknęła SL i TP, liczony jest SL (ostrożnie),
   - koszty: spread (wbudowany w cenę wejścia/wyjścia) + prowizja IC Markets Raw za wejście i wyjście,
   - sygnały wyciszone wokół danych makro i najwyżej jedna otwarta pozycja na parę,
   - dwa warianty: „bez filtra” i „z filtrem H4” (EMA20/EMA50 na świecach H4), obie strony KUP i SPRZEDAJ,
   - porównanie z „kup i trzymaj” w tym samym okresie,
   - każdy wariant liczony też z trailing stopem (shared/trailing.js: break-even po 1 × SL, potem 1,5 × ATR za ceną),
     żeby porównać wyniki z trailingiem i bez niego na tych samych sygnałach (warianty AT i BT).
   Strategia do wyboru (shared/strategies.js): domyślnie „Swing H4”, do tego scalping M5 i poranne wybicie sesji londyńskiej.
   Strategie z wyjściem po czasie zamykają pozycję na zamknięciu świecy, w której minął czas (KUP po bid, SPRZEDAJ po ask) — wynik „CZAS”.
   Sygnał jest pomijany, gdy spread + prowizja przekraczają dozwolony udział w SL strategii (koszt_za_duzy).
   Wynik w pipsach.
*/
(function (root) {
  const FX = typeof module !== 'undefined' && module.exports ? require('./fx.js') : root.FX;
  const MARKET = typeof module !== 'undefined' && module.exports ? require('./market.js') : root.MARKET;
  const STRAT = typeof module !== 'undefined' && module.exports ? require('./strategies.js') : root.STRAT;
  const TRAIL = typeof module !== 'undefined' && module.exports ? require('./trailing.js') : root.TRAIL;
  // warianty: A bez filtra, B z filtrem H4; AT i BT to samo z trailing stopem
  const VARS = ['A', 'B', 'AT', 'BT'];
  const VLABEL = { A: 'bez filtra', B: 'z filtrem H4', AT: 'bez filtra + trailing', BT: 'z filtrem H4 + trailing' };
  const VSHORT = { A: 'bez filtra', B: 'filtr H4', AT: 'bez filtra + trailing', BT: 'filtr H4 + trailing' };

  // indeks ostatniej zamkniętej świecy H4 przed chwilą t (wyszukiwanie binarne)
  function lastClosed(h4, t) { const dur = FX.TF_MIN.H4 * 60e3; let lo = 0, hi = h4.length - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (h4[m].t + dur <= t) { ans = m; lo = m + 1; } else hi = m - 1; } return ans; }

  function run({ sym, tf, bars, h4 = [], spreadPips, cost = {}, events = [], from = null, strat = STRAT.DEFAULT, trail = TRAIL.DEF }) {
    const P = FX.pair(sym), pip = cost.pip || P.pip, dur = FX.TF_MIN[tf] * 60e3;
    const sp = (spreadPips != null ? spreadPips : P.spread) * pip;
    const sigAt = STRAT.prepare(strat, bars, tf, { h4, sym }), SD = STRAT.get(strat);
    // Scalping M1: macierz wyjścia na każdej zamkniętej świecy (≥ 75 całość, 50–74 połowa + stop na wejście)
    const sxE = SD.id === 'sx' ? STRAT.sxExits(bars, tf, { sym }) : null;
    // Daytrading: macierz wyjścia na zamkniętej świecy M15 i TP1 (1,5R → połowa + stop na wejście); wyjście po czasie = min(6 h, 16:55 NY)
    const dtE = SD.id === 'dt' ? STRAT.dtExits(bars, tf, { sym, h4 }) : null;
    const hc = h4.map(b => b.c), he20 = FX.ema(hc, 20), he50 = FX.ema(hc, 50);
    const h4state = t => { const k = lastClosed(h4, t); return k >= 59 ? { up: he20[k] > he50[k] } : null; };
    const tc = TRAIL.cfg(trail), variants = {};
    for (const k of VARS) variants[k] = { trades: [], open: null, lastSig: -Infinity, trail: k.endsWith('T') };
    let signals = 0, muted = 0, costly = 0, start = -1;
    const commPips = px => FX.commissionPips(sym, px, cost);

    function settle(v, i) { // sprawdź otwartą pozycję na świecy i
      const o = v.open, b = bars[i]; if (!o || i < o.i0) return;
      let res = null, px = null;
      const T = o.T, stop = T ? T.stop : o.sl, slRes = T ? TRAIL.result(T) : 'SL'; // stop z poprzednich świec
      if (o.side === 'BUY') { if (b.l <= stop) { res = slRes; px = stop; } else if (b.h >= o.tp) { res = 'TP'; px = o.tp; } }
      else { if (b.h + sp >= stop) { res = slRes; px = stop; } else if (b.l + sp <= o.tp) { res = 'TP'; px = o.tp; } }
      if (!res && o.sx && o.sx.lastI !== i) { const e = sxE(i); o.sx.lastI = i;
        if (e) { STRAT.sxTrack(o.sx, o.side, e); const X = STRAT.sxExit(e, o.side, o.sx), pc = o.side === 'BUY' ? b.c : b.c + sp;
          if (X.act === 'close') { res = 'WYJŚCIE'; px = pc; }
          else if (X.act === 'half' && o.sx.half == null) { o.sx.half = pc; if ((o.side === 'BUY' ? 1 : -1) * (o.entry - o.sl) > 0) o.sl = o.entry; } } }
      if (!res && o.dt) { const d = o.side === 'BUY' ? 1 : -1;
        if (o.dt.half == null && o.dt.tp1 != null && (d > 0 ? b.h >= o.dt.tp1 : b.l + sp <= o.dt.tp1)) { o.dt.half = o.dt.tp1; if (d * (o.entry - o.sl) > 0) o.sl = o.entry; }
        if (o.dt.lastI !== i) { const e = dtE(i); o.dt.lastI = i;
          if (e) { STRAT.sxTrack(o.dt, o.side, e); const X = STRAT.dtExit(e, o.side, o.dt), pc = o.side === 'BUY' ? b.c : b.c + sp;
            if (X.act === 'close') { res = 'WYJŚCIE'; px = pc; }
            else if (X.act === 'half' && o.dt.half == null) { o.dt.half = pc; if (d * (o.entry - o.sl) > 0) o.sl = o.entry; } } } }
      if (!res && o.exp != null && b.t + dur >= o.exp) { res = 'CZAS'; px = o.side === 'BUY' ? b.c : b.c + sp; } // wyjście po czasie na zamknięciu świecy
      if (res) close(v, res, px, b.t + dur);
      else if (T) TRAIL.update(T, o.side === 'BUY' ? b.h : b.l + sp, tc); // stop przesuwany dopiero po świecy (ostrożnie)
    }
    function close(v, res, px, t) {
      const o = v.open, d = o.side === 'BUY' ? 1 : -1, c = commPips(o.entry);
      let gross = (px - o.entry) * d / pip;
      if (o.sx && o.sx.half != null) gross = 0.5 * (o.sx.half - o.entry) * d / pip + 0.5 * gross; // połowa zamknięta wcześniej
      if (o.dt && o.dt.half != null) gross = 0.5 * (o.dt.half - o.entry) * d / pip + 0.5 * gross;
      v.trades.push({ strat, sym, tf, side: o.side, t: o.t, entry: o.entry, sl: o.sl, tp: o.tp, exitT: t, exit: px, res, gross, comm: c, pips: gross - c, spread: sp / pip, score: o.score, h4: o.h4,
        trail: !!o.T, stop: o.T ? o.T.stop : o.sl, be: o.T ? o.T.be : false });
      v.open = null;
    }

    for (let i = 0; i < bars.length; i++) {
      for (const k in variants) settle(variants[k], i);
      if (i < 60 || i >= bars.length - 1) continue;
      if (from != null && bars[i].t < from) continue;
      if (start < 0) start = i;
      const s = sigAt(i); if (!s) continue;
      const tClose = bars[i].t + dur, side = s.side;
      signals++;
      if (MARKET.mutedBy(sym, tClose, events, FX.CFG.muteBeforeMin, FX.CFG.muteAfterMin)) { muted++; continue; }
      const tr = h4state(tClose), nb = bars[i + 1];
      if (nb.t - tClose > 3 * dur) continue;                   // przerwa w danych (weekend, luka) — bez wejścia „po luce”
      if (!STRAT.costOk(strat, s.slDist / pip, sp / pip + commPips(nb.o)) || (SD.maxSpread != null && sp / pip > SD.maxSpread + 1e-9)) { costly++; continue; }
      const entry = side === 'BUY' ? nb.o + sp : nb.o, d = side === 'BUY' ? 1 : -1, L = { sl: entry - d * s.slDist, tp: entry + d * s.tpDist };
      for (const k in variants) {
        const v = variants[k]; if (v.open) continue;
        if ((tClose - v.lastSig) / 1000 < FX.CFG.cooldownSec) continue;
        if (k[0] === 'B' && !STRAT.h4Pass(strat, side, tr)) continue;
        if (v.trail && (!tc.on || SD.noTrail)) continue;
        v.lastSig = tClose;
        v.open = { side, t: nb.t, i0: i + 1, entry, sl: L.sl, tp: L.tp, exp: s.exp, score: s.score, h4: tr ? (tr.up ? 'wzrost' : 'spadek') : 'brak',
          T: v.trail ? TRAIL.init({ side, entry, sl: L.sl, atr: s.atr }) : null, sx: sxE ? { bars: 0, stale: 0, best: entry, half: null, lastI: -1 } : null,
          dt: dtE ? { bars: 0, stale: 0, best: entry, half: null, lastI: i, mr: !!(s.dt && s.dt.mr), tp1: s.dt && s.dt.tp1R ? entry + d * s.dt.tp1R * s.slDist : null } : null };
        settle(v, i + 1); // świeca wejścia też może dotknąć SL/TP
      }
    }
    const last = bars[bars.length - 1];
    for (const k in variants) if (variants[k].open) close(variants[k], 'KONIEC', variants[k].open.side === 'BUY' ? last.c : last.c + sp, last.t + dur);
    // kup i trzymaj: kupno po ask na początku okresu, sprzedaż po bid na końcu, z prowizją
    const b0 = bars[Math.max(0, start)], bh = b0 ? (last.c - (b0.o + sp)) / pip - commPips(b0.o) : 0;
    return { strat, sym, tf, from: b0 ? b0.t : null, to: last ? last.t + dur : null, bars: bars.length, signals, muted, costly, spreadPips: sp / pip,
      commPipsRT: b0 ? commPips(b0.o) : null, buyHoldPips: bh, trail: tc,
      ...Object.fromEntries(VARS.map(k => [k, stats(variants[k].trades)])), trades: Object.fromEntries(VARS.map(k => [k, variants[k].trades])) };
  }

  // warianty obecne w wyniku (bez trailingu, gdy był wyłączony)
  const varsOf = r => VARS.filter(k => k.length === 1 || (r.trail && r.trail.on));

  function stats(tr) {
    const done = tr.filter(t => t.res !== 'KONIEC'), n = done.length, win = done.filter(t => t.pips > 0), loss = done.filter(t => t.pips <= 0);
    // trafność = odsetek transakcji z zyskiem po kosztach (TP; przy wyjściu po czasie także „CZAS” na plusie)
    const sum = tr.reduce((s, t) => s + t.pips, 0), gw = win.reduce((s, t) => s + t.pips, 0), gl = -loss.reduce((s, t) => s + t.pips, 0);
    let eq = 0, peak = 0, dd = 0; for (const t of tr) { eq += t.pips; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); }
    const tp = done.filter(t => t.res === 'TP').length, sl = done.filter(t => t.res === 'SL').length, time = done.filter(t => t.res === 'CZAS').length, ts = done.filter(t => t.res === 'TS').length;
    const w = win.length, [lo, hi] = FX.wilson(w, n);
    const avgWin = w ? gw / w : null, avgLoss = loss.length ? gl / loss.length : null;
    // próg opłacalności z rzeczywistych średnich (gdy brak — teoretyczny z R:R strategii, np. 1:3 → 25%)
    const rr = tr.length ? STRAT.get(tr[0].strat).rr : FX.CFG.rr;
    const be = avgWin != null && avgLoss != null && avgWin + avgLoss > 0 ? FX.breakeven(avgWin, avgLoss) : 1 / (1 + rr);
    const s = { n, all: tr.length, tp, sl, time, ts, wins: w, buy: tr.filter(t => t.side === 'BUY').length, sell: tr.filter(t => t.side === 'SELL').length,
      hit: n ? w / n : null, lo, hi, sum, avg: tr.length ? sum / tr.length : null, avgWin, avgLoss, pf: gl > 0 ? gw / gl : null, maxDD: dd, be };
    s.verdict = FX.edgeVerdict(s, be);
    return s;
  }

  // zsumowanie wielu par (ten sam interwał i wariant)
  // wiersze dla panelu: strategia × interwał × wariant, wszystkie pary razem
  function summaryRows(results) {
    const rows = [];
    for (const st of STRAT.LIST) for (const tf of st.btTfs) { const R = results.filter(r => (r.strat || STRAT.DEFAULT) === st.id && r.tf === tf); if (!R.length) continue;
      for (const v of varsOf(R[0])) { const s = combine(R, v); rows.push({ strat: st.id, tf, v, n: s.n, hit: s.hit, be: s.be, sum: s.sum, dd: s.maxDD, bh: R.reduce((x, r) => x + r.buyHoldPips, 0), costly: R.reduce((x, r) => x + (r.costly || 0), 0), ts: s.ts, trail: v.length > 1, verdict: s.verdict }); } }
    return rows;
  }
  function combine(results, v) { const all = []; for (const r of results) all.push(...r.trades[v]); all.sort((a, b) => a.exitT - b.exitT); return stats(all); }

  // ===== CSV i README =====
  const num = (x, d = 2) => x == null || !isFinite(x) ? '' : (+x).toFixed(d);
  const iso = t => t ? new Date(t).toISOString().replace('.000Z', 'Z') : '';
  const csvRow = r => r.map(x => /[",;\n]/.test(String(x)) ? '"' + String(x).replace(/"/g, '""') + '"' : x).join(',');
  function summaryCsv(results, dataLabel) {
    const rows = [['dane', 'strategia', 'para', 'interwal', 'wariant', 'od', 'do', 'swiece', 'sygnaly', 'wyciszone_makro', 'pominiete_koszt', 'transakcje', 'rozliczone', 'kup', 'sprzedaj', 'tp', 'sl', 'wyjscie_po_czasie', 'trailing_stop', 'trafnosc_proc', 'przedzial_95_od', 'przedzial_95_do', 'prog_oplacalnosci_proc', 'suma_pips', 'srednio_pips', 'sredni_zysk_pips', 'srednia_strata_pips', 'profit_factor', 'max_obsuniecie_pips', 'kup_i_trzymaj_pips', 'spread_pips', 'prowizja_pips_za_transakcje', 'ocena']];
    for (const r of results) for (const v of varsOf(r)) { const s = r[v];
      rows.push([dataLabel, STRAT.get(r.strat).short, r.sym, r.tf, VLABEL[v], iso(r.from), iso(r.to), r.bars, r.signals, r.muted, r.costly || 0, s.all, s.n, s.buy, s.sell, s.tp, s.sl, s.time, s.ts,
        num(s.hit != null ? s.hit * 100 : null, 1), num(s.lo * 100, 1), num(s.hi * 100, 1), num(s.be * 100, 1), num(s.sum, 1), num(s.avg, 2), num(s.avgWin, 1), num(s.avgLoss, 1), num(s.pf, 2), num(s.maxDD, 1), num(r.buyHoldPips, 1), num(r.spreadPips, 2), num(r.commPipsRT, 2), s.verdict.text]); }
    return csvRow(rows[0]) + '\n' + rows.slice(1).map(csvRow).join('\n') + '\n';
  }
  function tradesCsv(results, dataLabel) {
    const rows = [['dane', 'strategia', 'para', 'interwal', 'wariant', 'kierunek', 'wejscie_czas', 'wejscie_cena', 'sl', 'tp', 'wyjscie_czas', 'wyjscie_cena', 'wynik', 'pips_brutto', 'prowizja_pips', 'pips_netto', 'spread_pips', 'ocena', 'trend_h4', 'trailing', 'stop_koncowy']];
    for (const r of results) for (const v of varsOf(r)) for (const t of r.trades[v])
      rows.push([dataLabel, STRAT.get(t.strat).short, t.sym, t.tf, VLABEL[v], t.side === 'BUY' ? 'KUP' : 'SPRZEDAJ', iso(t.t), +t.entry.toPrecision(7), +t.sl.toPrecision(7), +t.tp.toPrecision(7), iso(t.exitT), +t.exit.toPrecision(7), t.res, num(t.gross, 1), num(t.comm, 2), num(t.pips, 1), num(t.spread, 2), num(t.score, 3), t.h4, t.trail ? (t.be ? 'przesunięty' : 'nieruszony') : '', t.trail ? +t.stop.toPrecision(7) : '']);
    return rows.map(csvRow).join('\n') + '\n';
  }
  const pl = (x, d = 1) => x == null || !isFinite(x) ? '–' : (+x).toFixed(d).replace('.', ',');
  const sg = (x, d = 1) => x == null || !isFinite(x) ? '–' : (x >= 0 ? '+' : '−') + pl(Math.abs(x), d);
  function readme(results, { real, dataLabel, generated = Date.now(), version = '' } = {}) {
    const strats = [...new Set(results.map(r => r.strat || STRAT.DEFAULT))];
    const L = [];
    L.push('# Wyniki backtestu Signal Grid FX', '');
    L.push(real ? `**Dane: prawdziwa historia cen z cTrader Open API (${dataLabel}).**` : '**Dane: SYMULACJA. To nie są prawdziwe ceny — ten plik pokazuje tylko, jak wygląda raport.**', '');
    L.push(`Wygenerowano: ${new Date(generated).toLocaleString('pl-PL')}${version ? ' · wersja aplikacji ' + version : ''}.`, '');
    L.push('## Co tu jest sprawdzane, prostymi słowami', '',
      'Aplikacja przeszła po historycznych świecach i w każdym miejscu, gdzie dałaby sygnał KUP albo SPRZEDAJ, „udawała”, że zawiera transakcję. Potem sprawdziła, czy cena najpierw doszła do celu zysku (TP), czy do granicy straty (SL). Przy strategiach z limitem czasu pozycja, która do tego czasu nie dotknęła ani TP, ani SL, jest zamykana po cenie rynkowej (wynik „CZAS”).', '',
      'Sprawdzane strategie:', '', ...strats.map(id => `- **${STRAT.get(id).name}**: ${STRAT.get(id).desc}`), '',
      '- Liczone są koszty: spread (różnica między ceną kupna i sprzedaży) i prowizja IC Markets Raw (3 USD za stronę od 100 000 USD obrotu, chyba że cTrader podał inną stawkę dla symbolu).',
      '- Gdy w jednej świecy cena dotknęła i SL, i TP, liczymy stratę (nie wiemy, co było pierwsze, więc zakładamy gorzej).',
      '- Wokół ważnych danych makro sygnały są wyciszone. W historii mamy tylko przybliżone terminy NFP (pierwszy piątek miesiąca), więc pozostałe wydarzenia (CPI, banki centralne) nie są tu wyciszane, a na żywo są.',
      '- Wariant **bez filtra** bierze każdy sygnał. Wariant **z filtrem H4** bierze KUP tylko, gdy na świecach 4-godzinnych średnia EMA20 jest nad EMA50, a SPRZEDAJ tylko, gdy jest pod.',
      '- „Kup i trzymaj” to dla porównania: kupno pary na początku okresu i sprzedaż na końcu.', '',
      ...(results[0] && results[0].trail && results[0].trail.on ? [`- Warianty **+ trailing** to te same sygnały z trailing stopem: gdy pozycja zarobi ${pl(results[0].trail.beR, 1)} × SL, stop idzie na cenę wejścia (break-even), a potem ${pl(results[0].trail.atrK, 1)} × ATR za najlepszą ceną i nigdy się nie cofa. TP zostaje. Wyjście na przesuniętym stopie ma wynik „TS” (kolumna \`trailing_stop\`). Na świecach nie wiemy, czy szczyt był przed dołkiem, więc stop przesuwamy dopiero po zamknięciu świecy (ostrożnie). Trailing chroni część zysku, ale też ucina ruchy, które doszłyby do TP — porównaj sumę pipsów obu wersji.`, ''] : []),
      '- Przy scalpingu i wybiciu SL jest mały, więc spread i prowizja zjadają dużą część każdego ruchu. Sygnał, przy którym koszt przekracza ustalony udział w SL, jest pomijany (kolumna `pominiete_koszt` w `wyniki.csv`). Spread w backteście jest stały (mediana zmierzona na żywo albo typowa), a w rzeczywistości bywa szerszy, zwłaszcza rano i przy danych, więc wynik scalpingu jest raczej zawyżony niż zaniżony.', '',
      'Wyniki są w **pipsach** (najmniejsza typowa zmiana ceny pary, np. 0,0001 dla EUR/USD, 0,01 dla USD/JPY, 0,1 USD dla złota). Pipsy różnych par nie są warte tyle samo pieniędzy, więc suma dla wszystkich par to tylko orientacja.', '');
    L.push('## Najważniejsze liczby', '');
    for (const id of strats) for (const tf of [...new Set(results.filter(r => (r.strat || STRAT.DEFAULT) === id).map(r => r.tf))]) {
      const R = results.filter(r => (r.strat || STRAT.DEFAULT) === id && r.tf === tf);
      L.push(`### ${STRAT.get(id).name} · interwał ${tf}`, '', '| Para | Wariant | Transakcje | Trafność | Próg opłacalności | Suma pips | Kup i trzymaj (pips) | Ocena |', '|---|---|---:|---:|---:|---:|---:|---|');
      for (const r of R) for (const v of varsOf(r)) { const s = r[v];
        L.push(`| ${r.sym} | ${VLABEL[v]} | ${s.n} | ${s.hit == null ? '–' : pl(s.hit * 100) + '%'} | ${pl(s.be * 100)}% | ${sg(s.sum)} | ${sg(r.buyHoldPips)} | ${s.verdict.text} |`); }
      for (const v of varsOf(R[0])) { const s = combine(R, v); L.push('', `Wszystkie pary razem, ${VLABEL[v]}: ${s.n} transakcji, trafność ${s.hit == null ? '–' : pl(s.hit * 100) + '%'} (95% przedział ${pl(s.lo * 100)}–${pl(s.hi * 100)}%), próg opłacalności ${pl(s.be * 100)}%, suma ${sg(s.sum)} pips, największe obsunięcie ${pl(s.maxDD)} pips. Ocena: ${s.verdict.text}.`); }
      L.push('');
    }
    L.push('## Jak to czytać', '',
      '- **Trafność** to odsetek transakcji zakończonych na plusie po kosztach. Próg opłacalności zależy od strategii: przy R:R 1:3 (Swing H4) około 25–30%, przy 1:2 (wybicie) około 35–40%, przy 1:1,5 (scalping) około 40–45%, po kosztach jeszcze wyżej (dokładny próg w tabeli).',
      '- **Przedział 95%** mówi, jak bardzo trafność może być przypadkowa. Dopiero gdy cały przedział jest nad progiem, można mówić o prawdopodobnej przewadze. Poniżej 30 rozliczonych transakcji nie oceniamy wcale.',
      '- **Największe obsunięcie** to najgłębszy spadek wyniku od szczytu: tyle trzeba było przetrzymać po drodze.',
      '- Wynik z przeszłości nie mówi, co będzie dalej. To test reguł, a nie obietnica zysku i nie porada inwestycyjna.', '');
    L.push('## Pliki', '', '- `wyniki.csv`: jeden wiersz na strategię, parę, interwał i wariant (wszystkie liczby z tabel).', '- `transakcje.csv`: każda próbna transakcja z ceną wejścia, SL, TP, wyjściem i wynikiem w pipsach.', '- `README.md`: ten opis.', '');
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

  const BT = { VARS, VLABEL, VSHORT, varsOf, run, stats, combine, summaryRows, summaryCsv, tradesCsv, readme, synthBars };
  if (typeof module !== 'undefined' && module.exports) module.exports = BT; else root.BT = BT;
})(typeof window !== 'undefined' ? window : globalThis);
