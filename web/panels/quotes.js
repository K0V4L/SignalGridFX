/* Panel: Kwotowania — 8 par: bid / ask, spread w pipsach, zmiana od otwarcia dnia, ocena −1…+1, trend H4, stan.
   Stan (prośba użytkownika 16.12.2026): werdykt sieci decyzyjnej w profilu aktywnej strategii (VERD.by, liczony co sekundę):
   decyzja (ALERT / OBSERWUJ / POMIŃ / BLOKADA), kierunek i werdykt 0–100; w Price Action przy ALERCIE także setup A+ albo B.
   Pierwszeństwo mają: rynek zamknięty i wyciszenie przed danymi makro. Wcześniej był tu podgląd oceny Swing H4 z M15 (próg ±0,38).
   Przycisk KUP / SPRZEDAJ (ALERT i OBSERWUJ, prośba użytkownika 16.12.2026): otwiera pozycję z SL/TP wg profilu aktywnej strategii
   (VERD.manual → fx.cmd('manual-trade'); w aplikacji zawsze okienko potwierdzenia z wielkością pozycji). Gdy na parze jest
   pozycja w przeciwną stronę, przycisk „zamknij …” tylko ją zamyka (fx.cmd('close-position'), też z potwierdzeniem) — nowej nie otwiera.
   Kliknięcie wiersza wybiera parę dla wykresu i panelu oceny. */
{
  let root, rows = {}, last = 0;
  UI.css('qt-css', `
.qt{position:absolute;inset:0;overflow:auto;font:11.5px/1.3 var(--mono);scrollbar-width:thin}
.qt table{width:100%;border-collapse:collapse}
.qt th{position:sticky;top:0;background:#0c1019;color:var(--dim);font-weight:400;text-align:right;padding:6px 8px;font-size:10.5px;z-index:1}
.qt th:first-child,.qt td:first-child{text-align:left}
.qt td{padding:6px 8px;border-top:1px solid #141b29;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.qt tr{cursor:pointer}.qt tr:hover td{background:#ffffff06}.qt tr.f td{background:#8f7bff14}
.qt .sym{font-weight:700;display:flex;gap:6px;align-items:center}.qt .sym i{width:7px;height:7px;border-radius:50%}
.qt .bar{display:inline-block;width:58px;height:8px;border-radius:4px;background:#141b29;position:relative;vertical-align:middle}
.qt .bar b{position:absolute;top:0;bottom:0;border-radius:4px}.qt .bar s{position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#3a4660}
.qt .qb{font:inherit;font-size:10.5px;padding:2px 7px;border-radius:5px;border:1px solid currentColor;background:transparent;cursor:pointer;color:inherit}.qt .qb:hover{background:#ffffff10}.qt .qb:disabled{opacity:.5;cursor:default}.qt .qb.x{color:var(--warn)}
.qt .u{color:var(--buy)}.qt .d{color:var(--sell)}.qt .w{color:var(--warn)}.qt .m{color:var(--dim)}`);
  // werdykt sieci decyzyjnej aktywnej strategii
  function netState(sym) {
    const o = typeof VERD !== 'undefined' && VERD.by ? VERD.by[sym] : null;
    if (!o || !o.agents) return ['<span class="m">czeka</span>', ''];
    const up = o.dir > 0, side = up ? '▲ KUP' : '▼ SPRZ.', dec = o.decision, tip = UI.esc(`Sieć decyzyjna · ${VERD.profile().name}: ${dec} ${o.verdict} · ${up ? 'KUP' : 'SPRZEDAJ'} — ${o.reason || ''}`);
    const pos = posOf(sym), want = up ? 'BUY' : 'SELL', pl = s => s === 'BUY' ? 'KUP' : 'SPRZEDAJ';
    const btn = (cls, txt, t) => `<button class="qb ${cls}" data-sym="${sym}" title="${t}"${busy[sym] ? ' disabled' : ''}>${txt}</button>`;
    let act = '';
    if (dec === 'ALERT' || dec === 'OBSERWUJ') {
      if (pos && pos.side !== want) act = btn('x', `✕ zamknij ${pl(pos.side)}`, UI.esc(`Sieć wskazuje ${pl(want)}: kliknięcie zamknie pozycję ${pl(pos.side)} na ${sym} (bez otwierania nowej).`));
      else if (pos) act = `<span class="m" title="${tip}">pozycja ${pl(pos.side)}</span>`;
      else act = btn(up ? 'u' : 'd', `${up ? '▲ KUP' : '▼ SPRZEDAJ'}`, UI.esc(`Kliknij, aby otworzyć ${pl(want)} ${sym} z SL/TP wg strategii (z potwierdzeniem).`));
    }
    if (dec === 'ALERT') return [`<span class="${up ? 'u' : 'd'}" title="${tip}"><b>ALERT</b> ${o.verdict}${o.grade ? ' ' + o.grade : ''}</span> `, act];
    if (dec === 'OBSERWUJ') return [`<span class="w" title="${tip}">obserwuj ${o.verdict}</span> `, act];
    if (dec === 'BLOKADA') return [`<span class="w" title="${tip}">blokada</span>`, ''];
    return [`<span class="m" title="${tip}">pomiń ${o.verdict}</span>`, ''];
  }
  const busy = {};
  const posOf = sym => ((SIM.W && SIM.W.connected && SIM.W.positions) || []).find(p => p.sym === sym) || null;
  async function act(sym) {
    const say = (k, t) => window.SG_UPD ? SG_UPD(k, t, k === 'err' ? 10000 : 6000) : alert(t);
    if (!window.fx) return say('err', 'Zlecenia z Kwotowań działają tylko w aplikacji macOS po zalogowaniu do cTradera.');
    if (SIM.mode !== 'live') return say('err', 'Teraz działa symulacja — zlecenia tylko na prawdziwych cenach z cTradera.');
    const o = VERD.by[sym]; if (!o) return;
    const want = o.dir > 0 ? 'BUY' : 'SELL', pos = posOf(sym);
    busy[sym] = true; render();
    try {
      if (pos && pos.side !== want) { await window.fx.cmd('close-position', { id: pos.id }); return; } // przeciwna pozycja: tylko zamknięcie
      if (pos) return say('err', `${sym}: pozycja ${pos.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} już otwarta.`);
      const m = VERD.manual(sym); if (m.error) return say('err', m.error);
      const r = await window.fx.cmd('manual-trade', m.sig) || {};
      if (r.ok) say('ok', `${sym}: ${want === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${r.pos ? r.pos.units + ' jedn. @ ' + r.pos.price + ' · SL ' + r.pos.sl + ' · TP ' + r.pos.tp : ''}`);
      else say('err', `${sym}: zlecenie nie zostało złożone — ${r.skip || r.error || 'brak odpowiedzi'}${r.skip === 'handel wyłączony' ? ' (włącz: menu Handel → Handel włączony)' : ''}`);
    } catch (e) { say('err', `${sym}: ${e && e.message || e}`); }
    finally { busy[sym] = false; render(); }
  }
  function render() {
    for (const a of SIM.assets) {
      const r = rows[a.sym], pip = a.cost.pip || a.pip, ch = (a.mid - a.dayOpen) / pip, sc = a.score, w = Math.min(1, Math.abs(sc)) * 50;
      const st = SIM.mode === 'live' && !a.open ? ['<span class="m">zamknięty</span>', ''] : a.muted ? [`<span class="w" title="${UI.esc(a.muted.title)}">wyciszony</span>`, ''] : netState(a.sym);
      r.className = UI.focus === a.sym ? 'f' : '';
      // komórki tworzone raz i aktualizowane tylko przy zmianie — przycisk w kolumnie stan nie znika pod kursorem
      const cells = [[`<span class="sym"><i style="background:${a.color}"></i>${a.sym}</span>`, ''], [UI.px(a, a.bid), ''], [UI.px(a, a.ask), ''],
        [a.spread.toFixed(1).replace('.', ','), a.spread > FX.pair(a.sym).spread * 3 ? 'w' : ''], [UI.pips(ch), ch >= 0 ? 'u' : 'd'],
        [`<span class="bar"><s></s><b style="${sc >= 0 ? 'left:50%' : 'right:50%'};width:${w}%;background:${sc >= 0 ? C.buy : C.sell}"></b></span>`, '', `ocena ${sc.toFixed(2)} (próg ±${FX.CFG.threshold})`],
        [a.trend ? (a.trend.up ? '▲' : '▼') : '?', a.trend ? (a.trend.up ? 'u' : 'd') : 'm']];
      if (!r._td) { r._td = cells.map(() => r.appendChild(document.createElement('td'))); const td = r.appendChild(document.createElement('td')); r._lab = td.appendChild(document.createElement('span')); r._btn = td.appendChild(document.createElement('span')); }
      if (r._lab._h !== st[0]) { r._lab._h = st[0]; r._lab.innerHTML = st[0]; }
      if (r._btn._h !== st[1]) { r._btn._h = st[1]; r._btn.innerHTML = st[1]; }
      cells.forEach(([h, cls, title], k) => { const td = r._td[k]; if (td._h !== h) { td._h = h; td.innerHTML = h; } if (td.className !== cls) td.className = cls; if (title && td.title !== title) td.title = title; });
    }
  }
  Panels.register('quotes', {
    init(body) {
      root = document.createElement('div'); root.className = 'qt';
      root.innerHTML = '<table><thead><tr><th>para</th><th>bid</th><th>ask</th><th title="spread w pipsach">spread</th><th title="zmiana od otwarcia dnia, w pipsach">dzień</th><th>ocena</th><th title="trend H4: EMA20 vs EMA50">H4</th><th title="werdykt sieci decyzyjnej aktywnej strategii: decyzja, kierunek, werdykt 0–100">stan (sieć)</th></tr></thead><tbody></tbody></table>';
      const tb = root.querySelector('tbody');
      for (const a of SIM.assets) { const r = document.createElement('tr'); r.addEventListener('click', e => { const b = e.target.closest('.qb'); if (b) { e.stopPropagation(); if (!b.disabled) act(a.sym); return; } UI.setFocus(a.sym); }); tb.appendChild(r); rows[a.sym] = r; }
      body.appendChild(root); render(); UI.onFocus(render);
    },
    frame(now) { if (now - last > 400) { last = now; render(); } }
  });
}
