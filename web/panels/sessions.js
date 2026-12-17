/* Panel: Sesje — oś czasu (Twój czas lokalny) z sesjami Azja (Tokio), Londyn i Nowy Jork, stan rynku i weekend. */
{
  let root, last = 0;
  UI.css('ss-css', `.ss{position:absolute;inset:0;overflow:auto;padding:8px 12px;font:11px/1.4 var(--mono);display:grid;gap:8px;align-content:start}
.ss .st{font:700 13px var(--sans)}.ss .st.o{color:var(--buy)}.ss .st.c{color:var(--sell)}
.ss .tl{position:relative;height:${3 * 18 + 18}px;border-radius:8px;background:#0b101a;border:1px solid #141b29;overflow:hidden}
.ss .ln{position:absolute;left:0;right:0;height:3px}.ss .ln b{position:absolute;top:0;bottom:0;border-radius:4px;opacity:.85}
.ss .now{position:absolute;top:0;bottom:0;width:2px;background:#fff;box-shadow:0 0 6px #fff}
.ss .hr{position:absolute;bottom:0;font-size:9.5px;color:var(--dim);transform:translateX(-50%)}
.ss .we{position:absolute;top:0;bottom:14px;background:repeating-linear-gradient(45deg,#ff5d7314 0 6px,transparent 6px 12px)}
.ss ul{margin:0;padding:0;list-style:none;display:grid;gap:3px}.ss li{display:flex;gap:8px}.ss li i{width:8px;height:8px;border-radius:2px;margin-top:3px}
.ss .m{color:var(--dim)}`);
  const span = 24 * 3600e3, before = 6 * 3600e3;
  function render() {
    const now = Date.now(), t0 = now - before, t1 = t0 + span, x = t => ((t - t0) / span * 100).toFixed(2) + '%';
    const open = MARKET.isOpen('EUR/USD', now), act = MARKET.activeSessions(now);
    const dd = t => { const m = Math.round((t - now) / 60e3); return m >= 1440 ? `${Math.floor(m / 1440)} d ${Math.floor(m % 1440 / 60)} h` : `${Math.floor(m / 60)} h ${m % 60} min`; };
    let head = open ? `<div class="st o">Rynek otwarty${act.length ? ' · ' + act.map(s => s.name).join(' + ') : ' · między sesjami (mała płynność)'}</div>${act.length ? '' : '<div class="m">Automat nie otwiera teraz nowych pozycji (otwarte i ich SL/TP działają dalej). Zlecenie ręczne jest dozwolone.</div>'}<div class="m">zamknięcie tygodnia za ${dd(MARKET.nextClose(now))} (piątek 17:00 Nowy Jork)</div>`
      : `<div class="st c">Rynek zamknięty (weekend)</div><div class="m">otwarcie za ${dd(MARKET.nextOpen(now))} · ${new Date(MARKET.nextOpen(now)).toLocaleString('pl-PL', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}. Sygnały i handel czekają.</div>`;
    if (act.length > 1) head += '<div class="m">Nakładanie sesji: zwykle największy ruch i najwęższe spready.</div>';
    let tl = '';
    // weekend (zamknięty rynek) na osi
    for (let t = t0; t < t1; t += 15 * 60e3) if (!MARKET.isOpen('EUR/USD', t)) { const s = t; while (t < t1 && !MARKET.isOpen('EUR/USD', t)) t += 15 * 60e3; tl += `<div class="we" style="left:${x(s)};width:calc(${x(t)} - ${x(s)})"></div>`; }
    MARKET.SESSIONS.forEach((s, i) => { tl += `<div class="ln" role="img" aria-label="Sesja: ${s.name}" style="top:${4 + i * 18}px">` + MARKET.sessionSpans(s, t0, t1).map(([a, b]) => `<b style="left:${x(Math.max(a, t0))};width:calc(${x(Math.min(b, t1))} - ${x(Math.max(a, t0))});background:${s.color}55;border:1px solid ${s.color}"></b>`).join('') + `</div>`; });
    for (let h = Math.ceil(t0 / 3600e3) * 3600e3; h < t1; h += 3600e3) { const d = new Date(h); if (d.getHours() % 3 === 0) tl += `<span class="hr" style="left:${x(h)}">${String(d.getHours()).padStart(2, '0')}</span>`; }
    tl += `<div class="now" style="left:${x(now)}" title="teraz"></div>`;
    const list = MARKET.SESSIONS.map(s => { const sp = MARKET.sessionSpans(s, now - 86400e3, now + 2 * 86400e3).find(([a, b]) => b > now);
      return `<li><i style="background:${s.color}"></i><span>${s.name}: ${sp ? UI.hhmm(sp[0]) + '–' + UI.hhmm(sp[1]) : '–'} ${MARKET.sessionOpen(s, now) ? '<b style="color:var(--buy)">otwarta</b>' : ''}</span></li>`; }).join('');
    root.innerHTML = `<div>${head}</div><div class="tl">${tl}</div><ul>${list}</ul><div class="m">Godziny w Twoim czasie lokalnym. Forex: niedziela 17:00 → piątek 17:00 czasu Nowego Jorku. Złoto ma codzienną przerwę 17:00–18:00 NY.</div>`;
  }
  Panels.register('sessions', {
    init(body) { root = document.createElement('div'); root.className = 'ss'; body.appendChild(root); render(); },
    frame(now) { if (now - last > 20000) { last = now; render(); } }
  });
}
