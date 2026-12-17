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
# sterowanie usługą Signal Grid FX: członkowie grupy sgfx bez sudo (też przez ssh z aplikacji na Macu), pozostali przez sudo
SOCK=/run/sgfx/sterowanie.sock
if [ -w "$SOCK" ] && [ "$1" != serwer ]; then exec env SGFX_SOCK="$SOCK" TZ=Europe/Warsaw node /opt/sgfx/server/sgfx.js "$@"; fi
exec sudo -u sgfx env SGFX_DIR=/var/lib/sgfx/dane SGFX_SOCK="$SOCK" TZ=Europe/Warsaw node /opt/sgfx/server/sgfx.js "$@"
SH
chmod 755 /usr/local/bin/sgfx
# użytkownik, który uruchomił instalację, dostaje grupę sgfx (sterowanie bez sudo; działa po ponownym zalogowaniu)
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then usermod -aG sgfx "$SUDO_USER" && echo "Dodano $SUDO_USER do grupy sgfx (zadziała po ponownym zalogowaniu)."; fi
install -m 644 /opt/sgfx/server/sgfx.service /etc/systemd/system/sgfx.service
systemctl daemon-reload
systemctl enable sgfx
systemctl restart sgfx
sleep 3
systemctl --no-pager --lines=5 status sgfx || true
echo
echo "Gotowe. Dalej: sgfx klucze, potem sgfx zaloguj (opis w /opt/sgfx/server/README.md)."
