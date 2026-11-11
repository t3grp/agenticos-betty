# Evidence: Monthly Perspective, Singapore edition (org-only App)

## Checks run (host, plain file operations)

- Source commit exists in t3grp/Betty: `a62994725d609342a580dde06ed108c5a2e61f61` (checked via a devbox git fetch of the frozen repo, read only).
- `git hash-object` of the edition module: `fc7626cfad7c06df5949476de884bd7af1e0cde8` (matches the brief).
- Extract: the string literal JSON-decoded, 50,903 bytes, sha256 `650c127252ddc6ca4f57fd5dca47964301d8f74fd389d7ae283f53ee73e2ee65`.
- Target `scripts/betty_apps/monthly_perspective_app.html`: `cmp` identical to the extract; same sha256.
- Normalized text (tags, styles and scripts stripped, whitespace collapsed): source and target identical, 18,038 chars.
- Figure matches, each present once in each file:
  - `5% of open Singapore roles`
  - `S$6,000 new Employment Pass floor`
  - `3.1% of firms expect to retrench`
- No `<script>`, no external URL, no CDN link in the HTML (the App makes no network calls).

## Screenshots (local preview, not live)

- Captured by BettyOS Lead with the mounted browser: `source-1440.png`, `source-390.png` (source extract in an iframe) and `target-1440.png`, `target-390.png` (PR HTML in an iframe). Method and limits: `VERIFICATION.md`.
- Iframe viewports 1440x900 and 390x844 CSS px. The 1440 PNG is scaled to 1267x792 by the screenshot tool; layout was not scaled.
- Byte check on this branch: `cmp source-1440.png target-1440.png` and `cmp source-390.png target-390.png` both identical. Expected, because the HTML is identical.
- Mobile capture shows no horizontal scrollbar. The desktop capture shows a horizontal scrollbar along the bottom of the frame. It is in the source too, so it is inherited from the original HTML, not introduced here. Its cause was not investigated.
- `VERIFICATION.md` reports document scrollWidth 1425 at 1440 px (15 px scrollbar) and 375 at 390 px. Its "no horizontal overflow" conclusion is not supported by the desktop image and is not re-measured here.

## Not run

- Signed-in betty.accenture.com comparison, full-page visual inspection of the table and footer, the BettyOS App viewer rendering and CSP.
- Live source comparison on betty-next: not run (no signed-in session; the source is frozen and read only).
- Publish, share, consent, deploy: not run and not allowed by this PR.
