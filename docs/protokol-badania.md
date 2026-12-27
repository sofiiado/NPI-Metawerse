# Protokół badania z ludźmi

Badanie jest dalszym krokiem i nie należy do kryteriów akceptacji prototypu.

Cel: zmierzyć, jak często detektor myli człowieka z botem, oraz sprawdzić płynność gry na prawdziwych komputerach.

## Przygotowanie

- Co najmniej 10 osób, po 3 przebiegi każda. Dopiero około 60 przebiegów bez fałszywego alarmu pozwala twierdzić, że odsetek alarmów nie przekracza 6% przy poziomie ufności 95%.
- Mysz, a nie gładzik. Jeśli ktoś gra na gładziku, zanotuj to osobno.
- Każda osoba zgadza się na użycie zapisu w raporcie. Zapis zawiera ruchy sterowania, rozmiar okna i nazwę przeglądarki, bez imienia i adresu portfela.

## Przebieg

1. Uczestnik gra jedną próbę na rozgrzewkę, której nie zapisujecie.
2. Gra trzy pełne przebiegi po 180 sekund.
3. Po każdym klika „Kopiuj zapis do badań” i wkleja zawartość do pliku `data/humans/osoba01-1.json`, potem `osoba01-2.json` i tak dalej.
4. Zanotujcie model komputera, kartę graficzną i mysz w `data/humans/sprzet.csv`.

## Analiza

`npm run exp:humans` odtwarza wszystkie zapisy i tworzy `data/results/humans.csv` oraz `humans.json` z odsetkiem fałszywych alarmów i przedziałem ufności Wilsona.

Nie zmieniajcie progów detektora na podstawie tych samych przebiegów, na których liczycie wynik. Jeśli progi wymagają poprawki, zbierzcie potem nowe zapisy.
