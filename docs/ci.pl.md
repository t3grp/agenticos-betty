---
source_sha: "db217dca125e"
---

# CI: co uruchamia się kiedy { #ci-what-runs-when }

Każde uruchomienie CI zaczyna się od jednego zdarzenia, a to zdarzenie decyduje, co się uruchomi.

## Pull requesty { #pull-requests }

Pull request uruchamia jedno zadanie, `quick-check`, i to tylko wtedy, gdy ma etykietę `quick-check`. Zadanie wykonuje `make lint-backend`, `make lint-frontend` oraz testy, które sprawdzają pliki workflow. Jego wynik trafia do pull requesta, a osoba scalająca czyta go jako pierwsza. Zadanie startuje wyłącznie przy zdarzeniu nadania etykiety, więc aby uruchomić je ponownie na nowszym commicie, etykietę usuwa się i dodaje z powrotem.

## Po scaleniu { #after-a-merge }

Pełny zestaw testów na `betty` musi być zielony po każdym scaleniu. Jeśli jest czerwony, scalenie wycofuje się albo naprawia, zanim scali się cokolwiek innego.

## Pushe do betty { #pushes-to-betty }

Każdy push do `betty` uruchamia pełny zestaw testów. Nowszy push anuluje uruchomienie, które zastępuje. Push, który zmienia tylko dokumentację (`docs/`, `mkdocs.yml` albo `*.md` w katalogu głównym), nie uruchamia niczego.

## Tagi wydań i wdrożenia { #release-tags-and-deploys }

Tag `v*` uruchamia pełny zestaw testów. Wdrożenie wymaga zielonego pełnego zestawu dla wdrażanego commita: zadanie wdrożenia odczytuje najnowsze zakończone uruchomienie dla tego commita i zatrzymuje się, jeśli to uruchomienie nie zakończyło się sukcesem.

## Pozostałe workflow { #other-workflows }

CodeQL uruchamia się przy każdym pushu do `betty` i raz w tygodniu. Zestaw testów obciążeniowych działa co noc i na żądanie, nigdy przy pull requeście. Buildy desktopowe i mobilne (`apps.yml`) uruchamiają się przy pushu do `main`, który zmienia `desktop/`, `mobile/` albo ten workflow. Ręczne uruchomienie `ci.yml` uruchamia pełny zestaw testów.
