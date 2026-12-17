# Signal Grid FX na serwerze (VPS, praca całą dobę)

Ta sama strategia, sieć decyzyjna, dziennik i handel co w aplikacji na Macu, ale bez okna. Program działa jako usługa
systemd, sam wstaje po restarcie serwera i po błędzie, łączy się z cTraderem tylko wychodząco (port 5036) i nie otwiera
żadnego portu z zewnątrz.

> Handel na serwerze działa **tylko na koncie demo** i **tylko w trybie automat** (na serwerze nie ma okienek potwierdzenia).
> Reguły nie mają potwierdzonej przewagi. To nie jest porada inwestycyjna.

## Najważniejsze: jeden „mózg” na konto

Nie włączaj handlu jednocześnie w aplikacji na Macu i na serwerze na tym samym koncie. Oba programy traktują pozycje
z etykietą SGFX jako swoje: zlecenia mogłyby pójść podwójnie, a trailing i zamknięcia wchodziłyby sobie w drogę.
Gdy handluje serwer, w aplikacji na Macu zostaw **Handel wyłączony** (aplikacja nadal pokazuje wykresy, Portfel i pozycje).

## Instalacja (Ubuntu 22.04+, w tym 26.04)

Komendy wpisujesz na VPS jako swój zwykły użytkownik z `sudo`.

1. Node.js i git:
   ```bash
   sudo apt update && sudo apt install -y nodejs git
   node -v    # musi być 22 lub więcej
   ```
2. Osobny użytkownik systemowy (bez logowania, oddzielony od portalu i innych usług):
   ```bash
   sudo adduser --system --group --home /var/lib/sgfx --shell /usr/sbin/nologin sgfx
   ```
3. Klucz tylko do odczytu repozytorium (repo jest prywatne):
   ```bash
   sudo -u sgfx mkdir -p -m 700 /var/lib/sgfx/.ssh
   sudo -u sgfx ssh-keygen -t ed25519 -N "" -C sgfx-vps -f /var/lib/sgfx/.ssh/id_ed25519
   sudo cat /var/lib/sgfx/.ssh/id_ed25519.pub
   ```
   Skopiuj wypisaną linię na GitHubie: repo **SignalGridFX → Settings → Deploy keys → Add deploy key**
   (tytuł np. „VPS”, **bez** zaznaczania „Allow write access”).
4. Kod:
   ```bash
   sudo install -d -o sgfx -g sgfx /opt/sgfx
   sudo -u sgfx env GIT_SSH_COMMAND="ssh -o StrictHostKeyChecking=accept-new" git clone git@github.com:K0V4L/SignalGridFX.git /opt/sgfx
   ```
5. Usługa i polecenie `sgfx`:
   ```bash
   sudo bash /opt/sgfx/server/install.sh
   ```
6. Client ID i Client Secret (te same co w aplikacji, z openapi.ctrader.com → Applications):
   ```bash
   sgfx klucze
   ```
7. Logowanie do cTradera. Adres powrotu zarejestrowany w cTraderze to `http://localhost:5718/callback`, więc przeglądarka
   na Twoim komputerze musi „widzieć” port 5718 serwera. Robi to tunel SSH:
   - na **Macu**, w osobnym oknie Terminala (zostaw otwarte do końca logowania):
     ```bash
     ssh -N -L 5718:127.0.0.1:5718 twoj-uzytkownik@adres-vps
     ```
     (jeśli aplikacja na Macu akurat sama się loguje, port 5718 może być zajęty — wtedy poczekaj albo zamknij jej okno logowania)
   - na **VPS**:
     ```bash
     sgfx zaloguj
     ```
     Program wypisze adres. Otwórz go w przeglądarce na Macu i zgódź się (zakres „trading”). Po chwili `sgfx zaloguj`
     napisze „Zalogowano”. Tunel możesz zamknąć (Ctrl+C).
   Token odświeża się sam (ważny ok. 30 dni, odświeżany z wyprzedzeniem). Jest zaszyfrowany kluczem z pliku
   `/var/lib/sgfx/dane/klucz.bin`, dostępnym tylko dla użytkownika `sgfx`.
8. Sprawdzenie i start handlu:
   ```bash
   sgfx status          # konto demo, „na żywo”, strategia, werdykty sieci
   sgfx automat on      # handel automatyczny na koncie demo
   ```

## Codzienna obsługa

| Polecenie | Co robi |
|---|---|
| `sgfx status` | połączenie, konto, saldo, strategia, harmonogram, handel, pozycje, werdykty sieci |
| `sgfx sygnaly` | ostatnie sygnały i czy poszło zlecenie (albo powód pominięcia) |
| `sgfx historia` | dziennik zdarzeń handlu (zlecenia, trailing, blokady, błędy) |
| `sgfx automat off` | wyłącza handel (pozycje zostają u brokera z SL/TP) |
| `sgfx stop zamknij` | wyłącznik awaryjny i zamknięcie pozycji aplikacji po cenie rynkowej |
| `sgfx strategia pa` | ręczny wybór strategii (`sgfx strategie` — lista); harmonogram przełączy w następnym oknie |
| `sgfx harmonogram off` | wyłącza harmonogram strategii |
| `sgfx ustaw riskPct 0.5` | ryzyko na transakcję w % salda (też: `dailyLossPct`, `maxOpen`, `trailOn on/off`, `trailBeR`, `trailAtr`, `source net/strat`) |
| `sgfx konta`, `sgfx konto <id> [auto]` | lista kont i wybór konta demo; aplikacja na Macu wysyła to sama przy zmianie konta (z `auto`: włączony automat wraca po połączeniu) |
| `journalctl -u sgfx -f` | log na żywo (sygnały, zlecenia, połączenie) |
| `sudo systemctl restart sgfx` | restart usługi |

Ustawienia i limity są takie same jak w aplikacji (`macos/trader.js`): ryzyko 0,05–2% na transakcję, dzienna strata
z blokadą do północy (czas polski), maks. 5 pozycji, dźwignia do 1:500, SL/TP zawsze u brokera razem ze zleceniem.
Gdy usługa nie działa (restart, awaria VPS), otwarte pozycje zostają u brokera ze swoim SL i TP.

Włączony automat serwer pamięta (plik `serwer.json`, tylko konto demo): po restarcie usługi, aktualizacji kodu i ponownym
logowaniu (`sgfx zaloguj`) wraca sam, gdy serwer połączy się z tym samym kontem demo. Nie wraca po `sgfx automat off`,
STOP (`sgfx stop`), wylogowaniu i ręcznej zmianie konta. Na koncie live nie włączy się nigdy.

## Zmiana strategii z Maca

Ręczna zmiana strategii w aplikacji na Macu (lista w nagłówku albo menu Sygnały → Strategia) oraz włączenie albo wyłączenie
harmonogramu może od razu przełączać to samo na serwerze. Aplikacja wysyła wtedy przez SSH polecenie
`sgfx strategia <id>` albo `sgfx harmonogram on|off`. Przełączeń z harmonogramu nie wysyła, bo serwer ma ten sam harmonogram
i przełącza się sam o tej samej porze. Serwer nie otwiera żadnego nowego portu.

Limity zapisane w aplikacji (okno ⌥⌘T, sekcja limitów: ryzyko, dzienna strata, maks. pozycji, dźwignia, min. pewność,
maks. poślizg, trailing, filtr H4, źródło wejść) też idą na serwer, jako `sgfx ustaw <klucz> <wartość>` dla każdej zmienionej
wartości. Przycisk „Wyślij strategię, konto i limity” wysyła wszystko naraz. Czas na potwierdzenie i „zlecenia ręczne bez
potwierdzenia” zostają tylko na Macu (serwer nie ma okienek).

Jednorazowo:
1. Na Macu logowanie SSH kluczem, bez hasła (jeśli `ssh login@adres-vps` pyta o hasło):
   ```bash
   ls ~/.ssh/id_ed25519.pub || ssh-keygen -t ed25519      # klucz na Macu (jeśli go nie ma)
   ssh-copy-id login@adres-vps                             # z innym portem: ssh-copy-id -p PORT login@adres-vps
   ```
2. Na VPS Twój użytkownik musi móc sterować usługą bez sudo. Robi to `install.sh` (grupa `sgfx`), po czym trzeba się
   wylogować i zalogować ponownie. Sprawdzenie z Maca: `ssh login@adres-vps sgfx status` ma pokazać stan bez pytania o hasło.
3. W aplikacji: **Konto i handel** (⌥⌘T) → **4. Serwer VPS** → wpisz `login@adres-vps` i port → **Zapisz** →
   **Sprawdź połączenie**. Przycisk **Wyślij obecną strategię** ustawia na serwerze to samo, co jest na Macu.

Wynik każdej wysyłki pokazuje się na belce aplikacji (na czerwono przy błędzie) i w sekcji „4. Serwer VPS”.
Ręczny wybór strategii obowiązuje (na Macu i na serwerze) do najbliższego przełączenia przez harmonogram.

## Aktualizacja

Po scaleniu zmian na GitHubie:
```bash
sudo -u sgfx git -C /opt/sgfx pull && sudo systemctl restart sgfx
```
Jeśli zmiana dotyczy `install.sh` albo `sgfx.service` (np. wersja ze zmianą strategii z Maca), po `git pull` uruchom jeszcze raz
`sudo bash /opt/sgfx/server/install.sh` (nie rusza tokenów ani ustawień), a potem wyloguj się z VPS i zaloguj ponownie.

## Co jest inne niż w aplikacji

- brak wykresów i paneli (podgląd zostaje w aplikacji na Macu, z wyłączonym handlem),
- brak okienek: tryb „z potwierdzeniem” niczego nie składa, działa tylko automat,
- konto live zablokowane (osobna decyzja na później),
- dziennik sygnałów, wybrana strategia i harmonogram są w `/var/lib/sgfx/dane/strona.json`, stan handlu w `handel.json`.

Kod: `server/core.js` (odpowiednik `macos/main.js`), `server/page.js` (logika strony z `web/` i `shared/` bez rysowania),
`server/crypt.js` (szyfrowanie tokenów), `server/sgfx.js` (usługa i polecenia), test: `node --test server/test/*.test.js`.
