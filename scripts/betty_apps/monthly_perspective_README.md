# Monthly Perspective, Singapore edition (org-only App)

Exact copy of the fixed Singapore edition now served at `/monthly-perspective` in t3grp/Betty (frozen, read only).
Nothing here is generated, translated, relabelled or bound to live data.

## Source (pinned)

- Repo: t3grp/Betty, commit `a62994725d609342a580dde06ed108c5a2e61f61`
- `betty-next/lib/betty/monthly-perspective/edition.ts`, blob `fc7626cfad7c06df5949476de884bd7af1e0cde8`
  (export `MONTHLY_PERSPECTIVE_EDITION_HTML`, a single double-quoted string literal)
- `betty-next/app/(dashboard)/monthly-perspective/page.tsx` renders it in a sandboxed iframe (`srcDoc`).
- Extracted by JSON-decoding the string literal, no hand edits.
- Output: `monthly_perspective_app.html`, 50,903 bytes, sha256 `650c127252ddc6ca4f57fd5dca47964301d8f74fd389d7ae283f53ee73e2ee65`.
  Not a trailing newline; the file ends at `</html>`, as the string does.

## Scope

- One fixed edition. Its content, styles, source citations, "Internal use only" and Lightcast licence marks, and
  Singapore figures are as written. Figures are not refreshed; a later edition is a new file and a new PR.
- No bindings, no sample data, no external fetches (the page has no script and no network references).
- Country change: this App does not switch country and does not relabel itself.

## Publication procedure (not run in this PR)

Publishing does not share. `publish_artifact` makes a private page. Org visibility is a separate request that a person approves.

1. Ada or the App owner turns on the Apps capability for the publishing agent in org Betty.
2. Publish with `publish_artifact`: format `html`, the full content of `monthly_perspective_app.html` inline (not a path, not edits),
   title `Monthly Perspective, Singapore edition`, name `monthly-perspective-singapore`, no bindings, no `tool_approval` change.
   The result is private. Record the App id and version number the result returns, in the PR or a comment. This file does not hold a UUID.
3. Consent metadata: the App has zero bindings, so its version data state should be `not_needed` (docs/artifacts.md, "Consent").
   Check it in the App's console strip or in the publish result if the result reports it. Do not require a field the result does not return.
   If the state is `pending`, `consented` or anything else, stop and report it.
4. Org sharing: run `share_artifact` with `name: monthly-perspective-singapore` and `visibility: org`. This files an audience request
   and never shares anything. A person (Ada or the App owner) approves it in the page's Share dialog, signed in as themselves.
   Confirm the page shows visibility org (Betty) afterwards.
5. Public link: off. Do not create one. Sharing with named people: none unless the owner asks.
6. Live check (after approval): open the App as an org member, compare the figures against the source edition below.

## Rollback

- Before the first publish there is no prior version: rollback is to archive the App (its public link stays off).
- After publish: restore the prior version recorded in step 2 with a republish of that version, or archive the App. Nothing else in Betty changes.
- If the org share was approved and must be withdrawn: change the page's visibility back to private in the Share dialog.

## Checks

- Byte comparison: `cmp` of the source extract and this file (identical, see the PR evidence).
- Figure matches (tag-stripped text of both files, each occurs once): `5% of open Singapore roles`, `S$6,000 new Employment Pass floor`, `3.1% of firms expect to retrench`.
- Screenshots (local preview, not live): `betty-docs/pr-monthly-perspective/` source-1440/390 and target-1440/390 PNGs. The source and target PNGs are byte-identical, as the HTML is. See VERIFICATION.md.
