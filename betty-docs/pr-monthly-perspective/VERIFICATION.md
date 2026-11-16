# Monthly Perspective local browser verification

Verified by BettyOS Lead using mounted OpenMausBot browser on 10 Nov 2026.

Source: decoded MONTHLY_PERSPECTIVE_EDITION_HTML from edition.ts at Betty commit a62994725d609342a580dde06ed108c5a2e61f61. Target: PR46 HTML from head 5024ee7a811550e96b9a71a08107e3d40be706ab. Pixel reports HTML unchanged at ef32fe133316340bf43d4712a216625861897cba; reviewer must confirm that blob remains 2751db17d2adb66f57afdd54385b6ae66809de2a.

Independent extraction confirmed byte equality, 50,903 bytes and SHA256 650c127252ddc6ca4f57fd5dca47964301d8f74fd389d7ae283f53ee73e2ee65.

## Browser method

Opened about:blank. Injected the exact file bytes programmatically via document.write, without hand copying or altering HTML. Browser displayed title Monthly Perspective, Singapore edition: Future proofing SuperNova. A borderless iframe with srcdoc held the exact bytes. It had actual inner viewports of 1440x900 and 390x844 CSS pixels. No CSS scaling or substituted browser was used. Screenshot output scales the 1440-wide element to 1267x792 image pixels (reported scale 0.88); the layout viewport remained 1440. Mobile output is 390x844 at scale 1.

Target screenshots: target-1440.png and target-390.png. Separately loaded the JSON-decoded source bytes into the iframe and captured source-1440.png and source-390.png. These are rendered local source baseline and local target, not production before/after.

## Observations

- At width1440, document scrollWidth1425 (scrollbar consumes15px); at width390, scrollWidth375. Neither document overflows horizontally.
- Header shows Singapore edition and November2026 prototype. Original brand, typography and layout preserved.
- Desktop first screen displays 5% open Singapore roles, S$6,000 new Employment Pass floor, 4of4 launches,5 accredited firms and2 leads. Mobile heading/body wrap readably without horizontal clipping.
- DOM check confirms Internal use only and the footer's original source/method/licence text. Text presence does not establish visual readability of the full footer; first-screen screenshots are the visual evidence here.

## Not verified

Signed-in betty.accenture.com comparison, full-page table/footer visual inspection, actual BettyOS App viewer rendering/CSP, publication, org sharing, consent state and sidebar link. No production writes. App remains draft until review and remaining release gates.
