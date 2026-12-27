# Architektura

```mermaid
sequenceDiagram
    participant G as Gra w przeglądarce
    participant W as Weryfikator
    participant K as Kontrakt Kopalnia
    participant T as Token Okruch
    G->>W: adres gracza
    W-->>G: identyfikator przebiegu i seed
    G->>G: 180 s gry, zapis sterowania
    G->>W: zapis, wynik, skrót stanu
    W->>W: odtworzenie przebiegu
    W->>W: porównanie wyniku i stanu
    W->>W: ocena ruchu celownika
    W-->>G: podpisany bon
    G->>K: bon i podpis
    K->>K: podpis, termin, jednorazowość, limity
    K->>T: utworzenie tokenów
    T-->>G: OKR
```

## Symulacja

- Świat ma 48 × 24 × 48 m. Skała jest polem gęstości na siatce 96 × 48 × 96 punktów, a powierzchnia powstaje metodą surface nets, dlatego jest gładka.
- Symulacja działa w stałym tempie 60 kroków na sekundę, niezależnie od liczby klatek obrazu.
- Używa tylko dodawania, odejmowania, mnożenia, dzielenia i pierwiastka, które standard ECMAScript definiuje jednoznacznie. Sinus jest liczony własnym wielomianem, bo `Math.sin` może się różnić między przeglądarkami.
- Kąty są liczbami całkowitymi: pełny obrót to 65 536 jednostek.
- Po każdym kroku pozycja i kierunek patrzenia trafiają do 64-bitowego skrótu stanu. Skrót obejmuje też każde kopnięcie i każde pęknięcie kryształu.

## Zapis przebiegu

Zapis zawiera dla każdego kroku obrót, pochylenie i osiem bitów klawiszy. Powtarzające się kroki są łączone. Gra przesyła też skrót stanu co 5 sekund, dzięki czemu weryfikator wskazuje, w którym fragmencie pojawiła się różnica.

## Detektor

Po każdym pęknięciu rdzeń kryształu przeskakuje w inne miejsce. Weryfikator zna jego położenie z odtworzenia, więc mierzy reakcję gracza bez ufania danym z przeglądarki.

| Cecha | Co mierzy |
| --- | --- |
| `reactionMedianMs` | mediana czasu do rozpoczęcia ruchu |
| `reactionSpreadMs` | zmienność tego czasu, z rozstępu międzykwartylowego |
| `centering` | odległość celownika od środka rdzenia |
| `straightness` | stosunek najkrótszej drogi do przebytej |
| `peakShare` | udział największego pojedynczego skoku w całym ruchu |
| `burst` | największy przyrost prędkości względem prędkości szczytowej |
| `constantSpeed` | udział kroków o niezmiennej prędkości obrotu |

Każda cecha daje podejrzenie od 0 do 1. Łączny wynik to `1 − ∏(1 − waga · podejrzenie)`. Od 0,70 nagroda jest odrzucana, jeśli co najmniej dwie cechy mają podejrzenie powyżej 0,5. Pozostałe przebiegi z wynikiem od 0,45 trafiają do ręcznego sprawdzenia, więc jedna cecha nie wystarczy, by uznać gracza za bota. Przy mniej niż sześciu zmianach celu weryfikator nie wydaje oceny.

Ruch myszy trafia do kroku symulacji według czasu zdarzenia (`web/src/hand.js`), a nie według klatki obrazu. Wcześniej przy 30 klatkach na sekundę cały ruch z klatki wchodził w jeden krok, a następny był pusty. Detektor widział wtedy skoki typowe dla programu. Pomiar odtwarza `npm run exp:display`.

## Wspólna grota

Grota jest jedna dla wszystkich i ma 48 miejsc na kryształy. Każda przeglądarka buduje ją z tego samego seeda, a serwer przesyła położenia graczy 12 razy na sekundę przez WebSocket.

Adres nad postacią jest potwierdzony podpisem jednorazowego kodu. Kto nie podpisze, wchodzi jako gość.

Kryształ sadzi się zwykłym przelewem OKR na adres `0x…dEaD`, z którego nikt nie wyda tokenów. Kwota to cena oraz końcówka, w której zapisane są miejsce, rozmiar i kolor (`hall/offer.js`). Nie potrzeba do tego nowego kontraktu. Stan groty wynika wyłącznie z przelewów ułożonych według bloku i numeru zdarzenia (`hall/ledger.js`), więc każdy może go odtworzyć bez zaufania do serwera. Gdy dwie osoby wybiorą to samo miejsce, dostaje je pierwszy przelew, a drugi kryształ rośnie w najbliższym wolnym.

Serwer przyjmuje zakup po sprawdzeniu przelewu w łańcuchu, a przy starcie czyta historię od bloku wdrożenia.

## Targ okazów

Za każdy potwierdzony i wypłacony przebieg gracz może odebrać jeden okaz, czyli niepowtarzalny token ERC-721 z kontraktu `Targ`. Kontrakt sprawdza ten sam bon, którym wypłacono OKR, więc okazu nie da się wymyślić. Rzadkość, odmiana i czystość wynikają ze skrótu identyfikatora i zapisu przebiegu, a obraz i opis okazu tworzy sam kontrakt.

| Działanie | Zasady |
| --- | --- |
| Sprzedaż | sprzedający dostaje 95% ceny, znalazca 3%, a 2% trafia na adres `0x…dEaD` |
| Pożyczka pod zastaw | właściciel podaje kwotę, opłatę i termin, a inny gracz ją udziela |
| Spłata | dług można spłacić także po terminie, dopóki okaz nie został przejęty |
| Przejęcie | po terminie pożyczkodawca może zabrać okaz |

Zastawionego okazu nie można sprzedać ani przekazać. Kupujący i pożyczkodawca podają warunki, na które się zgadzają, więc ich zmiana w ostatniej chwili unieważnia transakcję. Kontrakt nie przechowuje tokenów i nie ma właściciela, który mógłby coś zmienić.

`Targ` korzysta z działającej już kopalni i tokena. Nie wymaga ich ponownego wdrożenia.

## Zapisy w IPFS

Przy odbiorze okazu zapis przebiegu staje się publiczny. Jego adres to CIDv1, czyli skrót SHA-256 treści, taki sam, jaki nadaje program IPFS Kubo. Skrót jest w kontrakcie, więc nie ma znaczenia, od kogo pochodzi plik: gra porównuje go z łańcuchem i odrzuca zmieniony.

Serwer trzyma kopię w `data/server/ipfs`. Jeśli na tym samym komputerze działa IPFS Desktop lub Kubo, dodaje ją też do sieci IPFS. Bez takiego węzła zapis jest dostępny tylko z serwera gry.

„Zobacz, jak go wykopano” pobiera zapis, sprawdza skrót i odtwarza całą grę w 3D. Na końcu porównuje wynik z zapisanym w łańcuchu.

## Gogle VR

Wspólną grotę można zwiedzać w goglach zgodnych z WebXR. Lewa gałka służy do chodzenia w kierunku patrzenia, prawa do obrotu o 30 stopni, a spust do powitania. Zakupy robi się na ekranie. Przeglądarka udostępnia gogle tylko pod adresem `localhost` lub przez HTTPS.

## Bezpieczeństwo

| Zagrożenie | Zabezpieczenie |
| --- | --- |
| Podszycie się pod cudzy adres w grocie | podpis jednorazowego kodu z adresem gry |
| Kryształ bez zapłaty | serwer czyta przelew z łańcucha |
| Okaz bez gry lub z zawyżonym wynikiem | podpis weryfikatora i wypłacony przebieg, jeden okaz na przebieg |
| Zmiana ceny tuż przed zakupem | kupujący podaje cenę, na którą się zgadza |
| Sprzedaż zastawionego okazu | kontrakt blokuje przekazanie do spłaty |
| Podmiana zapisu przebiegu | porównanie SHA-256 i Keccak-256 z łańcuchem |
| Teleportacja lub zalewanie wiadomościami | limity prędkości, rozmiaru i liczby wiadomości |
| Zawyżony wynik | serwer liczy wynik sam |
| Zmieniony zapis | niezgodny skrót stanu |
| Wybór łatwej jaskini | seed losuje serwer |
| Przyspieszona gra | porównanie długości zapisu z czasem od startu |
| Ponowne zgłoszenie | przebieg można zgłosić raz |
| Podwójna wypłata | kontrakt zapamiętuje identyfikator |
| Kradzież bonu | adres gracza jest częścią podpisu EIP-712 |
| Bon z innej sieci | identyfikator sieci i adres kontraktu są częścią podpisu |
| Przejęcie klucza weryfikatora | limity na przebieg, gracza i dobę, pauza oraz wymiana klucza |
| Przeciążenie serwera | limit rozmiaru zgłoszenia, kolejka i limit czasu weryfikacji |
