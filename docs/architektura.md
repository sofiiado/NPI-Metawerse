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

## Bezpieczeństwo

| Zagrożenie | Zabezpieczenie |
| --- | --- |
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
