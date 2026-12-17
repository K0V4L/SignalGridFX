#!/bin/bash
# Instalacja usługi Signal Grid FX na Ubuntu. Uruchom: sudo bash /opt/sgfx/server/install.sh
# Wymaga: kod w /opt/sgfx (właściciel sgfx), Node.js 22+, użytkownik systemowy sgfx.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Uruchom przez sudo."; exit 1; }
id sgfx >/dev/null 2>&1 || { echo "Brak użytkownika sgfx (krok 2 w server/README.md)."; exit 1; }
[ -f /opt/sgfx/server/sgfx.js ] || { echo "Brak kodu w /opt/sgfx (krok 4 w server/README.md)."; exit 1; }
command -v node >/dev/null || { echo "Brak Node.js: sudo apt install -y nodejs"; exit 1; }
v=$(node -p 'process.versions.node.split(".")[0]')
[ "$v" -ge 22 ] || { echo "Za stary Node.js ($v). Potrzebny 22 lub nowszy."; exit 1; }
install -d -o sgfx -g sgfx -m 700 /var/lib/sgfx/dane
cat > /usr/local/bin/sgfx <<'SH'
#!/bin/sh
# sterowanie usługą Signal Grid FX (działa jako użytkownik sgfx)
exec sudo -u sgfx env SGFX_DIR=/var/lib/sgfx/dane TZ=Europe/Warsaw node /opt/sgfx/server/sgfx.js "$@"
SH
chmod 755 /usr/local/bin/sgfx
install -m 644 /opt/sgfx/server/sgfx.service /etc/systemd/system/sgfx.service
systemctl daemon-reload
systemctl enable --now sgfx
sleep 3
systemctl --no-pager --lines=5 status sgfx || true
echo
echo "Gotowe. Dalej: sgfx klucze, potem sgfx zaloguj (opis w /opt/sgfx/server/README.md)."
