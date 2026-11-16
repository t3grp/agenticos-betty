---
source_sha: "747816acff5d"
---

# Native Automation, Scenario i JTBD: dowody dla slice 4a { #native-automation-scenario-and-jtbd-slice-4a-evidence }

Zgłoszenie: [#122](https://github.com/t3grp/agenticos-betty/issues/122). Przygotowana baza: `8eb329d8b9c2321b182f48130d0053211c9bc5a8`, gałąź `betty-automation-scenario`, po #128. Wzorce sprawdzono względem scalonych PR-ów #124, #125, #127 i #128. Nie wykonano fetch, pull, rebase ani odświeżenia referencji zdalnych.

Zamrożone, tylko do odczytu źródło to `t3grp/Betty/betty-next` w rewizji `d4f90ae06ebcf8078b2b3ee0fc6d708a11167ff2`, odczytane przez `gh api`. Jego trasy używają `TalentPlanningPreBoardUi`, `ScenarioPlanningPreBoardUi` i `JobsToBeDonePreBoardUi`. Natywne trasy to `/betty/automation`, `/betty/scenario` i `/betty/jtbd`.

## Zachowanie źródła i wersji natywnej { #source-and-native-behavior }

Strony zachowują istniejącą powłokę Betty, obsługę zakresu kraju i sektora, bramkę dostępu oraz pomocnicze funkcje Tables oparte na sesji. Rejestr modułów i kroki onboardingu obejmują wszystkie trzy strony. Nieobsługiwane wybory sektora pokazują niedostępne dane, a nie sumy dla kraju pod etykietą sektora.

W zamrożonym źródle Automation otwiera teraz **Metrics Summary**. Jego widoki Overview, Period detail, Career levels i All metrics odczytują dołączoną kostkę danych `sea-fy27-metrics.json.gz`. To źródło obejmuje zakresy geograficzne i branżowe oraz nie ma zatwierdzonego producenta zaimportowanych agregatów. Wersja natywna zachowuje etykiety zakładek i paneli, ale jawnie pokazuje niedostępne dane. Nie kopiuje skoroszytu, nie zastępuje miesięcznych metryk rocznymi wartościami ATP ani nie fabrykuje kostki danych. **To pozostała luka w parytecie danych.**

Rozwijany blok **Previous planning views** w źródle zawiera cztery starsze zakładki Talent Planning. Wersja natywna zachowuje ten blok oraz zakładki Headcount & ATP, Reinvention Partners, Attrition i Lever Owners. Scenario zachowuje Programme oraz Headcount model. JTBD używa bezpiecznych kluczy sekcji źródła, tytułów, liczników i kolejności sekcji źródła dla swoich głównych zakładek. Zagnieżdżone elementy sterujące pipeline'em używają FY27 Q1–Q4 oraz FY28 & beyond.

### Mapowanie paneli { #panel-mapping }

| Moduł | Panel lub kontrolki źródła | Natywne dane zagregowane lub granica |
| --- | --- | --- |
| Automation | Metrics Summary; Planning scope; Workforce trajectory · FTE; Career mix · ending FTE; Joiners and exits by period · FTE; Attrition by career level · FTE; Period detail; Career-level detail; Fiscal year summary | Jawne stany braku producenta dla dołączonej kostki danych skoroszytu |
| Automation | FY27 affordable ceiling; fiscal headcount | `agg_planning_native.atpKpis`, najnowsze źródło ATP dla kraju, z osobnymi komórkami FY25/FY26/FY27 |
| Automation | Affordable ceiling: carried versus new | Bezpieczne FY27 Ending FTE minus zatwierdzone Total Joiners, plus Total Joiners; zależne małe szacunki pozostają ukryte |
| Automation | ATP workforce bridge | Niedostępne: zatwierdzone API bazy planowania nie ma producenta zaimportowanych agregatów |
| Automation | Reinvention Partners | `partnerFte`, zagregowany Ending FTE według partnera i okresu fiskalnego |
| Automation | Attrition | `partnerAttrition`, najnowsza migawka kraju i najmniej szczegółowy niepokrywający się poziom; trzymiesięczne stopy ważone liczbą osób |
| Automation | FY27 lever mix; Joiner flow; Joiners by lever | Bezpieczne skalarne udziały `m5.levers`; lokalny cel przyjęć; alokacja największych reszt ze źródła |
| Automation | Exits being replaced | Udziały dobrowolnych i niedobrowolnych lub nieregularnych odejść z bezpiecznej sumy i liczników dobrowolnych odejść |
| Automation | Lever Owners; named exit and role details | Wykluczone rekordy osobowe i indywidualne |
| Scenario | Strategy and executive summary; Business perspective | Odwołania narracyjne zawierające nazwane konta lub osoby są wykluczone |
| Scenario | The plan; Client asks; Big bets; Market positioning; Programme tracker | Jawne stany braku producenta; prośby, duże zakłady i pozycjonowanie są też oczekujące w zamrożonym źródle |
| Scenario | Skills needed; People short, by skill set | Istniejący `agg_readiness_native`; unikalne wiersze capability, bezpieczne zaimportowane `demand_gap`, z zachowaniem ukrywania liczników wspierających |
| Scenario | Build / Buy / Borrow / Rent split | Bezpieczny zaimportowany podział pięciu dźwigni, w tym udział Bot ze źródła |
| Scenario | SWOT scenarios | Brak zaimportowanego bezpiecznego producenta skalarów; surowa narracja i indywidualne scenariusze pozostają wykluczone |
| Scenario | DDSS candidate coverage | Istniejący `agg_ddss_native.clusterGap`; role ze zgłoszonymi kandydatami nie są potwierdzonymi obsadzeniami ani gotową zdolnością |
| Scenario | Estimated roles with candidates; Mix-weighted lead time; lever-to-outcome flow; Coverage by lever; Demand by skill cluster | Zamrożone liczbowe wzory symulatora zastosowane do bezpiecznych agregatów wejściowych; pochodne małe komórki są łączone i ukrywane |
| Scenario | Future workforce pyramid | Bieżące liczby w karierze, w kolejności pasm menedżerskich źródła; SG ponownie używa `agg_sg_landscape_career`, TH/MY/ID używają nowego wycinka `currentPyramid` |
| Scenario | Scenario cost; Budget by quarter | Niedostępne bez zaimportowanej serii budżetu; nie wymyśla się waluty ani wydatków |
| Scenario | Lever sliders; Balanced, Build-led, Speed-to-market, Cost-guarded presets; horizon; attrition; hiring delay; confidence | Tylko stan klienta; rebalansowanie w źródle utrzymuje wszystkie pięć udziałów na 100%; zmiany zakresu resetują eksplorację |
| JTBD | Theme map | Bezpieczne zagregowane liczby tematów według sekcji źródła; bez indywidualnego grafu tematów ani nazwanych rekordów właścicielskich |
| JTBD | Pipeline by theme | Ścisłe sumy transakcji z ceną według bezpiecznej sekcji, tematu i faktycznego horyzontu; ciągi MOU/TBC bez ceny nie stają się transakcjami o wartości zero |
| JTBD | Skill priorities by delivery domain; People by priority | Jawne stany braku producenta dla priorytetów SEA Future Skills i wyprowadzonej docelowej liczby osób M7 |
| JTBD | Theme cards; sponsors; teams; named deals; Jump to theme drawer | Wykluczone rekordy indywidualne i nazwane |

Bieżącą bazę zasobów ludzkich prześledzono w `build-landscape-section.ts` i `m1-compat-rows.ts`. Bieżące liczniki zajmują dwie pierwsze komórki piramidy; cele ATP dodają trzecią komórkę. Wersja natywna nie projektuje po raz drugi FY27 ending FTE. Nieużywany wynik przyszłej piramidy ATP został usunięty.

Liczniki mają postać liczb całkowitych z separatorami tysięcy. Wskaźniki i udziały podaje się w procentach z jednym miejscem po przecinku. Pipeline używa skróconego zapisu USD z co najwyżej jednym miejscem po przecinku, na przykład `$150M`. Czas realizacji podaje się w tygodniach z co najwyżej jednym miejscem po przecinku. Wartości brakujące i wstrzymane pozostają rozdzielone. Wyniki scenariusza są szacunkami z pokrycia kandydatami, a nie obsadzeniami. Dane wejściowe nie tworzą magazynu, żądań zapisu ani nowej trwałości danych.

## Nowa tabela agregatów { #new-aggregate-table }

`agg_planning_native` stanie się **Betty · agg_planning_native** dopiero po osobno autoryzowanym imporcie. To jedyna nowa definicja tabeli. Wszystkie 109 istniejących definicji oraz mapowanie wykluczonych źródeł pozostają bez zmian.

| Slice | Zawartość agregatu |
| --- | --- |
| `atpKpis` | Stany osobowe ATP według kraju oraz liczba przyjęć i odejść według okresu fiskalnego |
| `atpRates` | Zatwierdzone stopy odejść ATP, oparte na bezpiecznych licznikach i zamrożonym kontrakcie jednostek źródła |
| `partnerFte` | Ending FTE według partnera reinwencji i okresu fiskalnego |
| `partnerAttrition` | Trzymiesięczne stopy odejść dobrowolnych i niedobrowolnych, oparte na stanach osobowych |
| `currentPyramid` | Bieżące liczby pracowników w pasmach kariery dla TH, MY i ID; Singapur używa istniejącego agregatu kariery |
| `levers` | Udziały procentowe Build, Buy, Borrow, Rent i Bot; bez właściciela i bez dowolnego ładunku ze źródła |
| `themeMap` | Bezpieczne liczby tematów według sekcji, tytuły i kolejność źródła |
| `pipelineThemes` | Liczby transakcji z ceną i sumy w dolarach według sekcji, tematu i horyzontu; bez ciągów transakcji |

Liczby poniżej pięciu, także zero, trafiają do `Other (<5 each)`. Pula jest publikowana tylko przy pięciu lub więcej. Pula bez kwalifikacji powoduje wtórne ukrycie w obrębie własnej grupy metryk. Nieznane liczniki wspierające też wstrzymują zależne wartości. Wskaźniki i kwoty podlegają ukrywaniu liczników. Sumy nadrzędne ATP ani małe dopełnienia odejść (łącznie minus dobrowolne) nie mogą przywrócić ukrytych komórek. Nie ma flagi wstrzymania dla całej tabeli.

Ogony Top-N ograniczają wynik przed stronicowaniem w Tables: do dwunastu grup na rodzinę liczników oraz do sześciu sekcji JTBD i sześciu tematów na sekcję lub okno, z bezpiecznymi grupami zbiorczymi. SELECT nie zawiera średników i ma zachowawcze zabezpieczenia: 90 000 bajtów na zserializowany rekord oraz 1000 rekordów. Klucze rekordów są skrótami zredagowanych ładunków. Znaczniki migawek kraju oznaczają też puste importy, więc zachowane stare rekordy nie stają się bieżącymi danymi.

## Syntetyczne zrzuty ekranu { #synthetic-screenshots }

Wszystkie 20 pełnostronicowych plików PNG renderuje rzeczywiste komponenty źródła i wersji natywnej z wymyślonymi danymi oraz widocznymi banerami danych syntetycznych. Źródła nie sklonowano ani nie zmodyfikowano w jego repozytorium. Pliki źródłowe odczytano przez `gh api` do ignorowanego katalogu roboczego zrzutów. Zrzuty wersji natywnej zawierają prawdziwą powłokę Betty i kontrolkę zakresu, a hooki zapytań dostarczają wymyślone fikstury agregatów. Odczyty danych źródła zwracają wymyślone odpowiedzi. Nie testowano uwierzytelniania ani dostępu produkcyjnego.

Zrzuty zgodnie ustawiają przykładowe liczby ATP, JTBD, DDSS i bieżącej kariery tam, gdzie panele współdzielą dane wejściowe. Fikstura Programme ze źródła dostarcza też wymyślone luki w capability. Pokazują natywne stany braku producenta i prezentacje tabel agregatów. Nie potwierdzają pełnej zgodności wizualnej z wykresami źródła, opcjonalnymi panelami narracyjnymi ani danymi na żywo.

| Widok | Źródło 1440 | Natywna 1440 | Źródło 390 | Natywna 390 |
| --- | --- | --- | --- | --- |
| Automation: Metrics Summary | [Źródło](source-automation-1440.png) | [Natywna](native-automation-1440.png) | [Źródło](source-automation-390.png) | [Natywna](native-automation-390.png) |
| Automation: previous planning views | [Źródło](source-legacy-1440.png) | [Natywna](native-legacy-1440.png) | [Źródło](source-legacy-390.png) | [Natywna](native-legacy-390.png) |
| Scenario: Programme | [Źródło](source-scenario-1440.png) | [Natywna](native-scenario-1440.png) | [Źródło](source-scenario-390.png) | [Natywna](native-scenario-390.png) |
| Scenario: Headcount model | [Źródło](source-headcount-1440.png) | [Natywna](native-headcount-1440.png) | [Źródło](source-headcount-390.png) | [Natywna](native-headcount-390.png) |
| JTBD: sekcja źródła | [Źródło](source-jtbd-1440.png) | [Natywna](native-jtbd-1440.png) | [Źródło](source-jtbd-390.png) | [Natywna](native-jtbd-390.png) |

Wywołania zrzutów ekranu podglądu T3 wielokrotnie przekraczały limit czasu z komunikatem `Preview automation snapshot timed out after 15000ms.` Ostateczne zrzuty wykonano w izolowanym headless Chrome. Wszystkie 20 końcowych stron nie miało błędów strony ani przepełnienia dokumentu przy żądanych szerokościach CSS. Sprawdzono szerokości PNG. Serwer podglądu, pliki pomocnicze, zależności i logi pozostają poza commitem.

## Weryfikacja i granice { #verification-and-boundaries }

- 27 ukierunkowanych testów frontendu przeszło w plikach adaptera planowania, renderera i rejestru modułów. Końcowa regresja adaptera zachowuje zaimportowaną lukę, która różni się od przeliczonego odejmowania, i odrzuca brakującą lukę.
- 31 sprawdzeń PGlite przeszło. Ponad 2000 kategorii źródła i grup partnerów daje 102 rekordy, a największy syntetyczny rekord ma 478 bajtów. Przypadki obejmują małą komórkę wśród dużych, kwalifikujące się pule, wtórne ukrywanie, izolację kraju, nieaktualne migawki, brakujące liczniki wspierające, zależne stopy i ceny, dopełnienia, bieżącą bazę zasobów ludzkich, ogony Top-N oraz odrzucenie zbyt dużego rekordu.
- Sprawdzenia zakresowe ESLint, Prettier, TypeScript i Ruff dla wrappera Pythona przeszły. Istniejące wpisy SQL porównano strukturalnie z przygotowaną bazą. Nowe SELECT nie zawiera średników. `git diff --check` przeszedł.
- Globalna kontrola i18n nadal zgłasza 46 istniejących ustaleń w niezmienionym pliku `frontend/src/app/[locale]/(dashboard)/dev/components/page.tsx`, bez ustaleń Betty. Tych plików nie zmieniano. Pełnych zestawów testów nie uruchomiono lokalnie. Dowody CI należą do wypchniętego commita i są podawane osobno.

Przegląd nadrzędny poprawił widok wejścia Metrics Summary, zakładki i kolejność sekcji JTBD, ponowne zrównoważenie levers, domyślne wartości modelu źródła i pewność, bazę zasobów ludzkich (bieżącą i przyszłą), stopy przy nieznanych licznikach, dopełnienia odejść oraz kontrakt zaimportowanej luki popytu. Ten dowód to lokalna weryfikacja syntetyczna, a nie akceptacja przełożonego ani danych na żywo.

Nie zawiera importu na żywo, działania serwera BettyOS, wdrożenia, scalenia, publikacji, zmiany uwierzytelniania, zmiany uprawnień, zmiany istniejącego schematu, danych klientów ani danych osobowych. Pełny parytet danych nadal wymaga zatwierdzonych producentów agregatów dla wyraźnie niedostępnych paneli.
