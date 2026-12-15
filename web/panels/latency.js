/* Panel: Opóźnienie danych — ile milisekund mają ceny z cTradera.
   Dwa pomiary dla każdego kwotowania (z core.js, SIM.lat):
     serwer → aplikacja: czas odbioru na Macu minus czas serwera cTrader z kwotowania (gdy cTrader go podaje); zawiera różnicę zegarów,
     aplikacja → strona: przekazanie z procesu głównego do dashboardu.
   Do tego wiek ostatniej zmiany ceny każdej pary (cTrader wysyła cenę tylko, gdy się zmieni, więc kilka sekund ciszy bywa normalne). */
{
  UI.css('lt-css', `.lt{position:absolute;inset:0;overflow:auto;padding:8px 10px;font:11px/1.4 var(--mono);display:grid;gap:7px;align-content:start}
.lt .big{display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap}.lt .big b{font:800 26px/1 var(--sans)}.lt .big span{display:block;color:var(--dim);font-size:10px;margin-bottom:3px}
.lt svg{width:100%;height:38px;display:block}
.lt table{width:100%;border-collapse:collapse;font-size:10.5px}.lt th{color:var(--dim);font-weight:400;text-align:right;padding:2px 4px}.lt td{text-align:right;padding:2px 4px;border-top:1px solid #141b29;font-variant-numeric:tabular-nums}
.lt th:first-child,.lt td:first-child{text-align:left}
.lt .u{color:var(--buy)}.lt .w{color:var(--warn)}.lt .d{color:var(--sell)}.lt .m{color:var(--dim)}`);
  let root, last = 0;
  const med = A => { if (!A.length) return null; const s = [...A].sort((x, y) => x - y); return s[s.length >> 1]; };
  const p95 = A => { if (!A.length) return null; const s = [...A].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]; };
  const ms = v => v == null ? '–' : Math.abs(v) >= 10000 ? (v / 1000).toFixed(0) + ' s' : Math.abs(v) >= 1000 ? (v / 1000).toFixed(1).replace('.', ',') + ' s' : Math.round(v) + ' ms';
  const cls = v => v == null ? 'm' : v < 300 ? 'u' : v < 1000 ? 'w' : 'd';
  const age = v => v < 1000 ? '<1 s' : v < 60e3 ? Math.round(v / 1000) + ' s' : Math.round(v / 60e3) + ' min';
  function spark(now) { // mediana całkowitego opóźnienia w kubełkach 10 s z ostatnich 5 minut
    const N = 30, B = Array.from({ length: N }, () => []);
    for (const x of SIM.lat) { const i = Math.floor((x.t - (now - N * 10e3)) / 10e3); if (i >= 0 && i < N) B[i].push((x.srv || 0) + x.ipc); }
    const M = B.map(med), mx = Math.max(100, ...M.filter(v => v != null));
    const pts = M.map((v, i) => v == null ? null : [i / (N - 1) * 100, 36 - v / mx * 32]);
    let d = '', pen = false; for (const p of pts) { if (!p) { pen = false; continue; } d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); pen = true; }
    return `<svg viewBox="0 0 100 38" preserveAspectRatio="none" aria-label="opóźnienie z ostatnich 5 minut"><path d="${d}" fill="none" stroke="${C.cyan}" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg><div class="m" style="font-size:9.5px">ostatnie 5 min · skala do ${ms(mx)}</div>`;
  }
  function render() {
    const now = Date.now();
    if (SIM.mode !== 'live') { root.innerHTML = `<div class="m">${SIM.mode === 'sim' ? 'Symulacja: ceny powstają w aplikacji, więc nie ma czego mierzyć. Pomiar ruszy po połączeniu z cTraderem.' : 'Łączę…'}</div>`; return; }
    const R = SIM.lat.filter(x => now - x.t < 60e3), srvA = R.filter(x => x.srv != null).map(x => x.srv), ipcA = R.map(x => x.ipc), hasSrv = srvA.length > 0;
    const tot = R.map(x => (x.srv || 0) + x.ipc), m = med(tot);
    let h = `<div class="big"><div><span>${hasSrv ? 'serwer cTrader → strona (mediana 60 s)' : 'aplikacja → strona (mediana 60 s)'}</span><b class="${cls(m)}">${ms(m)}</b></div><div><span>95% kwotowań poniżej</span><b style="font-size:16px" class="${cls(p95(tot))}">${ms(p95(tot))}</b></div><div><span>kwotowań / min</span><b style="font-size:16px">${R.length}</b></div></div>`;
    h += spark(now);
    h += `<table><tr><th>para</th><th title="czas odbioru minus czas serwera (zawiera różnicę zegarów)">serwer → app</th><th title="przekazanie z procesu głównego do strony">app → strona</th><th title="ile minęło od ostatniej zmiany ceny">wiek ceny</th></tr>`;
    for (const a of SIM.assets) {
      const X = R.filter(x => x.sym === a.sym), s = med(X.filter(x => x.srv != null).map(x => x.srv)), i = med(X.map(x => x.ipc)), g = a.rxT ? now - a.rxT : null;
      const gc = !a.open ? 'm' : g == null ? 'm' : g < 10e3 ? 'u' : g < 60e3 ? 'w' : 'd';
      h += `<tr><td style="color:${a.color}">${a.sym}</td><td class="${cls(s)}">${ms(s)}</td><td>${ms(i)}</td><td class="${gc}">${g == null ? '–' : age(g)}${a.open ? '' : ' · zamknięty'}</td></tr>`;
    }
    h += '</table>';
    h += `<div class="m">${hasSrv ? 'Serwer → aplikacja zawiera różnicę między zegarem Maca a serwerem cTrader, więc wartość ujemna albo stałe przesunięcie to zwykle zegar, nie sieć.' : 'cTrader nie podaje czasu serwera w tych kwotowaniach, więc widać tylko opóźnienie wewnątrz aplikacji i wiek ceny.'} Wiek ceny: cTrader wysyła cenę tylko przy zmianie, więc kilka sekund ciszy poza sesją jest normalne. Powyżej 1 minuty w otwartym rynku warto sprawdzić połączenie.</div>`;
    root.innerHTML = h;
  }
  Panels.register('latency', {
    init(body) { root = document.createElement('div'); root.className = 'lt'; body.appendChild(root); render(); },
    frame(now) { if (now - last > 1000) { last = now; render(); } }
  });
}
