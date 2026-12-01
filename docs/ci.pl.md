---
source_sha: "df599ba8680f"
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

CodeQL uruchamia się przy każdym pushu do `betty` i raz w tygodniu. Zestaw testów obciążeniowych działa co noc i na żądanie, nigdy przy pull requeście. Buildy desktopowe i mobilne (`apps.yml`) uruchamiają się przy pushu do `main`, który zmienia `desktop/`, `mobile/` albo ten workflow. Ręczne uruchomienie `ci.yml` domyślnie uruchamia pełny zestaw testów. Jego wejście `only_job` (domyślnie `all`) uruchamia jeden job i nic więcej, a `changes` nadal działa: `test`, `lint`, `lint-frontend`, `build-frontend`, `test-frontend`, `e2e-shards`, `security` albo `docs`. 

Wszystkie pozostałe joby są pomijane, a także `checked-source` i `e2e`, więc częściowe uruchomienie nigdy nie pokazuje zbiorczego wyniku jako zielonego. Job, który potrzebuje artefaktu z pominiętego joba, kończy się błędem, a nie po cichu: `test-frontend` przy sprawdzeniu, że każdy job frontendowy się powiódł, `e2e-shards` przy pobieraniu buildu produkcyjnego z R2.

`frontend-shards` i `e2e` nie mają opcji i działają tylko przy `all`. Częściowe uruchomienie nie jest dowodem dla merge, release ani deployu: 11 z 13 jobów zostaje pominiętych.
