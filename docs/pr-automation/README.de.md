---
source_sha: "747816acff5d"
---

# Native Automation, Scenario und JTBD: Nachweis für Slice 4a { #native-automation-scenario-and-jtbd-slice-4a-evidence }

Issue: [#122](https://github.com/t3grp/agenticos-betty/issues/122). Vorbereitete Basis: `8eb329d8b9c2321b182f48130d0053211c9bc5a8`, Branch `betty-automation-scenario`, nach #128. Die Muster wurden gegen die zusammengeführten PRs #124, #125, #127 und #128 geprüft. Es wurden kein Fetch, kein Pull, kein Rebase und keine Aktualisierung der Remote-Referenzen ausgeführt.

Die eingefrorene, nur lesbare Quelle ist `t3grp/Betty/betty-next` bei `d4f90ae06ebcf8078b2b3ee0fc6d708a11167ff2`, gelesen über `gh api`. Die Routen verwenden `TalentPlanningPreBoardUi`, `ScenarioPlanningPreBoardUi` und `JobsToBeDonePreBoardUi`. Die nativen Routen sind `/betty/automation`, `/betty/scenario` und `/betty/jtbd`.

## Verhalten von Quelle und nativer Version { #source-and-native-behavior }

Die Seiten übernehmen die bestehende Betty-Shell, die Behandlung von Länder- und Sektorbereichen, das Zugangsgate und die sitzungsgestützten Tables-Helfer. Die Modulregistrierung und die Onboarding-Schritte umfassen alle drei Seiten. Nicht unterstützte Sektorauswahlen zeigen nicht verfügbare Daten, statt Landessummen unter einem Sektorlabel.

In der eingefrorenen Quelle öffnet Automation jetzt **Metrics Summary**. Die Ansichten Overview, Period detail, Career levels und All metrics lesen einen mitgelieferten `sea-fy27-metrics.json.gz`-Datenwürfel. Diese Quelle umfasst Geografie- und Branchenbereiche und hat keinen freigegebenen Produzenten für importierte Aggregate. Die native Version behält die Tab- und Panel-Labels, zeigt aber ausdrücklich nicht verfügbare Daten. Die Arbeitsmappe wird nicht kopiert, Jahres-ATP-Werte ersetzen keine monatlichen Metriken, und es wird kein Datenwürfel erfunden. **Dies ist eine verbleibende Lücke bei der Datenparität.**

Der Abschnitt **Previous planning views** der Quelle enthält die vier älteren Talent-Planning-Tabs. Die native Version behält diesen Abschnitt sowie die Tabs Headcount & ATP, Reinvention Partners, Attrition und Lever Owners. Scenario behält Programme und Headcount model. JTBD verwendet für seine Haupttabs sichere Schlüssel der Quellabschnitte, Titel, Zählwerte und die Reihenfolge der Quellabschnitte. Seine verschachtelten Pipeline-Steuerelemente verwenden FY27 Q1–Q4 und FY28 & beyond.

### Zuordnung der Panels { #panel-mapping }

| Modul | Panel oder Steuerelemente der Quelle | Aggregierte Daten oder Grenze der nativen Version |
| --- | --- | --- |
| Automation | Metrics Summary; Planning scope; Workforce trajectory · FTE; Career mix · ending FTE; Joiners and exits by period · FTE; Attrition by career level · FTE; Period detail; Career-level detail; Fiscal year summary | Ausdrückliche Zustände fehlender Produzenten für den mitgelieferten Datenwürfel der Arbeitsmappe |
| Automation | FY27 affordable ceiling; fiscal headcount | `agg_planning_native.atpKpis`, neueste ATP-Quelle je Land, mit getrennten Zellen für FY25/FY26/FY27 |
| Automation | Affordable ceiling: carried versus new | Sicheres Ending FTE FY27 abzüglich genehmigter Total Joiners, plus Total Joiners; abhängige kleine Schätzungen bleiben unterdrückt |
| Automation | ATP workforce bridge | Nicht verfügbar: Die genehmigte API der Planungsbasis hat keinen Produzenten für importierte Aggregate |
| Automation | Reinvention Partners | `partnerFte`, aggregiertes Ending FTE je Partner und Geschäftsjahresperiode |
| Automation | Attrition | `partnerAttrition`, neuester Länder-Snapshot und die am wenigsten detaillierte, nicht überlappende Granularität; kopfgewichtete Dreimonatsraten |
| Automation | FY27 lever mix; Joiner flow; Joiners by lever | Sichere skalare Anteile `m5.levers`; lokales Zugangsziel; Zuteilung nach der Größte-Reste-Methode aus der Quelle |
| Automation | Exits being replaced | Anteile freiwilliger und unfreiwilliger bzw. nicht regulärer Abgänge aus sicherer Gesamt- und freiwilliger Abgangszahl |
| Automation | Lever Owners; named exit and role details | Ausgeschlossene persönliche und individuelle Datensätze |
| Scenario | Strategy and executive summary; Business perspective | Erzählende Verweise mit benannten Konten oder Personen sind ausgeschlossen |
| Scenario | The plan; Client asks; Big bets; Market positioning; Programme tracker | Ausdrückliche Zustände fehlender Produzenten; Anfragen, Big Bets und Positionierung sind in der eingefrorenen Quelle ebenfalls offen |
| Scenario | Skills needed; People short, by skill set | Vorhandenes `agg_readiness_native`; eindeutige Capability-Zeilen, sicheres importiertes `demand_gap`, unter Beachtung der Unterdrückung stützender Zählwerte |
| Scenario | Build / Buy / Borrow / Rent split | Sicherer importierter Fünf-Lever-Mix, einschließlich des Bot-Anteils aus der Quelle |
| Scenario | SWOT scenarios | Kein importierter sicherer skalarer Produzent; roher erzählender Text und einzelne Szenarien bleiben ausgeschlossen |
| Scenario | DDSS candidate coverage | Vorhandenes `agg_ddss_native.clusterGap`; Rollen mit gemeldeten Kandidaten sind keine bestätigten Besetzungen und keine bereite Kapazität |
| Scenario | Estimated roles with candidates; Mix-weighted lead time; lever-to-outcome flow; Coverage by lever; Demand by skill cluster | Eingefrorene numerische Simulatorformeln, angewendet auf sichere Aggregat-Eingaben; abgeleitete kleine Zellen werden zusammengefasst und unterdrückt |
| Scenario | Future workforce pyramid | Aktuelle Karrierezahlen in der Reihenfolge der Management-Bänder der Quelle; SG verwendet `agg_sg_landscape_career` erneut, TH/MY/ID verwenden die neue Scheibe `currentPyramid` |
| Scenario | Scenario cost; Budget by quarter | Nicht verfügbar ohne importierte Budget-Reihe; keine Währung und kein Aufwand werden erfunden |
| Scenario | Lever sliders; Balanced, Build-led, Speed-to-market, Cost-guarded presets; horizon; attrition; hiring delay; confidence | Nur Client-Zustand; die Neugewichtung der Quelle hält alle fünf Anteile bei 100 %; Änderungen des Geltungsbereichs setzen die Erkundung zurück |
| JTBD | Theme map | Sichere aggregierte Themenzahlen je Quellabschnitt; kein individueller Themengraf und keine benannten Zuständigkeitsdatensätze |
| JTBD | Pipeline by theme | Strikte Summen bepreister Geschäfte je sicherem Abschnitt, Thema und tatsächlichem Horizont; unbepreiste MOU/TBC-Zeichenfolgen werden nicht zu Geschäften mit dem Wert null |
| JTBD | Skill priorities by delivery domain; People by priority | Ausdrückliche Zustände fehlender Produzenten für SEA-Future-Skills-Prioritäten und die abgeleitete M7-Zielzahl |
| JTBD | Theme cards; sponsors; teams; named deals; Jump to theme drawer | Ausgeschlossene individuelle und benannte Datensätze |

Die aktuelle Belegschaftsbasis wurde über `build-landscape-section.ts` und `m1-compat-rows.ts` nachverfolgt. Die aktuellen Zahlen belegen die ersten beiden Pyramidenzellen; ATP-Ziele ergänzen eine dritte Zelle. Die native Version projiziert das FY27 Ending FTE kein zweites Mal. Nicht genutzte Ausgaben der künftigen ATP-Pyramide wurden entfernt.

Zählwerte verwenden ganze Zahlen mit Tausendertrennzeichen. Verhältnisse und Anteile verwenden Prozentwerte mit einer Nachkommastelle. Pipeline verwendet kompaktes USD mit höchstens einer Nachkommastelle, etwa `$150M`. Die Vorlaufzeit wird in Wochen mit höchstens einer Nachkommastelle angegeben. Fehlende und zurückgehaltene Werte bleiben getrennt. Szenarioergebnisse sind Schätzungen aus der Kandidatenabdeckung, keine Besetzungen. Eingaben erzeugen keinen Speicher, keine Speicheranfragen und keine neue Persistenz.

## Neue Aggregattabelle { #new-aggregate-table }

`agg_planning_native` wird erst nach einem separat freigegebenen Import zu **Betty · agg_planning_native**. Es ist die einzige neue Tabellendefinition. Alle 109 bestehenden Definitionen und die Zuordnung ausgeschlossener Quellen bleiben unverändert.

| Slice | Aggregatinhalt |
| --- | --- |
| `atpKpis` | Anzahl ATP-Köpfe sowie Zugänge und Abgänge je Land und Geschäftsjahresperiode |
| `atpRates` | Freigegebene ATP-Abgangsraten, gestützt durch sichere Zählwerte und den eingefrorenen Einheitenvertrag der Quelle |
| `partnerFte` | Ending FTE je Reinvention-Partner und Geschäftsjahresperiode |
| `partnerAttrition` | Durch Köpfe gestützte dreimonatige freiwillige und unfreiwillige Abgangsraten |
| `currentPyramid` | Aktuelle Mitarbeiterzahlen je Karrierestufe für TH, MY und ID; Singapur verwendet sein bestehendes Karriereaggregat |
| `levers` | Prozentuale Anteile Build, Buy, Borrow, Rent und Bot; kein Besitzer und keine freie Nutzlast der Quelle |
| `themeMap` | Sichere Themenzahlen je Abschnitt, Titel und Quellreihenfolge |
| `pipelineThemes` | Zahl bepreister Geschäfte und Dollarsummen je Abschnitt, Thema und Horizont; keine Geschäftszeichenfolgen |

Zählwerte unter fünf, auch null, fallen in `Other (<5 each)`. Ein Pool wird nur bei fünf oder mehr veröffentlicht. Ein nicht qualifizierter Pool führt zu sekundärer Unterdrückung innerhalb seiner eigenen Metrikgruppe. Unbekannte stützende Zählwerte halten auch abhängige Werte zurück. Verhältnisse und Beträge folgen der Zählwertunterdrückung. Übergeordnete ATP-Summen und kleine Komplemente der Abgänge (gesamt minus freiwillig) können verborgene Zellen nicht wiederherstellen. Es gibt kein tabellenweites Sperrkennzeichen.

Die Top-N-Restgruppen begrenzen die Ausgabe vor der Seitennummerierung von Tables: bis zu zwölf Gruppen je Zählfamilie und bis zu sechs JTBD-Abschnitte und sechs Themen je Abschnitt oder Zeitfenster, mit sicheren zusammengefassten Restgruppen. Das SELECT enthält keine Semikolons und hat konservative Schutzgrenzen von 90.000 Byte je serialisiertem Datensatz und 1.000 Datensätzen. Datensatzschlüssel sind Hashes geschwärzter Nutzlasten. Länder-Snapshot-Marker stehen auch für leere Importe, sodass erhaltene alte Datensätze nicht zu aktuellen Daten werden.

## Synthetische Screenshots { #synthetic-screenshots }

Alle 20 vollseitigen PNG-Dateien rendern echte Komponenten von Quelle und nativer Version mit erfundenen Daten und sichtbaren Hinweisbannern zu synthetischen Daten. Die Quelle wurde in ihrem Repository weder geklont noch verändert. Quelldateien wurden über `gh api` in einen ignorierten Arbeitsordner für Aufnahmen gelesen. Die nativen Aufnahmen enthalten die echte Betty-Shell und die Bereichssteuerung; Abfrage-Hooks liefern erfundene Aggregat-Fixtures. Datenabrufe der Quelle liefern erfundene Antworten. Authentifizierung und Produktionszugriff wurden nicht getestet.

Die Screenshots gleichen ATP-, JTBD-, DDSS- und aktuelle Karrierebeispielwerte ab, wo Panels dieselben Eingaben teilen. Die Programm-Fixture der Quelle liefert außerdem erfundene Capability-Lücken. Sie zeigen die nativen Zustände fehlender Produzenten und die Darstellung der Aggregattabellen. Sie belegen keine vollständige visuelle Parität mit Quelldiagrammen, optionalen erzählenden Panels oder Live-Werten.

| Ansicht | Quelle 1440 | Nativ 1440 | Quelle 390 | Nativ 390 |
| --- | --- | --- | --- | --- |
| Automation: Metrics Summary | [Quelle](source-automation-1440.png) | [Nativ](native-automation-1440.png) | [Quelle](source-automation-390.png) | [Nativ](native-automation-390.png) |
| Automation: previous planning views | [Quelle](source-legacy-1440.png) | [Nativ](native-legacy-1440.png) | [Quelle](source-legacy-390.png) | [Nativ](native-legacy-390.png) |
| Scenario: Programme | [Quelle](source-scenario-1440.png) | [Nativ](native-scenario-1440.png) | [Quelle](source-scenario-390.png) | [Nativ](native-scenario-390.png) |
| Scenario: Headcount model | [Quelle](source-headcount-1440.png) | [Nativ](native-headcount-1440.png) | [Quelle](source-headcount-390.png) | [Nativ](native-headcount-390.png) |
| JTBD: Quellabschnitt | [Quelle](source-jtbd-1440.png) | [Nativ](native-jtbd-1440.png) | [Quelle](source-jtbd-390.png) | [Nativ](native-jtbd-390.png) |

Die Aufrufe der Vorschau-Screenshots von T3 liefen wiederholt in ein Zeitlimit mit `Preview automation snapshot timed out after 15000ms.` Die endgültigen Aufnahmen entstanden mit isoliertem Headless-Chrome. Alle 20 endgültigen Seiten hatten bei den angeforderten CSS-Breiten keine Seitenfehler und keinen Dokumentüberlauf. Die PNG-Breiten wurden geprüft. Vorschauserver, Harness-Dateien, Abhängigkeiten und Logs bleiben außerhalb des Commits.

## Prüfung und Grenzen { #verification-and-boundaries }

- 27 gezielte Frontend-Tests bestanden in den Dateien des Planungsadapters, des Renderers und der Modulregistrierung. Die letzte Adapter-Regression bewahrt eine importierte Lücke, die von einer neu berechneten Subtraktion abweicht, und lehnt eine fehlende Lücke ab.
- 31 PGlite-Prüfungen bestanden. Mehr als 2.000 Quellkategorien und Partnergruppen ergeben 102 Datensätze; der größte synthetische Datensatz hat 478 Byte. Die Fälle decken eine kleine Zelle zwischen großen Zellen, qualifizierende Pools, sekundäre Unterdrückung, Länderisolation, veraltete Snapshots, fehlende stützende Zählwerte, abhängige Raten und Preise, Komplemente, die aktuelle Personalbasis, Top-N-Restgruppen und die Ablehnung zu großer Datensätze ab.
- Auf den Geltungsbereich begrenzte Prüfungen mit ESLint, Prettier, TypeScript und Ruff für den Python-Wrapper bestanden. Bestehende SQL-Einträge wurden strukturell mit der vorbereiteten Basis verglichen. Das neue SELECT enthält keine Semikolons. `git diff --check` bestanden.
- Die globale i18n-Prüfung meldet weiterhin 46 bestehende Befunde in der unveränderten Datei `frontend/src/app/[locale]/(dashboard)/dev/components/page.tsx`, keine Betty-Befunde. Diese Dateien wurden nicht geändert. Vollständige Suiten wurden lokal nicht ausgeführt. CI-Nachweise gehören zum gepushten Commit und werden getrennt berichtet.

Die Prüfung durch den übergeordneten Agenten korrigierte die Einstiegsansicht von Metrics Summary, die JTBD-Abschnittstabs und ihre Reihenfolge, die Neugewichtung der Lever, die Modellstandards und die Konfidenz der Quelle, die Basis aus aktueller und künftiger Belegschaft, Raten bei unbekannten Zählwerten, Abgangskomplemente und den Vertrag für importierte Nachfragelücken. Dieser Nachweis ist lokale synthetische Verifikation, keine Abnahme durch Vorgesetzte oder mit Live-Daten.

Nicht enthalten sind ein Live-Import, ein Betrieb des BettyOS-Servers, eine Bereitstellung, ein Merge, eine Veröffentlichung, eine Änderung der Authentifizierung, eine Änderung der Berechtigungen, eine Änderung eines bestehenden Schemas, Kundendaten oder personenbezogene Daten. Vollständige Datenparität braucht noch freigegebene Aggregat-Produzenten für die ausdrücklich nicht verfügbaren Panels.
