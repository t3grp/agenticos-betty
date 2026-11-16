---
source_sha: "747816acff5d"
---

# Native Automation, Scenario y JTBD: evidencia del slice 4a { #native-automation-scenario-and-jtbd-slice-4a-evidence }

Incidencia: [#122](https://github.com/t3grp/agenticos-betty/issues/122). Base preparada: `8eb329d8b9c2321b182f48130d0053211c9bc5a8`, rama `betty-automation-scenario`, tras #128. Los patrones se comprobaron frente a los PR fusionados #124, #125, #127 y #128. No se ejecutó ningún fetch, pull, rebase ni actualización de referencias remotas.

La fuente congelada y de solo lectura es `t3grp/Betty/betty-next` en `d4f90ae06ebcf8078b2b3ee0fc6d708a11167ff2`, leída mediante `gh api`. Sus rutas usan `TalentPlanningPreBoardUi`, `ScenarioPlanningPreBoardUi` y `JobsToBeDonePreBoardUi`. Las rutas nativas son `/betty/automation`, `/betty/scenario` y `/betty/jtbd`.

## Comportamiento de la fuente y de la versión nativa { #source-and-native-behavior }

Las páginas conservan la shell de Betty existente, la gestión del alcance por país y sector, la puerta de acceso y los helpers de Tables respaldados por sesión. El registro de módulos y los pasos de onboarding incluyen las tres páginas. Las selecciones de sector no compatibles muestran datos no disponibles, en lugar de totales de país bajo una etiqueta de sector.

En la fuente congelada, Automation abre ahora **Metrics Summary**. Sus vistas Overview, Period detail, Career levels y All metrics leen un cubo de datos `sea-fy27-metrics.json.gz` incluido. Esa fuente abarca ámbitos geográficos e industriales y no tiene un productor aprobado de agregados importados. La versión nativa conserva las etiquetas de pestañas y paneles, pero muestra explícitamente datos no disponibles. No copia el libro de trabajo, no sustituye cifras anuales de ATP por métricas mensuales y no fabrica un cubo de datos. **Esta es una brecha pendiente de paridad de datos.**

El desplegable **Previous planning views** de la fuente contiene las cuatro pestañas heredadas de Talent Planning. La versión nativa conserva este desplegable y las pestañas Headcount & ATP, Reinvention Partners, Attrition y Lever Owners. Scenario conserva Programme y Headcount model. JTBD usa claves de sección seguras de la fuente, títulos, recuentos y el orden de sus secciones para sus pestañas principales. Sus controles de pipeline anidados usan FY27 Q1–Q4 y FY28 & beyond.

### Correspondencia de paneles { #panel-mapping }

| Módulo | Panel o controles de la fuente | Datos agregados nativos o límite |
| --- | --- | --- |
| Automation | Metrics Summary; Planning scope; Workforce trajectory · FTE; Career mix · ending FTE; Joiners and exits by period · FTE; Attrition by career level · FTE; Period detail; Career-level detail; Fiscal year summary | Estados explícitos de productor ausente para el cubo de datos del libro de trabajo incluido |
| Automation | FY27 affordable ceiling; fiscal headcount | `agg_planning_native.atpKpis`, última fuente ATP por país, con celdas separadas FY25/FY26/FY27 |
| Automation | Affordable ceiling: carried versus new | FY27 Ending FTE seguro menos Total Joiners aprobado, más Total Joiners; las estimaciones pequeñas dependientes siguen suprimidas |
| Automation | ATP workforce bridge | No disponible: la API aprobada de base de planificación no tiene productor de agregados importados |
| Automation | Reinvention Partners | `partnerFte`, Ending FTE agregado por socio y periodo fiscal |
| Automation | Attrition | `partnerAttrition`, última instantánea por país y el grano menos detallado sin solapamientos; tasas trimestrales ponderadas por número de personas |
| Automation | FY27 lever mix; Joiner flow; Joiners by lever | Proporciones escalares seguras de `m5.levers`; objetivo local de incorporaciones; asignación por restos mayores de la fuente |
| Automation | Exits being replaced | Proporciones de bajas voluntarias e involuntarias o no regulares a partir de totales seguros y recuentos de bajas voluntarias |
| Automation | Lever Owners; named exit and role details | Registros personales e individuales excluidos |
| Scenario | Strategy and executive summary; Business perspective | Las referencias narrativas que contienen cuentas o personas con nombre quedan excluidas |
| Scenario | The plan; Client asks; Big bets; Market positioning; Programme tracker | Estados explícitos de productor ausente; las peticiones, las apuestas y el posicionamiento también están pendientes en la fuente congelada |
| Scenario | Skills needed; People short, by skill set | `agg_readiness_native` existente; filas únicas de capability, `demand_gap` importado seguro, respetando la supresión de recuentos de apoyo |
| Scenario | Build / Buy / Borrow / Rent split | Mezcla segura importada de cinco palancas, incluida la proporción de Bot de la fuente |
| Scenario | SWOT scenarios | No hay productor escalar seguro importado; la narrativa en bruto y los escenarios individuales siguen excluidos |
| Scenario | DDSS candidate coverage | `agg_ddss_native.clusterGap` existente; los roles con candidatos informados no son colocaciones confirmadas ni capacidad lista |
| Scenario | Estimated roles with candidates; Mix-weighted lead time; lever-to-outcome flow; Coverage by lever; Demand by skill cluster | Fórmulas numéricas congeladas del simulador aplicadas a entradas agregadas seguras; las celdas pequeñas derivadas se agrupan y se suprimen |
| Scenario | Future workforce pyramid | Recuentos actuales de carrera, en el orden de las bandas de gestión de la fuente; SG reutiliza `agg_sg_landscape_career`, TH/MY/ID usan el nuevo corte `currentPyramid` |
| Scenario | Scenario cost; Budget by quarter | No disponible sin una serie de budget importada; no se inventan moneda ni gasto |
| Scenario | Lever sliders; Balanced, Build-led, Speed-to-market, Cost-guarded presets; horizon; attrition; hiring delay; confidence | Solo estado del cliente; el reequilibrio de la fuente mantiene las cinco proporciones al 100 %; los cambios de alcance reinician la exploración |
| JTBD | Theme map | Recuentos agregados seguros de temas por sección de la fuente; sin grafo individual de temas ni registros de propiedad con nombre |
| JTBD | Pipeline by theme | Sumas estrictas de operaciones valoradas por sección segura, tema y horizonte real; las cadenas MOU/TBC sin precio no se convierten en operaciones de valor cero |
| JTBD | Skill priorities by delivery domain; People by priority | Estados explícitos de productor ausente para las prioridades de SEA Future Skills y el recuento objetivo M7 derivado |
| JTBD | Theme cards; sponsors; teams; named deals; Jump to theme drawer | Registros individuales y con nombre excluidos |

La base actual de plantilla se rastreó en `build-landscape-section.ts` y `m1-compat-rows.ts`. Los recuentos actuales ocupan las dos primeras celdas de la pirámide; los objetivos de ATP añaden una tercera celda. La versión nativa no vuelve a proyectar el FY27 ending FTE. Se eliminó la salida no utilizada de la pirámide ATP futura.

Los recuentos usan enteros con separador de miles. Las razones y las proporciones usan porcentajes con un decimal. Pipeline usa USD compacto con como máximo un decimal, por ejemplo `$150M`. El plazo de contratación usa semanas con como máximo un decimal. Los valores ausentes y los retenidos siguen siendo distintos. Los resultados del escenario son estimaciones a partir de la cobertura de candidatos, no colocaciones. Las entradas no crean almacenamiento, solicitudes de guardado ni nueva persistencia.

## Nueva tabla de agregados { #new-aggregate-table }

`agg_planning_native` pasa a ser **Betty · agg_planning_native** solo tras una importación autorizada por separado. Es la única definición de tabla nueva. Las 109 definiciones existentes y la asignación de fuentes excluidas siguen sin cambios.

| Slice | Contenido agregado |
| --- | --- |
| `atpKpis` | Recuentos de plantilla ATP, incorporaciones y bajas por país y periodo fiscal |
| `atpRates` | Tasas de bajas ATP aprobadas, respaldadas por recuentos seguros y por el contrato de unidades congelado de la fuente |
| `partnerFte` | Ending FTE por socio de reinvención y periodo fiscal |
| `partnerAttrition` | Tasas trimestrales de bajas voluntarias e involuntarias respaldadas por recuentos de plantilla |
| `currentPyramid` | Recuentos actuales de empleados por banda de carrera para TH, MY e ID; Singapur reutiliza su agregado de carrera existente |
| `levers` | Porcentajes de Build, Buy, Borrow, Rent y Bot; sin propietario ni carga libre de la fuente |
| `themeMap` | Recuentos de temas seguros por sección, títulos y orden de la fuente |
| `pipelineThemes` | Recuentos de operaciones valoradas y totales en dólares por sección, tema y horizonte; sin cadenas de operaciones |

Los recuentos menores de cinco, incluido el cero, pasan a `Other (<5 each)`. Un grupo solo se publica con cinco o más. Un grupo no cualificado provoca supresión secundaria dentro de su propio grupo de métricas. Los recuentos de apoyo desconocidos también retienen los valores dependientes. Los ratios y los importes siguen la supresión de recuentos. Los totales ATP de nivel superior y los pequeños complementos de bajas totales frente a voluntarias no pueden restaurar celdas ocultas. No existe ninguna marca de retención para toda la tabla.

Las colas Top-N limitan la salida antes de la paginación de Tables: hasta doce grupos por familia de recuentos y hasta seis secciones JTBD y seis temas por sección o ventana, con grupos agregados seguros. La consulta SELECT no contiene punto y coma y tiene protecciones conservadoras de 90 000 bytes por registro serializado y 1000 registros. Las claves de registro son hashes de cargas útiles redactadas. Los marcadores de instantánea por país también representan importaciones vacías, de modo que los registros antiguos conservados no pasan a ser datos actuales.

## Capturas sintéticas { #synthetic-screenshots }

Las 20 PNG de página completa renderizan componentes reales de la fuente y de la versión nativa con datos inventados y banners visibles de datos sintéticos. La fuente no se clonó ni se modificó en su repositorio. Los archivos de la fuente se leyeron con `gh api` en un espacio temporal de capturas ignorado por Git. Las capturas nativas incluyen la shell real de Betty y el control de alcance, con hooks de consulta que suministran accesorios de agregados inventados. Las lecturas de datos de la fuente usan respuestas inventadas. No se probaron la autenticación ni el acceso de producción.

Las capturas alinean las cifras de ejemplo de ATP, JTBD, DDSS y carrera actual donde los paneles comparten entradas. El accesorio Programme de la fuente también aporta brechas de capability inventadas. Muestran los estados nativos de productor ausente y las presentaciones de tablas agregadas; no establecen paridad visual completa con los gráficos de la fuente, los paneles narrativos opcionales ni las cifras en vivo.

| Vista | Fuente 1440 | Nativa 1440 | Fuente 390 | Nativa 390 |
| --- | --- | --- | --- | --- |
| Automation: Metrics Summary | [Fuente](source-automation-1440.png) | [Nativa](native-automation-1440.png) | [Fuente](source-automation-390.png) | [Nativa](native-automation-390.png) |
| Automation: previous planning views | [Fuente](source-legacy-1440.png) | [Nativa](native-legacy-1440.png) | [Fuente](source-legacy-390.png) | [Nativa](native-legacy-390.png) |
| Scenario: Programme | [Fuente](source-scenario-1440.png) | [Nativa](native-scenario-1440.png) | [Fuente](source-scenario-390.png) | [Nativa](native-scenario-390.png) |
| Scenario: Headcount model | [Fuente](source-headcount-1440.png) | [Nativa](native-headcount-1440.png) | [Fuente](source-headcount-390.png) | [Nativa](native-headcount-390.png) |
| JTBD: sección de la fuente | [Fuente](source-jtbd-1440.png) | [Nativa](native-jtbd-1440.png) | [Fuente](source-jtbd-390.png) | [Nativa](native-jtbd-390.png) |

Las llamadas de captura de vista previa de T3 agotaron el tiempo de espera de forma reiterada con `Preview automation snapshot timed out after 15000ms.` Las capturas finales se hicieron con Chrome headless aislado. Las 20 páginas finales no tuvieron errores de página ni desbordamiento del documento con los anchos CSS solicitados. Se comprobaron los anchos de las PNG. El servidor de vista previa, los archivos de arnés, las dependencias y los registros quedan fuera del commit.

## Verificación y límites { #verification-and-boundaries }

- 27 pruebas frontend focalizadas pasaron en los archivos del adaptador de planificación, el renderizador y el registro de módulos. La regresión final del adaptador conserva una brecha importada que difiere de una resta recalculada, y rechaza una brecha ausente.
- 31 comprobaciones PGlite pasaron. Más de 2000 categorías de fuente y grupos de socios producen 102 registros, con un registro sintético mayor de 478 bytes. Los casos cubren una celda pequeña entre celdas grandes, grupos cualificados, supresión secundaria, aislamiento de país, instantáneas obsoletas, recuentos de apoyo ausentes, tasas y precios dependientes, complementos, base actual de plantilla, colas Top-N y rechazo por tamaño de registro.
- Pasaron las comprobaciones acotadas de ESLint, Prettier, TypeScript y Ruff del wrapper de Python. Las entradas SQL existentes se compararon estructuralmente con la base preparada. El nuevo SELECT no tiene punto y coma. `git diff --check` pasó.
- La comprobación global de i18n sigue informando de 46 hallazgos existentes en el archivo sin cambios `frontend/src/app/[locale]/(dashboard)/dev/components/page.tsx`, sin hallazgos de Betty. Esos archivos no se modificaron. No se ejecutaron suites completas en local. La evidencia de CI pertenece al commit subido y se informa por separado.

La revisión del agente principal corrigió la vista de entrada de Metrics Summary, las pestañas y el orden de las secciones JTBD, el reequilibrio de los levers, los valores por defecto del modelo de la fuente y la confianza, la base de plantilla actual frente a la futura, las tasas con recuentos desconocidos, los complementos de bajas y el contrato de brechas de demanda importadas. Esta evidencia es una verificación sintética local, no una aceptación por parte de la supervisión ni con datos en vivo.

Esta evidencia no incluye importación en vivo, operación del servidor BettyOS, despliegue, fusión, publicación, cambio de autenticación, cambio de permisos, cambio de un esquema existente, datos de clientes ni datos personales. La paridad de datos completa todavía necesita productores de agregados aprobados para los paneles explícitamente no disponibles.
