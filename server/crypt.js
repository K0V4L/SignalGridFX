// Szyfrowanie tokenów cTradera i Client Secret na serwerze (zamiast pęku kluczy macOS): AES-256-GCM,
// klucz losowy w pliku klucz.bin (prawa 600, tylko użytkownik usługi). Interfejs jak safeStorage w aplikacji.
'use strict';
const crypto = require('crypto'), fs = require('fs'), path = require('path');

function createCrypt(dir) {
  const file = path.join(dir, 'klucz.bin');
  let key = null;
  try { key = fs.readFileSync(file); } catch {}
  if (!key || key.length !== 32) { key = crypto.randomBytes(32); fs.writeFileSync(file, key, { mode: 0o600 }); }
  return {
    available: () => true,
    encrypt(s) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(String(s), 'utf8'), c.final()]);
      return Buffer.concat([Buffer.from('SG1'), iv, c.getAuthTag(), body]);
    },
    decrypt(b) {
      if (!Buffer.isBuffer(b) || b.length < 31 || b.subarray(0, 3).toString() !== 'SG1') throw new Error('Nieznany format pliku');
      const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(3, 15)); d.setAuthTag(b.subarray(15, 31));
      return Buffer.concat([d.update(b.subarray(31)), d.final()]).toString('utf8');
    }
  };
}

module.exports = { createCrypt };
