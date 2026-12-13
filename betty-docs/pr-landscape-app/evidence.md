# Landscape App renderer evidence

The before captures show the new renderer before its `agenticos.onData` callback receives data; they are not a capture of an older dashboard. After captures use contract-shaped fixture records delivered through the callback in the mounted Browser. All counts and row labels are synthetic and exist only to exercise rendering. These adjacent previews may show small aggregate counts; they do not establish production suppression behavior and are not suitable as standalone public-facing product evidence.

Desktop viewport: 1280 × 800 CSS pixels. The Browser capture tool returned a scaled full-page image for the after state. A 1440 px viewport was unavailable. Phone viewport: 390 × 844 CSS pixels. The 375 px document had no horizontal page overflow; the title ended at x=359, all six tables had named captions, and only the wide table wrappers scrolled. The trace fixture created no script elements.

The visual fixture contains Singapore / all sectors with metric counts of 1,200 and an independent composition snapshot of 18; the deliberate difference verifies that the renderer does not force the separate rollups to match. Singapore / HPS is a real zero with empty service rows. Thailand / HPS has 7 job-family people and separate composition values. Some arrays arrive as JSON strings. Review flags and literal `source_trace` text are included to check safe rendering. No live Betty rows or App import were used.

- Before callback: [desktop](desktop-before-data.png) · [390 px phone](mobile-before-data.png)
- After callback: [desktop full page](desktop-1280.png) · [390 px phone](mobile-390.png)
- [Mobile composition sections](mobile-composition-390.png)
- [Sequential filter frames](filters-interaction.gif): Singapore / HPS zero, Thailand / HPS, then the Thailand / HPS composition tables. This is assembled from Browser screenshots, not continuous recording. Individual frames: [SG / HPS](filters-sg-hps-mobile.png), [TH / HPS](filters-th-hps-mobile.png), [composition](filters-th-hps-composition.png).
- [Focused check output](checks.txt)

The captures show renderer state, scoping, empty/zero handling and layout only. Live binding/import, actual table contents, production App binding/publication, and full Landscape parity remain unverified.
