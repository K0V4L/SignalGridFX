/* ===== SL / TP otwartej pozycji przesuwane ręcznie (przeciąganie linii na wykresie) =====
   Te same reguły w panelu wykresu (podgląd w trakcie przeciągania) i w procesie głównym (przed wysłaniem do cTradera).
   Pozycja KUP zamyka się po cenie bid: SL musi być poniżej bid, TP powyżej. SPRZEDAJ zamyka się po ask: SL powyżej ask, TP poniżej.
   Zapas od ceny: co najmniej 0,2 pipsa (jak trailing stop), żeby zlecenie nie wykonało się od razu albo nie zostało odrzucone. */
(function (root) {
  const GAP_PIPS = 0.2;
  const round = (x, digits) => x == null || !isFinite(x) ? null : +(+x).toFixed(digits);
  // odległość ceny px od wejścia w pipsach, dodatnia = w stronę zysku
  const pips = (side, entry, px, pip) => !(pip > 0) || px == null || entry == null ? null : (px - entry) * (side === 'BUY' ? 1 : -1) / pip;
  // null = poziom dozwolony, inaczej opis po polsku
  function check({ side, kind, price, bid, ask, pip }) {
    if (!(price > 0)) return 'zła cena';
    if (!(bid > 0 && ask > 0)) return 'brak bieżącej ceny';
    const g = GAP_PIPS * (pip > 0 ? pip : 0), buy = side === 'BUY', px = buy ? bid : ask, nm = buy ? 'bid' : 'ask';
    if (kind === 'sl') return buy ? (price < px - g ? null : `SL musi być poniżej ceny ${nm}`) : (price > px + g ? null : `SL musi być powyżej ceny ${nm}`);
    if (kind === 'tp') return buy ? (price > px + g ? null : `TP musi być powyżej ceny ${nm}`) : (price < px - g ? null : `TP musi być poniżej ceny ${nm}`);
    return 'nieznany poziom';
  }
  const SLTP = { GAP_PIPS, round, pips, check };
  if (typeof module !== 'undefined' && module.exports) module.exports = SLTP; else root.SLTP = SLTP;
})(typeof window !== 'undefined' ? window : globalThis);
