# Signal Grid FX

Aplikacja na macOS (Electron), która na żywo generuje sygnały **KUP / SPRZEDAJ** dla 8 par forex: EUR/USD, GBP/USD, USD/JPY, USD/CHF, AUD/USD, USD/CAD, EUR/JPY i XAU/USD. Dane pochodzą z **IC Markets przez cTrader Open API** (konto demo albo live). Bez logowania działa symulacja bez sieci.

Wygląd i obsługa są wzorowane na Signal Grid Crypto: dashboard z panelami, które można przeciągać, zamykać i porządkować (⌥⌘U), legenda, werdykty 0–100, sieć decyzyjna, ślad decyzji, taśma transakcji, dziennik sygnałów i automatyczne aktualizacje z GitHub Releases.

> Sygnały to proste reguły na wskaźnikach technicznych, a nie sprawdzona strategia. Nie wiadomo, czy zarabiają. To nie jest porada inwestycyjna.

## Co aplikacja robi

| Część | Opis |
|---|---|
| **Dane** | Kwotowania bid/ask i świece z cTradera (`macos/broker.js`). Logowanie OAuth, tokeny i Client Secret szyfrowane w pęku kluczy macOS (`safeStorage`). Tryb symulacji bez sieci. |
| **Sygnały** | 6 ważonych wskaźników (RSI, MACD, momentum, z-score, zmienność ATR, trend) → ocena −1…+1. Sygnał, gdy na **zamkniętej świecy M15** ocena przekroczy **±0,38** (próg jak w Crypto). Kupno i sprzedaż są równorzędne. |
| **Strategie** | Do wyboru w nagłówku albo w menu **Sygnały → Strategia**: **Swing H4** (domyślna, opisana wyżej: sygnał na M15 z filtrem trendu H4), **Scalping M5** (trend EMA20/EMA50 na M5, cofnięcie do EMA20, RSI(7), tylko sesja Londynu/NY; SL 1,2×ATR, TP 1,5×SL, wyjście po 60 min), **Scalping M5 v2** (trzy układy: przebicie VWAP dnia z potwierdzeniem MACD(8,21,5) i Stochastic(5,3,3); odbicie od wstęgi Keltnera(7) z RSI(7) wychodzącym ze strefy 80/20; poziomy CPR z poprzedniego dnia: odbicie od S1/R1, przebicie P, wybicie R1/S1 z wolumenem tickowym; SL 1,2×ATR, TP 1,5×SL albo do poziomu CPR, wyjście po 60 min) **Wybicie sesji londyńskiej** (zakres 00:00–08:00 czasu Londynu, do otwarcia sesji; pierwsze zamknięcie poza zakresem 08:00–11:00, SL w środku zakresu, TP 2×SL, wyjście o 16:00) i **Price Action** (bez wskaźników: struktura rynku i strefy wsparcia/oporu z H4, formacje Pin Bar, Inside Bar, Outside Bar i Fakey na zamkniętej świecy H1; wejście po zamknięciu świecy M15 za poziomem aktywacji formacji, objęcie od razu; SL za ekstremum formacji, TP na najbliższym poziomie H4 z R:R min. 1:2, Inside Bar 2× wysokość matki; nigdy pod prąd struktury H4). Przy wybranej strategii Price Action sieć decyzyjna działa jako macierz scoringowa: struktura H4 30 pkt, strefa S/R 25, formacja 20, konfluencja (Fibonacci, linia trendu, poziom okrągły albo EMA20/50 + ATR) 15, R:R 10; wejście od 70 pkt (połowa ryzyka), od 85 pkt pełne ryzyko; weto pod prąd H4 i przy R:R < 1:1,5; na pierwszym poziomie H4 zamknięcie 50% i stop na wejście, potem trailing po strukturze H1; formacja przeciwna przed celem zamyka pozycję. **Daytrading** (handel śróddzienny bez pozycji na noc): kierunek dnia z H1 i H4 (EMA20/50), wejście na zamkniętej świecy M15 tylko w oknach Londyn 07:00–11:00 i Nowy Jork 09:30–12:30 (czas lokalny); najlepsze z czterech podejść: wybicie z zakresu pierwszej godziny sesji, cofnięcie do EMA20 w trendzie HH/HL, impet, powrót do VWAP po wyjściu poza wstęgę Bollingera; macierz kierunek 25 · setup 35 · wolumen 15 · momentum 15 · sesja 10, wejście od 70 pkt (połowa ryzyka), od 85 pełne; SL 1–2,5×ATR, TP 3R albo najbliższa przeszkoda, 1,5R → 50% i stop na wejście; macierz wyjścia na M15, najpóźniej po 6 h i zawsze o 16:55 czasu NY; najwyżej 5 wejść dziennie (2 na parę). Daytrading i Price Action nie są w harmonogramie. Scalping, wybicie i Daytrading pomijają sygnał, gdy spread + prowizja > 20% / 15% / 15% SL. Kod: `shared/strategies.js`. |
| **Instrumenty dodatkowe** | Panel Kwotowania → **＋ instrumenty**: inne pary walutowe (NZD/USD, EUR/GBP, GBP/JPY, AUD/JPY i in.), ropa WTI i Brent, gaz ziemny, srebro oraz indeksy (US500, US30, Nasdaq 100, DAX 40, FTSE 100, Nikkei 225). Działają tylko w strategiach **Swing H4**, **Price Action** i **Daytrading** (sygnały, sieć decyzyjna, handel); 8 par podstawowych bez zmian. Nazwy symboli szukane w cTraderze (z wariantami, np. NAS100/USTEC, GER40/DE40); brakujące są zgłaszane w panelu. Wielkość pozycji z waluty kwotowania instrumentu. Codzienna przerwa 17:00–18:00 NY dla surowców i indeksów (założenie). Kod: `FX.EXTRA` w `shared/fx.js`. |
| **Filtr H4** | KUP zgodny z trendem, gdy na H4 EMA20 > EMA50; SPRZEDAJ, gdy EMA20 < EMA50. |
| **SL / TP** | SL = 1,5 × ATR(14), TP = 3 × SL (R:R 1:3). |
| **Rynek** | Weekend zamknięty (niedziela 17:00 → piątek 17:00 czasu Nowego Jorku), panel sesji Azja / Londyn / Nowy Jork, kalendarz danych makro o dużym wpływie (NFP, CPI, banki centralne) i **wyciszanie** sygnałów 15 min przed i po. |
| **Koszty** | Prawdziwy spread z cTradera (kupno po ask, sprzedaż po bid) + prowizja IC Markets Raw (3 USD za stronę od 100 000 USD, albo stawka podana przez cTrader dla symbolu). Wyniki w **pipsach**. |
| **Dziennik** | Każdy niewyciszony sygnał na prawdziwych cenach staje się próbną transakcją (bez pieniędzy). Zbiera wszystkie strategie naraz, każdą osobno (wybrana strategia decyduje tylko o liście sygnałów, powiadomieniach i zleceniach). Warianty bez filtra i z filtrem H4, próg opłacalności, ocena przewagi dopiero po **30** rozliczonych, eksport CSV. |
| **Backtest** | 2 lata świec M5, M15, H1 i H4 z cTradera, wszystkie strategie, te same reguły i koszty, porównanie z „kup i trzymaj”. Wynik: `wyniki.csv`, `transakcje.csv` i `README.md` prostym językiem (folder Dokumenty/Signal Grid FX). |
| **Trailing stop** | Po zysku **1 × SL** stop idzie na wejście (break-even), potem **1,5 × ATR** za najlepszą ceną, nigdy wstecz; TP bez zmian. Włączanie i parametry w oknie Konto i handel. Na koncie nowy SL idzie do cTradera przez `ProtoOAAmendPositionSLTPReq` (najwyżej co 5 s, tylko pozycje aplikacji). Dziennik liczy każdą próbną transakcję z trailingiem i bez, backtest ma warianty „+ trailing” na tych samych sygnałach. Kod: `shared/trailing.js`. |
| **Handel** | Domyślnie **wyłączony**. Kolejność: konto demo → tryb z potwierdzeniem → automat. Limity: ryzyko na transakcję w % konta, dzienna strata, maks. 5 pozycji (przy pełnym limicie silniejszy sygnał zamyka najsłabszą pozycję), wejścia rynkowe z sieci decyzyjnej (werdykt ALERT), łączna dźwignia najwyżej 1:500 (demo i live), SL/TP wysyłane do brokera razem ze zleceniem, STOP ⌥⌘K. |

Szczegóły dla użytkownika są w legendzie aplikacji (przycisk „? Legenda”, ⇧⌘/). Przy zmianie progów lub limitów zaktualizuj też legendę w `web/index.html`.

Przy źródle wejść „strategie” sygnał Price Action ma jeden cel zgodny z regułą formacji i korzysta ze zwykłego trailingu ATR, jeśli jest włączony. Częściowe zamknięcie na TP1 i trailing po strukturze dotyczą sygnałów sieci Price Action, które wyznaczają dwa cele.

Daytrading wymaga zgodności H1 i H4 z kierunkiem każdego setupu (również powrotu do średniej); brak danych blokuje wejście. Oba źródła wejść wyciszają sygnał 30 minut przed danymi makro. Limit 5 pozycji na dzień handlowy NY i 2 na parę sprawdza handel na podstawie faktycznie otwartych pozycji; stan przetrwa restart. Przy niepotwierdzonym wyniku zlecenia lub częściowego zamknięcia kolejne próby są wstrzymane do uzgodnienia z brokerem.

## Pierwsze uruchomienie z IC Markets

1. Na [openapi.ctrader.com](https://openapi.ctrader.com) zarejestruj aplikację. W **Redirect URIs** dodaj dokładnie `http://localhost:5718/callback`.
2. W aplikacji: **Konto → Połączenie z cTraderem…** (⌥⌘L). Wklej Client ID i Client Secret, kliknij **Zaloguj przez cTrader** i zgódź się w przeglądarce (zakres „trading”).
3. Aplikacja wybiera najpierw konto **demo**. Inne konto można wybrać w tym samym oknie albo w menu Konto.
4. **Backtest → Backtest na prawdziwych danych** pobiera 2 lata historii (kilka minut, z limitem 5 zapytań/s) i zapisuje raport.

## Struktura

| Katalog | Zawartość |
|---|---|
| `shared/fx.js` | pary, pipsy, koszty, wskaźniki, ocena, filtr H4, SL/TP — **ten sam kod na żywo i w backteście** |
| `shared/strategies.js` | strategie (Swing H4, scalping M5, scalping M5 v2, wybicie londyńskie) i limit kosztów — też wspólne dla życia, dziennika i backtestu |
| `shared/market.js` | godziny rynku, sesje, kalendarz makro i wyciszanie |
| `shared/trailing.js` | trailing stop (break-even, potem ATR za ceną) — wspólny dla handlu, dziennika i backtestu |
| `shared/backtest.js` | backtest, CSV i README z wynikami |
| `web/` | dashboard: `core.js` (rynek, świece, sygnały), `verdict.js` (agenci i werdykty), `journal.js` (dziennik), `layout.js` (okna paneli), `panels/*.js` (14 paneli; wykres z interwałem 4h), `app.js` (start) |
| `server/` | wersja bez okna na serwer (VPS z Linuxem, praca całą dobę, handel tylko na demo): instrukcja w `server/README.md` |
| `macos/` | aplikacja Electron: `ctrader.js` (klient Open API, JSON przez WebSocket), `oauth.js`, `broker.js`, `calendar.js`, `trader.js` (limity i zlecenia), `backtest-run.js`, `updater.js`, okno `trade.html` |

## Uruchomienie ze źródeł

```bash
cd macos
npm install
npm start            # uruchomienie
npm test             # testy bez sieci (logika, atrapa serwera cTrader, handel)
npm run build:mac    # paczki .app (Apple Silicon i Intel) w macos/out/
```

Sam dashboard w przeglądarce (tylko symulacja): `web/build.sh /tmp/fx.html && open /tmp/fx.html`.

Test w Electronie bez sieci: `SG_SMOKE=/tmp/x.png SG_SMOKE_BT=1 npm start` (zrzut ekranu, backtest na symulacji, wyjście).

## Aktualizacje

Po każdym merge'u PR do `main` workflow **Wydanie macOS** testuje, buduje paczki, podpisuje je ad-hoc i publikuje GitHub Release `v1.0.<numer>` z plikami `Signal-Grid-FX-macOS-arm64.zip` i `Signal-Grid-FX-macOS-x64.zip`. Przy każdym PR działa workflow **Testy**.

Aplikacja sprawdza najnowsze wydanie przy starcie i co 6 godzin (menu **Aktualizacje**), pobiera je w tle i instaluje przy ponownym uruchomieniu. Repozytorium jest prywatne, więc potrzebny jest token: **Aktualizacje → Token GitHub…** (fine-grained, tylko to repo, **Contents: Read-only**). Pierwszą wersję trzeba raz odblokować (`macos/INSTALACJA.txt`).

## Co jest sprawdzone, a co nie

- **Sprawdzone testami bez sieci**: wskaźniki i ocena, SL/TP, pipsy i prowizja, godziny rynku i sesje (z czasem letnim), wyciszanie makro, backtest (wejście po ask, SL przed TP w tej samej świecy, koszty), dziennik (KUP i SPRZEDAJ, rozliczenie po przerwie), klient cTrader i logowanie OAuth na atrapie serwera, limity handlu, kolejność demo → potwierdzanie → automat, STOP.
- **Jeszcze niesprawdzone na prawdziwym serwerze cTrader**: połączenie, pobieranie historii i zlecenia na koncie demo. Wymaga Client ID/Secret i pierwszego uruchomienia na Macu.
- **Scalping (obie wersje) i wybicie londyńskie** są sprawdzone tylko testami na danych sztucznych (reguły, godziny z czasem letnim, koszty, wyjście po czasie). Parametry to założenia. Przy scalpingu koszty są szczególnie ważne, a stały spread w backteście raczej zawyża wynik.
- **Trailing stop** jest sprawdzony testami na atrapie (reguła, kolejność w świecy, dziennik, wysyłanie nowego SL z niezmienionym TP, odstęp 5 s, błędy brokera). Na prawdziwym serwerze cTrader jeszcze nie, bo aplikacja Open API czeka na zatwierdzenie.
- **Przewaga sygnałów jest nieznana**. Najpierw backtest na prawdziwych danych i co najmniej 30 rozliczonych transakcji w dzienniku, potem konto demo.
