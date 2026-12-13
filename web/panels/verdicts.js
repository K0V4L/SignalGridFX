/* Panel: Werdykty — stos kart z oceną 0–100 na parę (zielony ≥70, żółty 45–69, czerwony <45),
   decyzją routera, kierunkiem, krótkim uzasadnieniem i historią werdyktu. Karty przesuwają się płynnie przy zmianie kolejności. */
{
  const css = `
.vd-w{position:absolute;inset:0;container-type:inline-size}
.vd-root{position:absolute;inset:0;overflow:auto;padding:8px;display:flex;flex-direction:column;gap:6px;font:11px/1.35 var(--mono,monospace);scrollbar-width:thin}
.vd-card{position:relative;display:grid;grid-template-columns:52px minmax(0,1fr);gap:4px 10px;padding:8px 10px 8px 8px;border-radius:9px;background:#0f1522;border:1px solid #1a2334;
  transition:transform .6s cubic-bezier(.2,.9,.25,1),border-color .4s,background .4s}
.vd-card:before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:2px;background:var(--vc)}
.vd-card.vd-flash{animation:vd-f 1.4s ease-out}
@keyframes vd-f{0%{background:color-mix(in srgb,var(--vc) 22%,#0f1522)}100%{background:#0f1522}}
.vd-g{grid-row:span 2;width:48px;height:48px;border-radius:50%;display:grid;place-items:center;align-self:center;
  background:conic-gradient(var(--vc) calc(var(--v)*1%),#1a2130 0);transition:--v .8s}
.vd-g b{width:38px;height:38px;border-radius:50%;background:#0c1019;display:grid;place-items:center;font:800 15px var(--mono,monospace);color:var(--vc)}
.vd-top{display:flex;flex-wrap:wrap;align-items:center;gap:3px 7px;min-width:0}.vd-top>*{flex:none}
.vd-sym{font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px}
.vd-dot{width:7px;height:7px;border-radius:50%;box-shadow:0 0 6px currentColor}
.vd-pill{padding:1px 6px;border-radius:999px;font-size:9.5px;font-weight:700;letter-spacing:.04em;white-space:nowrap}
.vd-dir{color:var(--dim,#6c7a93);font-size:10px;white-space:nowrap}
.vd-sp{margin-left:auto;flex:none}
.vd-why{color:#aab6cc;font-size:10.5px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.vd-empty{color:var(--dim,#6c7a93);padding:10px}
@container (max-width:330px){.vd-sp{display:none}.vd-card{grid-template-columns:44px minmax(0,1fr);gap:3px 8px}.vd-g{width:42px;height:42px}.vd-g b{width:33px;height:33px;font-size:13px}}
@property --v{syntax:'<number>';inherits:true;initial-value:0}
@media(prefers-reduced-motion:reduce){.vd-card{transition:none}.vd-card.vd-flash{animation:none}}`;
  let root, cards = {}, last = {};
  const vc = v => v >= 70 ? C.buy : v >= 45 ? C.warn : C.sell;
  const pill = d => d === 'ALERT' ? [C.buy, '#37e2a622'] : d === 'OBSERWUJ' ? [C.warn, '#ffcc4d1f'] : d === 'BLOKADA' ? ['#fff', '#ff5d7355'] : [C.sell, '#ff5d731f'];
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  function spark(h) {
    const n = h.length; if (n < 2) return '';
    const W = 64, H = 18, pts = h.map((v, i) => `${(i / (n - 1) * W).toFixed(1)},${(H - v / 100 * H).toFixed(1)}`).join(' ');
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><line x1="0" x2="${W}" y1="${H - 0.7 * H}" y2="${H - 0.7 * H}" stroke="#37e2a633" stroke-dasharray="2 3"/><polyline fill="none" stroke="${vc(h[n - 1])}" stroke-width="1.4" points="${pts}"/></svg>`;
  }
  function render() {
    const L = VERD.list(); if (!L.length) { root.innerHTML = '<div class="vd-empty">ocena par rusza za chwilę…</div>'; return; }
    if (root.querySelector('.vd-empty')) root.innerHTML = '';
    const first = {}; for (const k in cards) first[k] = cards[k].getBoundingClientRect().top;
    L.forEach((o, i) => {
      let el = cards[o.sym];
      if (!el) {
        el = document.createElement('div'); el.className = 'vd-card'; el.setAttribute('role', 'listitem'); cards[o.sym] = el;
        el.innerHTML = `<div class="vd-g" title="Werdykt 0–100"><b></b></div>
          <div class="vd-top"><span class="vd-sym"><i class="vd-dot" style="color:${C.asset[o.sym]};background:${C.asset[o.sym]}"></i>${o.sym}</span>
          <span class="vd-pill"></span><span class="vd-dir"></span><span class="vd-sp"></span></div><div class="vd-why"></div>`;
      }
      const [pc, pb] = pill(o.decision), q = c => el.querySelector(c);
      el.style.setProperty('--vc', vc(o.verdict)); el.style.setProperty('--v', o.verdict);
      q('.vd-g b').textContent = o.verdict;
      const pl = q('.vd-pill'); pl.textContent = o.decision; pl.style.color = pc; pl.style.background = pb;
      q('.vd-dir').textContent = o.dir > 0 ? '▲ KUP' : '▼ SPRZEDAJ';
      q('.vd-sp').innerHTML = spark(o.hist.slice(-40)); q('.vd-why').textContent = o.reason;
      el.setAttribute('aria-label', `${o.sym}: werdykt ${o.verdict}, ${o.decision}`);
      if (last[o.sym] && last[o.sym] !== o.decision) { el.classList.remove('vd-flash'); void el.offsetWidth; el.classList.add('vd-flash'); }
      last[o.sym] = o.decision;
      if (root.children[i] !== el) root.insertBefore(el, root.children[i] || null);
    });
    // FLIP: płynne przestawianie kart
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const k in cards) { const el = cards[k]; if (first[k] == null) continue; const d = first[k] - el.getBoundingClientRect().top;
      if (Math.abs(d) > 1) { el.style.transition = 'none'; el.style.transform = `translateY(${d}px)`; requestAnimationFrame(() => { el.style.transition = ''; el.style.transform = ''; }); } }
  }
  Panels.register('verdicts', {
    init(body) {
      if (!document.getElementById('vd-css')) { const s = document.createElement('style'); s.id = 'vd-css'; s.textContent = css; document.head.appendChild(s); }
      const wr = document.createElement('div'); wr.className = 'vd-w'; root = document.createElement('div'); root.className = 'vd-root'; root.setAttribute('role', 'list'); wr.appendChild(root); body.appendChild(wr);
      render(); SIM.on('verdict', () => { if (!root.closest('.panel').hidden) render(); });
    }
  });
}
