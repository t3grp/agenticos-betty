# BoardUI source attribution

- Betty Next source snapshot: `t3grp/Betty` `betty-next`, commit `af7c0d9964fc6cd1cf7b010db58d8403b05286ff`.
- BoardUI source snapshot: `t3grp/t3UI`, commit `8551dfc1f62f1738f221a788b5752029212065ab`. Betty Next records its compared Button upstream at `5fc861bc65864226066a9b1fd1be82461dbd0361` in `components/boardui/UPSTREAM.md`.
- License: `BOARDUI-LICENSE` (MIT, copyright Mertcan Dundar Esmergul, 2026).

## Included free components

- `src/components/button.tsx`: copied from Betty Next's vendored free BoardUI Button. Alias import changed to a local utility path; no component behavior changed.
- `src/components/badge.tsx`: copied from the free BoardUI Badge at the t3UI snapshot above. Alias import changed to a local utility path.
- `src/components/surface.tsx`: adapted from the free BoardUI Surface at the t3UI snapshot above. CSS-module lookup is replaced with the inlined `.bui-surface` class and keeps the BoardUI data attributes/variants.
- `src/components/cx.ts`: Betty Next's Tailwind class merge helper, reduced to the text-style utility groups used by the Button.
- `src/theme.css`, `src/typography.css`, `src/betty-accent.css`: Betty Next token sources copied from the snapshot above. Font variables use system fallbacks; no font file or remote URL is included.

Only free BoardUI components are included. No BoardUI Pro components, templates, charts, or assets are used.
