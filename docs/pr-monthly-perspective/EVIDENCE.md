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

## Not run

- Screenshots at 1440 px and 390 px, baseline and target: not run. The browser tools could not load any local file
  (the browser's proxy blocks localhost and file:// URLs), so no before/after images exist yet.
- Live source comparison on betty-next: not run (no signed-in session; the source is frozen and read only).
- Publish, share, consent, deploy: not run and not allowed by this PR.
