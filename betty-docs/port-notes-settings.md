# BettyOS Settings — port notes

**Scope:** the Settings half of the Chat + Settings phase, after the three
dashboard streams (#172 / #173 / #175). Base `betty`. Draft PR only — no
merge without Sherman's explicit go-ahead for that exact PR. Companion to
`port-notes-chat-settings.md` (Chat PR #181).

**Source:** `t3grp/Betty` main @ `65386ff7` — `components/betty/views/
betty-module-views.tsx` (`SettingsView`), `views/settings-tabs.ts`,
`views/settings-*.tsx`, `app/api/` admin routes. See `GAP_AUDIT.md` §1c.
**Preserved divergences:** MY in scope in BettyOS but out of scope in Betty
Next (#400); gates on `tables:view`, not per-user entitlements; routes
namespaced `/<locale>/betty/<module>`; Knowledge stays hidden/404 — not built.

## Built (draft PR, branch `feat/bettyos-settings-general`)

`/betty/settings` (`?tab=` follows the landscape tab pattern) renders the
source's 11 tabs in source order. A "Betty settings" item is added to the
Betty profile menu (the existing "Settings" item still goes to the platform's
`/settings/profile`).

- **General** — the file-drop (pick or drop, remove again) plus a note that
  Ask Betty's instructions and skills live in the seeded agent spec
  (`scripts/betty-agent-seed/`), not in Settings. The upload button stays
  disabled: see Pending below.
- **Data sources** — read-only catalogue from the imported
  "Betty · source_files" table (family, file id, snapshot date, ingested at,
  raw rows, SHA-256, newest snapshot first, bounded at 1,000 rows). The
  source's normalised/skipped/error row counts are not imported; only the raw
  row count is shown, and the panel says so.
- **Data discrepancies** — read-only per-family rollup from the imported
  "Betty · agg_data_quality_by_source_family" aggregate (family, raw rows,
  finding count, quality pass/warn/fail). A missing or unrecognised status
  shows as Unknown, not Pass. Individual findings are NOT
  imported (`data_quality_findings` is excluded from the import), so there is
  no per-finding list; the panel says so.
- **Knowledge base / Missing data** — pending panels (see below).
- **Admin tabs** (invitations, backups, bee-runs, ai-usage, ask-betty-feedback,
  component-comments) — rendered only for app admins
  (`user.is_app_admin`), each a stub naming the source API endpoint it would
  call. Non-admins never see the tabs.

Gating deviation, documented not hidden: the source gates the non-admin tabs
on feature flags (`dashboard-data-sources`, `knowledge-base`, `data-requests`)
and the admin tabs on an admin role — and data-discrepancies is admin-only
there too (`isAdmin && data-requests`; its API additionally requires a T3
admin). BettyOS has neither feature flags nor a Betty admin role, so every
non-admin tab is visible to every Betty viewer (the section is already gated
on `tables:view` by `BettyAccessGate`) and the admin tabs key off the
platform's app-admin flag. One deliberate deviation beyond that: the
data-discrepancies rollup is shown to every Betty viewer, not only admins —
it is a per-family aggregate (no individual findings are imported), and the
section is already gated on `tables:view`. The role mapping is an open owner
decision (§5.4: per-user entitlements vs `tables:view`, `betty:view` /
admin). `settings` is deliberately NOT added to `BETTY_BUILT_MODULES`: the
header's data-status chip observes a module Tables query, and settings has
none.

## Pending (needs a backend or an owner decision)

- **File upload** — no upload backend exists. The platform's `/files/upload`
  is user-scoped chat attachments, not a Betty upload, and was deliberately
  not wired: it would store a file nobody on the T3 team can reach and imply
  a download link that is never created. What is needed: a Tables-backed
  upload record plus time-limited download links (the source's `POST
/api/upload` semantics) — an owner decision on the write model, and on who
  may write to a Betty table (Betty viewers currently hold `tables:view`
  only; `createRecord` exists but nothing grants it here).
- **Knowledge base** — collections management needs the knowledge-base APIs,
  which do not exist in BettyOS; the Betty knowledge module stays hidden/404.
- **Missing data** — raising a data request (file + staged preview + job)
  needs the data-requests backend, which does not exist; there is no
  data-requests table in Tables either.
- **Admin tabs** — invitations/grants, backups, BEE runs, answer ratings,
  component comments, AI usage all need their admin APIs (15 routes in the
  source) plus the access decision above. The stub panels name each endpoint.
- **Ask Betty instructions/skills managers** (source General tab, admin-only)
  — live in the seed script's agent spec in BettyOS, not in Settings.

## Verification

- vitest Betty suite: 364/364 across 37 files on this branch (345 base +
  19 new: `settings.test.ts` 8, `betty-settings.test.tsx` 10; header tests
  included, 29 with the new profile-menu test).
- Full-project tsc (capped `NODE_OPTIONS=--max-old-space-size=4096`): exit 0. (The scoped-tsc note in the PR body is out of date: the full run
  passes on this VM, ~4 min.)
- prettier clean on all touched files; eslint `--max-warnings 0` clean.
- check:i18n exit 0 ("No hardcoded copy in frontend/src. 16399 messages in
  en.json.").
- No invented figures or data; no secrets; fixtures synthetic only.

## Review fixes (2026-11-21, Marley — PR #182 review on head 0d6a1ac8)

Three defects found on the reviewed head, all fixed on this branch:

1. **Tab order:** the last three admin tabs were out of source order —
   `ai-usage` is 9th in the source (`settings-tabs.ts`, also at the audit
   snapshot 65386ff7), before `ask-betty-feedback` and
   `component-comments`; the PR had it last. Reordered
   `SETTINGS_TAB_IDS` / `SETTINGS_ADMIN_TABS` / the en.json `tabs` keys,
   and added an admin order test asserting all eleven tabs in source order
   (the old order test only covered the five non-admin tabs, which is why
   this slipped through).
2. **Paging bound:** `fetchBettySettingsDataSources` threw on exactly
   1,000 rows although 1,000 is the stated bound (same off-by-one as the
   #173 MAX_ROWS fix). The probe page past the bound is now only an error
   when non-empty; boundary test added (1,000 accepted, 1,001 rejected).
3. **Gating note:** `data-discrepancies` is admin-only in the source
   (`isAdmin && data-requests`); the note and code comment framed it as a
   non-admin tab. Both now state the source gating and record showing the
   per-family rollup to every viewer as a deliberate deviation, pending
   the §5.4 owner decision.
4. **Test coverage (added, not a defect):** the header test now opens the
   profile menu and asserts both Settings links (platform
   `/settings/profile`, Betty `/betty/settings`); previously the new menu
   item had no test.

## Re-review fix (2026-11-22, Marley — PR #182 re-review on merged head 8f3fe517)

One defect, from the overnight `betty` merge (betty #160), not from this
PR's own files:

- **Settings page lost its header.** betty #160 added `BETTY_APP_ROUTES`,
  mapping `settings` to the platform app route (`/settings`), and made the
  shell render the header only when `bettyModuleForPath(pathname)`
  resolves. On `/betty/settings` it no longer resolves, so `BettyShell`
  rendered no `BettyHeader` at all — no page title, no notification bell,
  no profile menu (which holds this PR's "Betty settings" link). On the
  PASSed head 5d4ce48e the header rendered with `moduleId="settings"`.
  Reproduced with a new shell test (failed before the fix, passes after).
- **Fix (this branch, `betty-shell.tsx`):** the shell resolves
  `/betty/settings` to `"settings"` explicitly when the module lookup
  misses, with a comment recording why. `modules.ts` is untouched:
  whether `bettyModulePath("settings")` should be `/betty/settings` or
  `/settings` is an owner decision for the `betty` branch, not this PR.
  The same header loss also affects `/betty/chat` (#181) — not fixed
  here, flagged for that PR's re-review.
- **No duplication from betty #160:** it adds account-vision decks,
  monthly-perspective, whats-new, help and architecture-built pages; none
  of its files overlap this PR's settings files, and it adds no
  `betty.settings` en.json keys. The merge itself was clean (the merged
  tree differs from betty only by this PR's 12 files).
