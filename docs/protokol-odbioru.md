# Protokół odbioru prototypu

| Kryterium | Wymagane | Wynik | Źródło | Spełnione |
| --- | --- | --- | --- | --- |
| Odtworzenie zgodne z grą | 100% | 200 z 200 | `data/results/replay.json` | tak |
| Zgodność w innych silnikach | 100% | 189 z 189 | `data/results/engines.json` | tak |
| Średni czas weryfikacji | poniżej 9 s | 0,133 s | `data/results/replay.json` | tak |
| Zablokowane oszustwa w grze | 100% | 330 z 330 | `data/results/attacks.json` | tak |
| Zablokowane oszustwa w grocie | 100% | 180 z 180 | `data/results/hall.json` | tak |
| Grota odtworzona z łańcucha | 100% | 48 z 48 | `data/results/hall.json` | tak |
| Opóźnienie ruchu przy 32 osobach, 95. percentyl | poniżej 100 ms | 85 ms | `data/results/hall.json` | tak |
| Wykrycie botów w każdym profilu | co najmniej 90% | 4 z 5 profili | `data/results/bots.json` | nie |
| Koszt wypłaty | poniżej 100 000 gazu | 122 696 za pierwszą, 87 813 za kolejną | `data/results/gas.json` | częściowo |

Opóźnienie zmierzono na jednym komputerze, bez sieci. Koszt wypłaty dotyczy sieci lokalnej.

Data odbioru: ____________________

Osoba odbierająca: ____________________

Uwagi: ____________________
