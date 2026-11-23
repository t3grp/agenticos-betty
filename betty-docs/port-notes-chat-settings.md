# BettyOS Chat + Settings — port notes

**Scope:** the Chat (Ask Betty) and Settings phase of the Betty Next dashboard
port, after the three dashboard streams (#172 / #173 / #175). Base `betty`.
Draft PRs only — no merge without Sherman's explicit go-ahead for that exact PR.

**Source:** `t3grp/Betty` main @ `65386ff7` (see `GAP_AUDIT.md` §1c).
**Preserved divergences:** MY in scope in BettyOS but out of scope in Betty
Next (#400); gates on `tables:view`, not per-user entitlements; routes
namespaced `/<locale>/betty/<module>`; Knowledge stays hidden/404 — not built.

## Chat (Ask Betty) — built as a UI on the platform's chat

Source: full product — 12 API routes (`app/api/ask-betty/`, streaming
`runAskBettyTurn` pipeline), page context + seed prompts + grounding
guardrails, chat persistence, floating launcher on every module page, admin
feedback surface.

BettyOS build (draft PR, branch `feat/bettyos-chat-ui`):

- `/betty/chat` replaces the `BettyComingSoon` placeholder with `BettyChat`
  (`frontend/src/components/betty/betty-chat.tsx`), wired to the seeded
  "Betty" agent (`scripts/betty-agent-seed/seed.py`, whose prompt carries the
  Ask Betty grounding guardrails) run through the platform's `ChatContainer`
  with its conversation persistence. No streaming pipeline is invented; the
  platform's agent run is the pipeline.
- Page context from the Betty scope (`country` / `sector`) via
  `AssistantPageContext`; three seed prompts transcribed from
  `buildExecutiveBettySuggestions` (only the three answerable from
  Tables-backed evidence — the source gates the plan/market/action prompts on
  data availability, which BettyOS does not establish per module).
- Betty-scoped thread handling: keeps an open Betty thread, otherwise starts
  a fresh one addressed to Betty; the recent list shows only Betty threads.
  A `?id=` thread is taken as addressed.
- When the Betty agent has not been seeded, the page renders a pending state
  naming `scripts/betty-agent-seed/seed.py` instead of a dead chat box.
- The nav's "Assistant" tab links to `/betty/chat` (scope query preserved)
  instead of the disabled button it was.
- `betty#160` (merged into `betty` while this PR was open) added
  `BETTY_APP_ROUTES` mapping `chat` to the platform `/chat`. That mapping is
  wrong for Ask Betty: the platform chat has no seeded Betty agent, page
  context or seed prompts, and it broke the nav link (Assistant tab pointed
  at `/chat`) and left `/betty/chat` with no `BettyHeader`
  (`bettyModuleForPath("/betty/chat")` returned null). This PR removes `chat`
  from `BETTY_APP_ROUTES` so `bettyModulePath("chat")` is `/betty/chat` again;
  `settings` keeps its app-route mapping (its Betty page lives on #182's
  branch, so that mapping is #182's to revisit, not this PR's).
- `chat` is deliberately NOT added to `BETTY_BUILT_MODULES`: the header's
  data-status chip observes a module Tables query, and chat has none — adding
  it would show a bogus market-query status. Same for `settings` (below).

### Chat — pending (needs a backend or an owner decision)

- Betty's own streaming turn pipeline (`runAskBettyTurn`, 12 ask-betty API
  routes) is NOT built — the platform agent run stands in for it. A dedicated
  pipeline would need a backend decision, not a UI port.
- Floating launcher on every module page: not built.
- Admin feedback / answer-ratings surface: not built (see Settings admin tabs).
- Conversation visibility: sessions are the platform's person-bound
  conversations; the earlier parity doc's exclusion stands until an owner
  decision on conversation visibility.
- No figure comparison applies (chat has no figures); no invented data.

## Settings — (added by the Settings PR; see below)
