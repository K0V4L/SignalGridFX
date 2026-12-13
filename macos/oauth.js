// Logowanie OAuth do cTradera (Spotware): przeglądarka → zgoda na stronie cTrader ID → powrót na http://localhost:5718/callback
// → wymiana kodu na tokeny (access ~30 dni, refresh bez wygaśnięcia). Adres powrotu trzeba dodać w openapi.ctrader.com
// (Applications → Edit → Redirect URIs). Tokeny nie opuszczają procesu głównego.
'use strict';
const http = require('http');
const crypto = require('crypto');

const PORT = 5718;
const REDIRECT = `http://localhost:${PORT}/callback`;
const AUTH_URL = 'https://id.ctrader.com/my/settings/openapi/grantingaccess/';
const TOKEN_URL = 'https://openapi.ctrader.com/apps/token';

function tokenFrom(j, now = Date.now()) {
  if (!j || j.errorCode || !j.accessToken) throw new Error((j && (j.description || j.errorCode)) || 'cTrader nie zwrócił tokenu');
  return { accessToken: j.accessToken, refreshToken: j.refreshToken, expiresAt: now + (Number(j.expiresIn) || 2628000) * 1000 };
}

async function exchange({ code, clientId, clientSecret, fetchImpl = fetch }) {
  const q = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, client_secret: clientSecret });
  const r = await fetchImpl(`${TOKEN_URL}?${q}`, { headers: { Accept: 'application/json' } });
  return tokenFrom(await r.json());
}
async function refresh({ refreshToken, clientId, clientSecret, fetchImpl = fetch }) {
  const q = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret });
  const r = await fetchImpl(`${TOKEN_URL}?${q}`, { method: 'POST', headers: { Accept: 'application/json' } });
  return tokenFrom(await r.json());
}

const page = (title, text) => `<!DOCTYPE html><html lang="pl"><meta charset="utf-8"><title>${title}</title><body style="background:#07090f;color:#d7e0ef;font:15px/1.5 -apple-system,system-ui;display:grid;place-items:center;height:90vh"><div style="max-width:440px;text-align:center"><h2>${title}</h2><p style="color:#9aa7bd">${text}</p></div></body></html>`;

let active = null;
// Zwraca Promise z tokenami. openExternal: funkcja otwierająca adres w przeglądarce.
function login({ clientId, clientSecret, openExternal, scope = 'trading', fetchImpl = fetch, timeoutMs = 5 * 60e3 }) {
  if (active) active.cancel('Rozpoczęto nowe logowanie.');
  return new Promise((resolve, reject) => {
    const state = crypto.randomBytes(16).toString('hex');
    let done = false;
    const finish = (err, val) => { if (done) return; done = true; clearTimeout(timer); active = null; setTimeout(() => servers.forEach(x => { try { x.close(); } catch {} }), 500); err ? reject(err) : resolve(val); };
    const handler = async (req, res) => {
      const u = new URL(req.url, REDIRECT);
      if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
      if (u.searchParams.get('state') !== state) { res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page('Nieprawidłowe logowanie', 'Zacznij logowanie jeszcze raz z aplikacji.')); }
      const code = u.searchParams.get('code');
      if (!code) { res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page('Brak zgody', 'cTrader nie przekazał kodu. Możesz zamknąć tę kartę.')); return finish(new Error(u.searchParams.get('error_description') || u.searchParams.get('error') || 'Brak kodu autoryzacji.')); }
      try { const tok = await exchange({ code, clientId, clientSecret, fetchImpl });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page('Zalogowano', 'Signal Grid FX ma dostęp do Twojego konta cTrader. Możesz zamknąć tę kartę i wrócić do aplikacji.')); finish(null, tok);
      } catch (e) { res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page('Nie udało się', 'Wymiana kodu na token nie powiodła się: ' + String(e.message).replace(/[<>&]/g, ''))); finish(e); }
    };
    // „localhost” w przeglądarce może oznaczać 127.0.0.1 albo ::1 — nasłuch na obu adresach pętli zwrotnej (nie w sieci lokalnej)
    const servers = [], v4 = http.createServer(handler), v6 = http.createServer(handler); servers.push(v4, v6);
    v4.on('error', e => finish(new Error(e.code === 'EADDRINUSE' ? `Port ${PORT} jest zajęty. Zamknij program, który go używa, i spróbuj ponownie.` : e.message)));
    v6.on('error', () => {}); // brak IPv6 nie przeszkadza
    try { v6.listen(PORT, '::1'); } catch {}
    const timer = setTimeout(() => finish(new Error('Logowanie trwało za długo. Spróbuj ponownie.')), timeoutMs);
    active = { cancel: msg => finish(new Error(msg)) };
    v4.listen(PORT, '127.0.0.1', () => {
      const q = new URLSearchParams({ client_id: clientId, redirect_uri: REDIRECT, scope, product: 'web', state });
      openExternal(`${AUTH_URL}?${q}`);
    });
  });
}

module.exports = { login, refresh, exchange, tokenFrom, REDIRECT, PORT, AUTH_URL, TOKEN_URL };
