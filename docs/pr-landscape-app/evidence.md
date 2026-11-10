# Landscape App renderer evidence

No Landscape App existed to capture as a before-state. The before images show this new, unpublished renderer before its `agenticos.onData` callback receives data. The after images show the same renderer with invented contract-shaped fixture records. These are state-transition evidence for the renderer, not an existing dashboard comparison or live Betty data.

The desktop browser viewport was 1280 × 800. The mounted browser could not provide a 1440 px viewport. The phone page used a nested viewport of 390 × 844; its document width is 375 CSS px because the vertical scrollbar takes 15 px, with no horizontal overflow.

The 390 × 844 phone screenshot was recaptured from the revised renderer with fixture data. In the mounted Browser, the iframe viewport was 390 px; the document was 375 px wide with no horizontal overflow. The title bounds were x=16..359 inside the 375 px document, so no characters are clipped. The title also wraps and scales down on narrow screens.

The fixture shows Singapore / all sectors with source metrics `1284, 186, 9050, 427, 72, 72`, a job-family total of `1284`, and matching Other buckets of `800`. It also contains Singapore / HPS as a real zero and Thailand / HPS with seven people. These values exist only in the fixture.

- Before data callback: [desktop](desktop-before-data.png) · [390 px phone](mobile-before-data.png)
- After fixture callback: [desktop](desktop-1280.png) · [390 px phone](mobile-390.png)
- [Filter interaction capture](filters-interaction.gif) shows the mounted Browser page after selecting Singapore / HPS and Thailand / HPS. It is assembled from sequential Browser screenshots because this surface exposes no continuous recording control.
- [Test output](checks.txt)

The screenshots and interaction capture prove renderer behavior and layout only. They do not establish live binding availability, imported table contents, source parity, production integration, publication or full Landscape coverage.
