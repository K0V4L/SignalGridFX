/* ===== TRAILING STOP: stop loss, który idzie za ceną, ale nigdy nie cofa się w stronę straty =====
   Reguła (ta sama na żywo, w dzienniku próbnych transakcji i w backteście):
   1) Break-even: gdy pozycja zarobi co najmniej beR × początkowy SL (domyślnie 1 × SL), stop przesuwa się na cenę wejścia.
   2) Potem stop idzie atrK × ATR za najlepszą ceną od wejścia (domyślnie 1,5 × ATR). ATR to ATR(14) z chwili sygnału
      (stała odległość, żeby wynik dało się odtworzyć ze świec M1 po przerwie i w backteście).
   3) Stop przesuwa się tylko w stronę zysku. TP zostaje bez zmian.
   Ceny: KUP liczony na bid (najlepsza cena = najwyższy bid), SPRZEDAJ na ask (najlepsza = najniższy ask).
   Wyjście na przesuniętym stopie ma wynik „TS” (trailing stop); gdy stop nie zdążył się ruszyć, to zwykły „SL”.
   Na świecach (backtest, rozliczenie po przerwie) kolejność jest ostrożna: najpierw sprawdzamy stop z poprzednich świec,
   potem TP, a dopiero na końcu przesuwamy stop o szczyt tej świecy (nie wiemy, czy szczyt był przed dołkiem).
*/
(function (root) {
  const DEF = { on: true, beR: 1, atrK: 1.5 };
  const CAP = { beR: [0.3, 5], atrK: [0.5, 5] };

  function cfg(c = {}) {
    const o = { ...DEF };
    if (c.on != null) o.on = !!c.on;
    for (const k of Object.keys(CAP)) { const v = Number(c[k]); if (c[k] != null && isFinite(v)) o[k] = Math.min(CAP[k][1], Math.max(CAP[k][0], v)); }
    return o;
  }
  // stan trailingu jednej pozycji
  function init({ side, entry, sl, atr }) {
    return { side, entry, sl0: Math.abs(entry - sl), atr: atr > 0 ? atr : 0, stop: sl, best: entry, be: false };
  }
  // px: korzystna cena (KUP: bid albo szczyt świecy, SPRZEDAJ: ask albo dołek świecy). Zwraca true, gdy stop się przesunął.
  function update(T, px, c = DEF) {
    if (!(px > 0) || !(T.sl0 > 0)) return false;
    const d = T.side === 'BUY' ? 1 : -1;
    if ((px - T.best) * d > 0) T.best = px;
    if (!T.be && (T.best - T.entry) * d >= c.beR * T.sl0 - 1e-12) T.be = true;
    if (!T.be) return false;
    let cand = T.entry;                                           // break-even
    if (T.atr > 0) { const tr = T.best - d * c.atrK * T.atr; if ((tr - cand) * d > 0) cand = tr; } // za ceną, gdy dalej niż wejście
    if ((cand - T.stop) * d > 1e-12) { T.stop = cand; return true; }
    return false;
  }
  // px: niekorzystna cena (KUP: bid albo dołek, SPRZEDAJ: ask albo szczyt)
  const hit = (T, px) => T.side === 'BUY' ? px <= T.stop : px >= T.stop;
  const moved = T => T.be;
  const result = T => T.be ? 'TS' : 'SL';

  const TRAIL = { DEF, CAP, cfg, init, update, hit, moved, result };
  if (typeof module !== 'undefined' && module.exports) module.exports = TRAIL; else root.TRAIL = TRAIL;
})(typeof window !== 'undefined' ? window : globalThis);
