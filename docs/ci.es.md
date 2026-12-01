---
source_sha: "df599ba8680f"
---

# CI: qué se ejecuta y cuándo { #ci-what-runs-when }

Cada ejecución de CI empieza con un evento, y ese evento decide qué se ejecuta.

## Pull requests { #pull-requests }

Un pull request ejecuta un único trabajo, `quick-check`, y solo mientras tenga la etiqueta `quick-check`. El trabajo ejecuta `make lint-backend`, `make lint-frontend` y las pruebas que fijan los archivos de workflow. Su resultado se pega en el pull request, y quien lo fusiona lo lee primero. El trabajo empieza solo con el evento de etiquetado; para volver a ejecutarlo en un commit más reciente, se quita la etiqueta y se vuelve a añadir.

## Después de fusionar { #after-a-merge }

La suite completa en `betty` debe estar en verde después de cada fusión. Si está en rojo, la fusión se revierte o se corrige antes de fusionar cualquier otra cosa.

## Envíos a betty { #pushes-to-betty }

Cada envío (push) a `betty` ejecuta la suite completa. Un envío más reciente cancela la ejecución que sustituye. Un envío que solo cambia documentación (`docs/`, `mkdocs.yml` o `*.md` en la raíz) no inicia nada.

## Etiquetas de versión y despliegues { #release-tags-and-deploys }

Una etiqueta `v*` ejecuta la suite completa. Un despliegue necesita una suite completa en verde en el commit que despliega: el trabajo de despliegue lee la ejecución de envío completada más reciente de ese commit y se detiene si esa ejecución no fue correcta.

## Otros workflows { #other-workflows }

CodeQL se ejecuta en cada envío a `betty` y una vez por semana. La suite de carga se ejecuta cada noche y bajo demanda, nunca en un pull request. Las compilaciones de escritorio y móvil (`apps.yml`) se inician con un envío a `main` que cambie `desktop/`, `mobile/` o ese workflow. Una ejecución manual de `ci.yml` ejecuta por defecto la suite completa. Su entrada `only_job` (`all`, salvo que se elija otra) ejecuta un único job y nada más, con `changes` aún en marcha: `test`, `lint`, `lint-frontend`, `build-frontend`, `test-frontend`, `e2e-shards`, `security` o `docs`. 

Todos los demás jobs se omiten, y también `checked-source` y `e2e`, así que una ejecución parcial nunca informa el agregado como verde. Un job que necesita un artefacto de un job omitido falla, no en silencio: `test-frontend` en su comprobación de que todos los jobs de frontend tuvieron éxito, `e2e-shards` al descargar la compilación de producción desde R2.

`frontend-shards` y `e2e` no tienen opción y solo se ejecutan con `all`. Una ejecución parcial no es evidencia para merge, release ni despliegue: 11 de los 13 jobs se omiten.
