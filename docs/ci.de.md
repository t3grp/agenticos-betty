---
source_sha: "df599ba8680f"
---

# CI: was wann läuft { #ci-what-runs-when }

Jeder CI-Lauf startet mit einem Ereignis, und das Ereignis bestimmt, was läuft.

## Pull Requests { #pull-requests }

Ein Pull Request führt genau einen Job aus, `quick-check`, und nur solange er das Label `quick-check` trägt. Der Job führt `make lint-backend`, `make lint-frontend` und die Tests aus, die die Workflow-Dateien festschreiben. Seine Ausgabe wird in den Pull Request eingefügt, und wer mergt, liest sie zuerst. Der Job startet nur beim Ereignis des Label-Setzens. Um ihn auf einem neueren Commit erneut laufen zu lassen, wird das Label entfernt und wieder gesetzt.

## Nach dem Merge { #after-a-merge }

Die vollständige Suite auf `betty` muss nach jedem Merge grün sein. Ist sie rot, wird der Merge zurückgenommen oder behoben, bevor etwas anderes gemergt wird.

## Pushes auf betty { #pushes-to-betty }

Jeder Push auf `betty` führt die vollständige Suite aus. Ein neuerer Push bricht den Lauf ab, den er ersetzt. Ein Push, der nur Dokumentation ändert (`docs/`, `mkdocs.yml` oder `*.md` im Stammverzeichnis), startet nichts.

## Release-Tags und Deployments { #release-tags-and-deploys }

Ein `v*`-Tag führt die vollständige Suite aus. Ein Deployment braucht eine grüne vollständige Suite auf dem Commit, der deployt wird: Der Deploy-Job liest den neuesten abgeschlossenen Push-Lauf für diesen Commit und bricht ab, sofern dieser Lauf nicht erfolgreich war.

## Weitere Workflows { #other-workflows }

CodeQL läuft bei jedem Push auf `betty` und einmal pro Woche. Die Lastsuite läuft jede Nacht und auf Abruf, nie bei einem Pull Request. Desktop- und Mobile-Builds (`apps.yml`) starten bei einem Push auf `main`, der `desktop/`, `mobile/` oder diesen Workflow ändert. Ein manueller Lauf von `ci.yml` führt standardmäßig die vollständige Suite aus. Seine Eingabe `only_job` (`all`, sofern nichts anderes gewählt ist) führt genau einen Job aus, und `changes` läuft weiter: `test`, `lint`, `lint-frontend`, `build-frontend`, `test-frontend`, `e2e-shards`, `security` oder `docs`. 

Alle übrigen Jobs werden übersprungen, ebenso `checked-source` und `e2e`, sodass ein Teillauf die Sammelprüfung nie grün meldet. Ein Job, der ein Artefakt aus einem übersprungenen Job braucht, schlägt fehl, und zwar nicht stillschweigend: `test-frontend` bei seiner Prüfung, dass jeder Frontend-Job erfolgreich war, `e2e-shards` beim Download des Produktions-Builds aus R2.

`frontend-shards` und `e2e` haben keine Option und laufen nur mit `all`. Ein Teillauf ist kein Nachweis für Merge, Release oder Deployment: 11 der 13 Jobs werden übersprungen.
