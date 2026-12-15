/* Panel: Sygnały na żywo — każdy sygnał z ceną wejścia, SL/TP w pipsach, pewnością, filtrem H4 i powodem wyciszenia.
   Przewijanie: kółko/gładzik, przyciski ▲ ▼ (strona w górę/w dół), ⤒ (do najnowszych), klawisze strzałek / PgUp / PgDn / Home / End po kliknięciu w listę.
   Wygaszanie: sygnał jest „aktualny” przez FRESH_SEC sekund od pojawienia się na liście (czas zegara, nie symulacji), potem przygasa jako nieaktualny. */
{
  const FRESH_SEC = 45, MAX = 300;
  let root, nav, more, n = -1, tick = 0, unseen = 0;
  const seen = new Map(); // id sygnału → chwila pojawienia się (Date.now())
  UI.css('fd-css', `.fd{position:absolute;inset:0;overflow:auto;padding:4px 10px 8px;font:11px/1.4 var(--mono);scrollbar-width:thin;scroll-behavior:smooth;outline:none}
.fd .it{display:grid;grid-template-columns:62px 86px 1fr;gap:2px 10px;padding:6px 0;border-bottom:1px solid #141b29;transition:opacity .6s,filter .6s}
.fd .it.old{opacity:.38;filter:grayscale(.85)}.fd .it.old:hover{opacity:.75}
.fd .tm{color:var(--dim)}.fd .sd{font-weight:700}.fd .u{color:var(--buy)}.fd .d{color:var(--sell)}.fd .w{color:var(--warn)}.fd .m{color:var(--dim)}
.fd .x{grid-column:2/4;color:#8c99b0;font-size:10.5px}.fd .tag{padding:0 5px;border-radius:4px;background:#141b29;margin-left:6px;font-size:10px}
.fd .ag{padding:0 5px;border-radius:4px;margin-left:6px;font-size:10px;background:#12321f;color:var(--buy)}.fd .it.old .ag{background:#141b29;color:var(--dim)}
.fd .e{color:var(--dim);padding:12px 0}
.fdn{position:absolute;right:8px;bottom:8px;display:flex;flex-direction:column;gap:4px;z-index:2}
.fdn button,.fdm{font:600 12px/1 var(--mono);color:var(--ink);background:#111827e6;border:1px solid var(--line);border-radius:7px;width:30px;height:28px;cursor:pointer;padding:0}
.fdn button:disabled{opacity:.3;cursor:default}.fdn button:not(:disabled):hover,.fdm:hover{border-color:var(--acc)}
.fdm{position:absolute;left:50%;top:6px;transform:translateX(-50%);width:auto;padding:0 10px;z-index:2;color:var(--buy)}
.fdm[hidden]{display:none}`);
  const age = id => (Date.now() - (seen.get(id) || 0)) / 1000;
  const ageTag = s => { const a = age(s.id); return a < FRESH_SEC ? `aktualny ${Math.ceil(FRESH_SEC - a)} s` : 'nieaktualny'; };
  function item(s) { const a = SIM.asset(s.sym), buy = s.side === 'BUY';
    const tags = [s.muted ? `<span class="tag w">wyciszony: ${UI.esc(s.muted)}</span>` : '', s.closed ? '<span class="tag m">rynek zamknięty</span>' : '',
      s.passH4 ? '<span class="tag u">zgodny z H4</span>' : `<span class="tag m">${s.trendH4 == null ? 'H4: brak danych' : 'przeciw H4'}</span>`,
      s.costly ? `<span class="tag w">koszt ${Math.round(s.costShare * 100)}% SL: pominięty</span>` : '', s.exp ? `<span class="tag">wyjście najpóźniej ${UI.hhmm(s.exp)}</span>` : '',
      s.journaled ? '<span class="tag">w dzienniku</span>' : '', s.live ? '' : '<span class="tag m">symulacja</span>'].join('');
    return `<div class="it${age(s.id) >= FRESH_SEC ? ' old' : ''}" data-id="${s.id}"><span class="tm">${UI.time(s.time)}</span><span class="sd ${buy ? 'u' : 'd'}">${buy ? '▲ KUP' : '▼ SPRZEDAJ'}</span>
      <span><span class="tag" style="margin:0 6px 0 0">${UI.esc(s.stratName || '')}</span><b style="color:${a.color}">${s.sym}</b> @ ${s.price.toFixed(a.digits)} · pewność ${Math.round(s.conf * 100)}%<span class="ag">${ageTag(s)}</span>${tags}</span>
      <span class="x">SL ${s.sl.toFixed(a.digits)} (−${s.slPips.toFixed(1)} pips) · TP ${s.tp.toFixed(a.digits)} (+${s.tpPips.toFixed(1)} pips) · spread ${s.spread.toFixed(1)} + prowizja ${s.comm.toFixed(2)} pips · ${s.reasons.map(r => r.name).join(', ')}</span></div>`; }
  function render() {
    const L = SIM.signals.slice(0, MAX);
    // Gdy użytkownik przewinął w dół, nowe sygnały u góry nie mogą przesuwać tego, co czyta.
    const top = root.scrollTop, anchor = top > 4 ? [...root.querySelectorAll('.it')].find(el => el.offsetTop + el.offsetHeight > top) : null;
    const aId = anchor && anchor.dataset.id, aOff = anchor ? anchor.offsetTop - top : 0;
    root.innerHTML = L.length ? L.map(item).join('')
      : `<div class="e">Czekam na pierwszy sygnał strategii „${UI.esc(STRAT.get(SIM.strategy).name)}”. ${UI.esc(STRAT.get(SIM.strategy).desc)}${SIM.mode === 'live' ? '' : ' W symulacji świeca M15 trwa 3 s.'} Sygnał jest aktualny przez ${FRESH_SEC} s, potem przygasa.</div>`;
    if (aId) { const el = root.querySelector(`.it[data-id="${aId}"]`); if (el) { root.style.scrollBehavior = 'auto'; root.scrollTop = el.offsetTop - aOff; root.style.scrollBehavior = ''; } }
    navState();
  }
  function ages() { // co sekundę: odliczanie i przygaszanie bez przebudowy listy
    for (const el of root.querySelectorAll('.it')) { const id = +el.dataset.id, a = age(id), tag = el.querySelector('.ag');
      if (a >= FRESH_SEC + 1 && el.classList.contains('old')) continue;
      el.classList.toggle('old', a >= FRESH_SEC); if (tag) tag.textContent = a < FRESH_SEC ? `aktualny ${Math.ceil(FRESH_SEC - a)} s` : 'nieaktualny'; }
  }
  function navState() {
    const [up, down, first] = nav.children, max = root.scrollHeight - root.clientHeight;
    up.disabled = first.disabled = root.scrollTop <= 2; down.disabled = root.scrollTop >= max - 2;
    if (root.scrollTop <= 2) unseen = 0;
    more.hidden = !unseen; more.textContent = `⤒ ${unseen} ${unseen === 1 ? 'nowy sygnał' : 'nowe sygnały'}`;
  }
  const page = d => root.scrollBy({ top: d * Math.max(60, root.clientHeight - 40) });
  const toTop = () => { unseen = 0; root.scrollTo({ top: 0 }); };
  Panels.register('feed', {
    init(body) {
      root = document.createElement('div'); root.className = 'fd'; root.tabIndex = 0; body.appendChild(root);
      nav = document.createElement('div'); nav.className = 'fdn';
      nav.innerHTML = '<button title="Przewiń w górę" aria-label="Przewiń w górę">▲</button><button title="Przewiń w dół" aria-label="Przewiń w dół">▼</button><button title="Do najnowszych" aria-label="Do najnowszych">⤒</button>';
      nav.children[0].onclick = () => page(-1); nav.children[1].onclick = () => page(1); nav.children[2].onclick = toTop; body.appendChild(nav);
      more = document.createElement('button'); more.className = 'fdm'; more.hidden = true; more.onclick = toTop; body.appendChild(more);
      root.addEventListener('scroll', navState, { passive: true });
      root.addEventListener('keydown', e => { const k = e.key;
        if (k === 'ArrowUp' || k === 'ArrowDown') root.scrollBy({ top: k === 'ArrowUp' ? -60 : 60 });
        else if (k === 'PageUp' || k === 'PageDown') page(k === 'PageUp' ? -1 : 1);
        else if (k === 'Home') toTop(); else if (k === 'End') root.scrollTo({ top: root.scrollHeight });
        else return; e.preventDefault(); });
      new ResizeObserver(navState).observe(root);
      for (const s of SIM.signals) seen.set(s.id, 0); // sygnały sprzed otwarcia panelu są już nieaktualne
      render();
      SIM.on('signal', s => { seen.set(s.id, Date.now()); if (root.scrollTop > 2) unseen++; n = -1; });
      SIM.on('strategy', () => { n = -1; });
    },
    frame(now) {
      if (n !== SIM.stats.signals) { n = SIM.stats.signals; render(); if (seen.size > MAX * 2) { const keep = new Set(SIM.signals.map(s => s.id)); for (const id of seen.keys()) if (!keep.has(id)) seen.delete(id); } }
      if (now - tick > 1000) { tick = now; ages(); }
    }
  });
}
