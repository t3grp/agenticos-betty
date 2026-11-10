# Landscape App renderer evidence

The standalone `landscape_app.html` was rendered in the mounted Browser tab with the repository's `agenticos-3.css` and a mocked `agenticos.onData` callback. It was not loaded from BettyOS, and the fixture values below are invented for layout evidence only.

The fixture showed Singapore / all sectors with six metric counts `1284, 186, 9050, 427, 72, 72`, a total of `1284`, and two links per hierarchy with sums of `1284`. The desktop screenshot is the available 1280 × 800 browser viewport. A nested page viewport of 390 × 844 was verified separately; its document width was 375 CSS px because the vertical scrollbar occupies 15 px, with no horizontal overflow. The mounted browser cannot produce a 1440 px desktop screenshot in this run.

- [Desktop fixture preview](desktop-1280.png)
- [390 px phone fixture preview](mobile-390.png)

The fixture demonstrates rendering and responsive layout only. It does not establish live binding availability, imported table contents, source parity, production integration, or a complete Landscape dashboard.
