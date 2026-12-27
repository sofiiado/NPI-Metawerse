# Głębia

Kopalnia 3D w przeglądarce, w której nagrodę w tokenach dostaje się dopiero po odtworzeniu i sprawdzeniu całej rozgrywki.

![Podziemne jezioro](docs/media/jezioro.jpg)

Gracz ma trzy minuty. Drąży skałę, szuka złóż i rozbija kryształy, celując w ich ruchomy rdzeń. Gra zapisuje samo sterowanie. Weryfikator odtwarza z niego przebieg krok po kroku, sam liczy wynik i ocenia, czy grał człowiek. Dopiero wtedy podpisuje bon, za który kontrakt wypłaca tokeny Okruch (OKR).

Tokeny działają na sieci testowej i nie mają wartości pieniężnej.

## Uruchomienie

Potrzebny jest Node.js 20.19 lub nowszy.

```bash
npm install
npm run demo
```

Polecenie uruchamia lokalną sieć, wdraża kontrakty i otwiera grę pod adresem http://localhost:8787. Portfel nie jest potrzebny: bez MetaMaska gra tworzy portfel testowy w przeglądarce, a opłatę za wypłatę pokrywa serwer.

### MetaMask

Gdy MetaMask jest zainstalowany, przycisk „Połącz MetaMask” w menu prosi o zgodę i dodaje właściwą sieć albo na nią przełącza. Przy kolejnych wizytach gra łączy się sama. „Odłącz” wyłącza samoczynne łączenie, a „Graj bez MetaMaska” uruchamia grę z portfelem testowym.

### Sieć Sepolia

1. Skopiuj `.env.example` do `.env`.
2. Wpisz klucze trzech osobnych portfeli testowych. `OWNER_KEY` i `RELAYER_KEY` potrzebują testowego ETH z kranu.
3. Uruchom `npm run build`, `npm run deploy` i `npm run server`.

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

## Struktura

| Katalog | Zawartość |
| --- | --- |
| `sim/` | deterministyczna symulacja: jaskinia, ruch, kopanie, zapis sterowania |
| `detector/` | cechy ruchu i reguły wykrywania botów |
| `verifier/` | odtwarzanie przebiegu, serwer, podpisywanie bonów |
| `contracts/` | token `Okruch` i kontrakt wypłat `Kopalnia` |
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
npm run exp:humans
```

`exp:engines` wymaga przeglądarki: `npx playwright install chromium`.

Najważniejsze wyniki są w `data/results/*.json`, a dane dla każdej próby w plikach `.csv`.

## Znane ograniczenia

- Bot naśladujący ludzki ruch przechodzi przez detektor. Straty ograniczają wtedy limity dzienne w kontrakcie.
- Odsetek fałszywych alarmów u ludzi nie jest jeszcze zmierzony. Protokół badania: `docs/protokol-badania.md`.
- Weryfikator jest jeden i trzeba mu zaufać. Każdy, kto ma zapis przebiegu, może jednak sprawdzić jego decyzję poleceniem `npm run audit`.
- Sesje serwera są trzymane w pamięci i znikają po jego restarcie.
