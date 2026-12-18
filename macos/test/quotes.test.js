'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

test('kwotowania: OBSERWUJ bez przycisku, ALERT (B i A+) z przyciskiem i pozwalają dobierać przy otwartej pozycji', async () => {
  const elements = [];
  function element(tag) {
    const el = { tag, children: [], style: {}, dataset: {}, classList: { add() {}, remove() {} },
      appendChild(child) { this.children.push(child); return child; },
      addEventListener(name, fn) { this[name] = fn; },
      setAttribute() {}, insertBefore() {},
      querySelector(selector) {
        if (selector === 'tbody') return this.tbody ||= element('tbody');
        if (selector === 'table') return this.table ||= element('table');
        if (selector === 'button') return this.button ||= element('button');
        if (selector === 'thead th') return this.th ||= element('th');
        return null;
      },
      querySelectorAll() { return []; } };
    elements.push(el); return el;
  }
  const asset = { sym: 'EUR/USD', cost: { pip: 0.0001 }, mid: 1.1, dayOpen: 1.1, score: 0,
    bid: 1.1, ask: 1.1001, spread: 1, color: '#fff', open: true };
  const verdict = { decision: 'OBSERWUJ', dir: 1, verdict: 55, agents: {}, reason: 'powód' };
  const commands = [];
  const SIM = { assets: [asset], mode: 'live', W: { connected: true, positions: [] }, on() {} };
  const VERD = { by: { [asset.sym]: verdict }, profile: () => ({ name: 'Swing' }), manual: () => ({ sig: { sym: asset.sym } }) };
  const UI = { css() {}, esc: String, px: (_, p) => String(p), pips: String, onFocus() {}, focus: '' };
  const FX = { PAIRS: [asset], CFG: { threshold: 0.38 }, pair: () => ({ spread: 1 }) };
  const fx = { cmd: async (name, args) => { commands.push([name, args]); return { ok: true }; } };
  let panel;
  const ctx = vm.createContext({ UI, SIM, FX, VERD, C: { buy: 'green', sell: 'red' }, window: { fx, SG_UPD: true },
    SG_UPD() {}, localStorage: { getItem: () => null }, document: { createElement: element, body: element('body') },
    Panels: { register(_, value) { panel = value; } } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../web/panels/quotes.js'), 'utf8'), ctx);
  panel.init(element('body'));
  const row = elements.find(el => el.tag === 'tr');
  const button = { disabled: false };
  const click = () => row.click({ target: { closest: () => button }, stopPropagation() {} });
  assert.equal(row._lab.innerHTML, '');
  assert.equal(row._btn.innerHTML, '', 'OBSERWUJ: bez przycisku (18.12.2026: przyciski tylko przy ALERCIE)');
  verdict.decision = 'ALERT'; verdict.grade = 'B'; verdict.verdict = 75; // setup B: tylko ręcznie
  panel.frame(500);
  assert.match(row._lab.innerHTML, /ALERT.*75 B/);
  assert.match(row._btn.innerHTML, /KUP/);
  click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(commands[0][0], 'manual-trade');

  // otwarta pozycja nie blokuje (17.12.2026): ta sama strona = „＋” dobranie, przeciwna = zwykły przycisk, pytanie robi proces główny
  SIM.W.positions = [{ sym: asset.sym, side: 'BUY' }];
  panel.frame(1000);
  assert.match(row._btn.innerHTML, /＋ KUP/);
  assert.doesNotMatch(row._btn.innerHTML, /obserwuj/i);
  SIM.W.positions = [{ sym: asset.sym, side: 'SELL', id: 42 }];
  panel.frame(2000);
  assert.match(row._btn.innerHTML, /▲ KUP/); assert.match(row._btn.innerHTML, /zapytam/);
  click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(commands[1][0], 'manual-trade');

  verdict.decision = 'ALERT'; verdict.grade = 'A+';
  SIM.W.positions = [{ sym: asset.sym, side: 'BUY' }];
  panel.frame(3000);
  assert.match(row._lab.innerHTML, /ALERT.*75 A\+/);
  assert.match(row._btn.innerHTML, /＋ KUP/);
  SIM.W.positions = [];
  panel.frame(4000);
  assert.match(row._lab.innerHTML, /ALERT/);
  assert.match(row._btn.innerHTML, /KUP/);
  click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(commands[2][0], 'manual-trade');
  SIM.W.positions = [{ sym: asset.sym, side: 'SELL', id: 43 }];
  panel.frame(5000);
  assert.match(row._lab.innerHTML, /ALERT/);
  assert.match(row._btn.innerHTML, /▲ KUP/);
  click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(commands[3][0], 'manual-trade');

  // 18.12.2026: napis ALERT jest klikalny (ręczne otwarcie wg zasad); gdy automat już otworzył pozycję w tym kierunku — bez przycisków
  SIM.W.positions = []; panel.frame(6000);
  assert.match(row._lab.innerHTML, /<button class="qb qal[^"]*"[^>]*>.*ALERT/);
  SIM.W.positions = [{ sym: asset.sym, side: 'BUY', id: 44, by: 'serwer' }]; panel.frame(7000);
  assert.match(row._lab.innerHTML, /otwarte: serwer/); assert.doesNotMatch(row._lab.innerHTML, /<button/);
  assert.equal(row._btn.innerHTML, '');
  SIM.W.positions = [{ sym: asset.sym, side: 'BUY', id: 45, by: 'aplikacja (ręcznie)' }]; panel.frame(8000);
  assert.match(row._btn.innerHTML, /＋ KUP/, 'ręczna pozycja nie blokuje dobrania');

  let now = 9000;
  for (const [decision, label] of [['POMIŃ', /pomiń/], ['BLOKADA', /blokada/]]) {
    verdict.decision = decision; panel.frame(now); now += 1000;
    assert.match(row._lab.innerHTML, label);
    assert.equal(row._btn.innerHTML, '');
  }
  asset.muted = { title: 'makro' }; panel.frame(13000);
  assert.match(row._lab.innerHTML, /wyciszony/);
  asset.muted = null; asset.open = false; panel.frame(14000);
  assert.match(row._lab.innerHTML, /zamknięty/);
});
