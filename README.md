# Głębia

Kopalnia 3D w przeglądarce, w której nagrodę w tokenach dostaje się dopiero po odtworzeniu i sprawdzeniu całej rozgrywki.

![Podziemne jezioro](docs/media/jezioro.jpg)

Gracz ma trzy minuty. Drąży skałę, szuka złóż i rozbija kryształy, celując w ich ruchomy rdzeń. Gra zapisuje samo sterowanie. Weryfikator odtwarza z niego przebieg krok po kroku, sam liczy wynik i ocenia, czy grał człowiek. Dopiero wtedy podpisuje bon, za który kontrakt wypłaca tokeny Okruch (OKR).

Tokeny mają w tym świecie zastosowanie. We wspólnej grocie, w której gracze widzą się nawzajem i rozmawiają, można za OKR posadzić kryształ albo kupić okaz wykopany przez kogoś innego. Okaz to niepowtarzalny token, który można sprzedać lub zastawić, żeby pożyczyć OKR od innego gracza.

![Okazy na sprzedaż we wspólnej grocie, gracze testowi](docs/media/targ.jpg)

Tokeny działają na sieci testowej i nie mają wartości pieniężnej.

## Uruchomienie

Potrzebny jest Node.js 20.19 lub nowszy.

```bash
npm ci
npm run demo
```

Polecenie uruchamia lokalną sieć, wdraża kontrakty i otwiera grę pod adresem http://localhost:8787. Portfel nie jest potrzebny: bez MetaMaska gra tworzy portfel testowy w przeglądarce, a opłatę za wypłatę pokrywa serwer.

### MetaMask

Gdy MetaMask jest zainstalowany, przycisk „Połącz MetaMask” w menu prosi o zgodę i dodaje właściwą sieć albo na nią przełącza. Przy kolejnych wizytach gra łączy się sama. „Odłącz” wyłącza samoczynne łączenie, a „Graj bez MetaMaska” uruchamia grę z portfelem testowym.

### Wspólna grota

Przycisk „Wspólna grota” jest w menu. Najprościej sprawdzić ją w dwóch oknach przeglądarki, z których jedno jest w trybie prywatnym. Osoby w tej samej sieci domowej mogą wejść pod adresem `http://<adres IP komputera z serwerem>:8787`, jeśli zapora na to pozwala.

Do sadzenia potrzebne są OKR z kopalni. W sieci Sepolia przelew zatwierdza się w MetaMasku i płaci za niego testowym ETH. W sieci lokalnej wystarcza portfel testowy.

### Targ okazów

1. Zagraj i odbierz tokeny, a potem wybierz „Zachowaj okaz”.
2. W dziale „Moje okazy” wystaw okaz na sprzedaż albo poproś o pożyczkę pod zastaw.
3. Oferty stoją na postumentach w grocie. Widać je też po wybraniu „Targ okazów” w menu.
4. „Zobacz, jak go wykopano” odtwarza grę, z której pochodzi okaz.

Odebranie okazu upublicznia zapis sterowania z tej gry. Zapis trafia też do sieci IPFS, jeśli na komputerze z serwerem działa [IPFS Desktop](https://docs.ipfs.tech/install/ipfs-desktop/).

### Gogle VR

Po wejściu do groty naciśnij Esc i wybierz „Zwiedzaj w goglach VR”. Przycisk pojawia się, gdy przeglądarka widzi gogle.

### Aktualizacja

```bash
npm run update
```

Polecenie pobiera zmiany, instaluje pakiety dokładnie w wersjach z `package-lock.json` i buduje grę. Przedtem zatrzymaj serwer.

### Sieć Sepolia

1. Skopiuj `.env.example` do `.env`.
2. Wpisz klucze trzech osobnych portfeli testowych. `OWNER_KEY` i `RELAYER_KEY` potrzebują testowego ETH z kranu.
3. Uruchom `npm run build`, `npm run deploy`, `npm run deploy:targ` i `npm run server`.

Jeśli kopalnia jest już wdrożona, wystarczy samo `npm run deploy:targ`. Dotychczasowe tokeny zachowują ważność.

Jeśli klucz weryfikatora mógł zobaczyć ktoś obcy, uruchom `npm run rotate` i ponownie `npm run server`. Polecenie tworzy nowy klucz, wpisuje go do `.env` i zmienia weryfikatora w kontrakcie, więc bony podpisane starym kluczem przestają działać.

Nie używaj kluczy portfela, na którym są prawdziwe środki.

## Sterowanie

| Klawisz | Działanie |
| --- | --- |
| W A S D | ruch |
| Mysz | rozglądanie |
| Lewy przycisk | kopanie |
| Q | impuls odsłaniający ukryte złoża |
| Spacja, Shift | skok, bieg |
| Esc | przerwa |
| E, T, F, Enter | w grocie: wybór, targ, powitanie, rozmowa |

## Struktura

| Katalog | Zawartość |
| --- | --- |
| `sim/` | deterministyczna symulacja: jaskinia, ruch, kopanie, zapis sterowania |
| `detector/` | cechy ruchu i reguły wykrywania botów |
| `verifier/` | odtwarzanie przebiegu, serwer, podpisywanie bonów |
| `hall/` | wspólna grota: miejsca, ceny i odczyt kryształów z przelewów |
| `market/` | cechy okazów i adresy zapisów w IPFS |
| `contracts/` | token `Okruch`, kontrakt wypłat `Kopalnia` i `Targ` okazów |
| `web/` | gra w Three.js |
| `bots/` | pięć profili botów do badań |
| `experiments/` | skrypty pomiarowe |
| `data/results/` | surowe wyniki pomiarów |
| `data/humans/` | zapisy rozgrywek ludzi |
| `docs/` | architektura, protokół badania, zdjęcia i nagranie |

## Testy i pomiary

```bash
npm run compile
npm test
npm run exp:replay
npm run exp:engines
npm run exp:bots
npm run exp:attacks
npm run exp:gas
npm run exp:display
npm run exp:hall
npm run exp:market
npm run exp:storage
npm run exp:vr
npm run exp:humans
```

`exp:engines` wymaga przeglądarki: `npx playwright install chromium`. Jeśli w systemie są programy `js115` (SpiderMonkey, silnik Firefoksa) i `jsc` (JavaScriptCore, silnik Safari), skrypt sprawdza też je.

`exp:storage` wymaga programu [Kubo](https://github.com/ipfs/kubo/releases) (`ipfs`), a jego położenie można podać w zmiennej `IPFS`. `exp:vr` używa emulatora gogli Meta Quest 3 i wymaga wcześniejszego `npm run build`.

Najważniejsze wyniki są w `data/results/*.json`, a dane dla każdej próby w plikach `.csv`.

## Znane ograniczenia

- Bot naśladujący ludzki ruch przechodzi przez detektor. Straty ograniczają wtedy limity dzienne w kontrakcie.
- Odsetka fałszywych alarmów u ludzi nie mierzono. To dalszy krok, a gotowy protokół jest w `docs/protokol-badania.md`.
- Posadzonego kryształu nie można odsprzedać, a miejsc w grocie jest 48. Sprzedawać można okazy.
- Tryb VR sprawdzono tylko na emulatorze gogli.
- Bez węzła IPFS zapisy okazów są dostępne wyłącznie z serwera gry.
- Ceny i warunki pożyczek ustalają gracze. Gra nie wycenia okazów i nie chroni przed złą umową.
- Rozmowy w grocie nie są moderowane ani zapisywane.
- Weryfikator jest jeden i trzeba mu zaufać. Każdy, kto ma zapis przebiegu, może jednak sprawdzić jego decyzję poleceniem `npm run audit`.
- Sesje serwera są trzymane w pamięci i znikają po jego restarcie.
