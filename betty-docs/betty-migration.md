# Moving Betty to BettyOS

Status: plan. Bee import (#219) is in build: dry run on fixtures only, not live. Everything else is not started. Read from code only (Betty `main`, AgenticOS v1.52.0 on `betty`), nothing run against live systems.
Betty = `t3grp/Betty` `betty-next` (Next.js, Postgres, Bedrock; betty.accenture.com). BettyOS = this repo, https://bettyos.t3.group.

**Position:** no big-bang. Move Ask Betty's conversation layer first (phase 1), keep dashboards and data on Betty, cut the domain over last and only with Sherman and Accenture sign-off.

## 1. Inventory

Effort: S under 3 days, M 1-2 weeks, L over 2 weeks. Phases: 1 = Ask Betty agent in BettyOS; 2 = AI workloads (runs, KB, artifacts); 3 = data and workflow modules; 4 = auth and cutover; "stay" = no move planned.

| Feature | Betty files | AgenticOS equivalent | Effort | Phase |
|---|---|---|---|---|
| Ask Betty chat | `betty-next/lib/betty/ask-betty-*.ts` (agent 856 lines, planner, answer guard, evidence, outage), `betty-next/app/api/ask-betty/*` (12 routes) | Agent + MCP tools | M | 1 |
| Ask Betty instructions + admin | `betty-next/lib/betty/ask-betty-instructions-*.ts`, `betty-next/app/api/admin/ask-betty-instructions` | Agent system prompt (versioned on publish) | S | 1 |
| Ask Betty skills + admin | `betty-next/lib/betty/ask-betty-skills/*` (built-ins written as strings in `builtin.ts`), `betty-next/app/api/admin/ask-betty-skills` | Skills (`/api/v1/skills`) | M | 1 |
| Ask Betty feedback admin | `betty-next/app/api/ask-betty/feedback`, `betty-next/app/api/admin/ask-betty-feedback` | Ratings (`admin_ratings`) | S | 1 |
| Ask Betty data tools (`listDatasets`, `queryDataset`, `queryMetric`) | `betty-next/lib/betty/ask-betty-data/*` (RBAC-governed dataset layer) | None; needs new MCP tools on Betty | L | 1 |
| Ask Betty write tools (propose + approve) | `betty-next/lib/betty/ask-betty-write/*` (`closeDataRequest`, `createKbCollection`, `saveDataset`...) | MCP tools + AgenticOS approval | M | 2 |
| Blocks / visual catalogue | `betty-next/lib/betty/ask-betty-blocks/*` (catalogue.json: 103 blocks), `betty-next/app/api/ask-betty/blocks/refresh` | None | L | stay (see gaps) |
| Chat sessions, attachments, import | `betty-next/app/api/ask-betty/sessions*`, `attachment`, `betty-next/lib/betty/chat-session-store.ts` | Conversations + files | M | 1-2 |
| Agent runs | `betty-next/app/api/agent-runs/*` (6), `betty-next/lib/betty/agent-runs/*`, `betty-next/lib/betty/agent-runtime.ts` (2102 lines) | Agent runs / triggers | M | 2 |
| agent-worker | `agent-worker/src/*` (Claude Agent SDK on Bedrock, tools `analyseData`, `compute`, `searchKnowledgeBase`, `createDeck`, `createMotionStory`) | Agent + MCP tools; decks and motion stay on Betty | L | 2 |
| Artifacts | `betty-next/app/api/artifacts/*` (5), `betty-next/lib/betty/agent-runs/artifact-store.ts` | Artifacts (`docs/artifacts.md`) | M | 2 |
| Knowledge base | `betty-next/app/api/knowledge-base/*` (12), `betty-next/lib/betty/knowledge-base/*` (chunking, embed Cohere v4, sync sources) | Knowledge bases (`/api/v1/knowledge-bases`) | M | 2 |
| Rooms | `betty-next/app/api/rooms/*` (4), `betty-next/lib/betty/room/*`, `betty-next/app/(dashboard)/room` | Closest: conversations / sharing; no equivalent | M | 3 |
| Market research | `betty-next/app/api/market-research/*` (47 routes), `betty-next/lib/betty/market-research/*`, `betty-next/lib/betty/m4-market-*.ts` | None; stays a Betty app, reached as MCP tool `market.intel` | L | stay |
| Dashboard modules | `betty-next/app/(dashboard)/*` (20 pages: market-validation, monthly-perspective, ddss-sea, clients, ao, audit...), `betty-next/lib/betty/dashboard-*.ts` | None (AgenticOS is chat/agent, not BI) | L | stay |
| Auth: email-code sign-in | `betty-next/lib/betty/auth-email-code.ts` (5 min TTL, 3 attempts), `betty-next/app/api/auth/*` | Password/OIDC login; no email-code flow | M | 4 |
| Auth: invites, grants, admin list | `betty-next/lib/betty/invites.ts`, `betty-next/app/api/admin/{invites,grants}`; roles `viewer`/`admin` plus country, industry, role-family, feature scopes | Invitations (`/api/v1/invitations`), roles, groups; no row/country scopes | M | 1 (users), 4 (scopes) |
| Bee sync | `betty-next/app/api/bee/*` (3), `betty-next/lib/betty/bee-runs.ts` | In build (#219): `scripts/betty/bee_import.py` pulls BEE's read API v2 for the 17 allowlisted sources into `Betty · bee_*` Tables. Dry run only, not live. The Betty app's sync stays. | M | stay |
| Data intake | `betty-next/app/api/data-intake-jobs/*` (5), `betty-next/lib/betty/intake/*`, `betty-next/lib/betty/actions/intake.ts` | None | L | stay |
| Planning | `betty-next/app/api/planning/*` (12), `betty-next/lib/betty/planning/*`, `run-scenario` action | None; `actionPlanning.runScenario` via MCP | L | stay |
| Admin: usage, audit, backups, readiness | `betty-next/app/api/admin/*` (15) | Admin stats, audit (different shape) | M | 4 |

## 2. LLM provider

Betty production uses **Amazon Bedrock only**: `betty-next/lib/betty/model-gateway.ts` (`BETTY_MODEL_TABLE`) and `agent-worker` (Claude Agent SDK on Bedrock).

| Role | Default model id (env override) |
|---|---|
| agent-default, synthesis | `global.anthropic.claude-opus-5-5` (`BETTY_BEDROCK_AGENT_DEFAULT_MODEL`, `BETTY_BEDROCK_SYNTHESIS_MODEL`) |
| classify | `global.anthropic.claude-sonnet-5-5` (`BETTY_BEDROCK_CLASSIFY_MODEL`) |
| embed | `global.cohere.embed-v4:0` (`BETTY_BEDROCK_EMBED_MODEL`) |

Only `AWS_REGION` is required; credentials come from `AWS_BEARER_TOKEN_BEDROCK`, static keys, or the default AWS chain (EC2 role `betty-prd-ec2-bedrock-role`). Overrides on the live app (Coolify env) were not read, so "default" may differ in production: **verify before phase 1**.

AgenticOS match: provider `bedrock`, no key. A profile names no vault secret (one that does is refused); the run uses boto3's default credential chain (the EC2 instance role) and `AWS_REGION=ap-southeast-1`. Create one profile with the Opus id and a second with Sonnet for light routes. Betty notes Opus/Sonnet 5.5 reject forced tool choice and temperature (`model-gateway.ts` L33-34): pydantic-ai's Bedrock profile already omits both for these ids, and `backend/tests/test_bedrock_chat_models.py` checks it with a mocked client. The role needs `bedrock:InvokeModel*` on the `global.` inference profiles. Not checked: a live call.

## 3. Phase 1 plan: a "Betty" agent that answers what Ask Betty answers

| # | Step | Owner | Done check |
|---|---|---|---|
| 1 | Add Bedrock model profile (section 2) with a dedicated invoke-only IAM user; secret goes in the sealed org vault, never in git | backend | A one-line chat in BettyOS on the Opus profile returns text; Bedrock invocation shows in CloudTrail |
| 2 | Port the system prompt: export Ask Betty's assembled instructions (`ask-betty-agent.ts` base + admin addendum from `/api/admin/ask-betty-instructions`) into the agent's prompt. Strip references to blocks and tools that will not exist | backend | The published agent prompt has no mention of a tool absent from the agent's tool list (grep check) |
| 3 | Port skills: convert each `builtin.ts` skill (YAML header + steps) to an AgenticOS skill; drop `answer_blocks` and `prefer_datasets` lines until the tools exist | backend | `GET /api/v1/skills` lists every ported skill; each loads without validation errors |
| 4 | Connect Betty's MCP endpoint as an MCP server. Betty issues no per-user keys: one env var `BETTY_MCP_API_KEY` on the Betty app, sent as `x-mcp-api-key` or `Authorization: Bearer`. Sherman generates a new random value, sets it in Coolify on `betty-next-image`, and pastes the same value into the BettyOS MCP connection header (vault). Endpoint: `https://betty.accenture.com/api/mcp` (public path, no private network needed). Both apps are on the Betty AWS box, so an internal URL is possible only via a shared Docker network plus `MCP_ALLOWED_HOSTS` in BettyOS (private addresses are blocked by default); not needed for phase 1 | backend | BettyOS shows the server reachable with 6 tools; asking "SG job postings for data analysts" calls `market.intel` and quotes its result |
| 5 | **Blocking prerequisite on Betty (backend, a Betty PR, not this repo):** `betty-next/app/api/mcp/route.ts` answers only `tools/list` and `tools/call`. It has no `initialize` and no `notifications/initialized` (returns -32601), and is POST-only JSON. AgenticOS probes with `initialize` first and skips servers that fail it, so the connection will not attach. Add `initialize` (+ `ping`), keep it streamable-HTTP compatible | backend | Probe from BettyOS succeeds; contract test posts `initialize` and gets `protocolVersion` |
| 6 | Add dataset tools to the MCP surface (`listDatasets`, `queryDataset`, `queryMetric`), because the 6 exposed tools are `market.intel`, `landscape.query`, `skills.gapAnalysis`, `actionPlanning.runScenario`, `view-screen`, `navigate`, which cover only part of what Ask Betty uses today. Requires deciding the caller's scope (see gap 3) | backend | A fixed list of 10 real Ask Betty questions gets the same figures from BettyOS as from Ask Betty (compare numbers, not wording) |
| 7 | Copy users into invitations: export `auth` invite/grant rows (email, role) from Betty, create AgenticOS invitations (`POST /api/v1/organizations/{org}/invitations`), one per email. Accenture addresses are real people: Sherman approves the list first. Betty fallback list in `auth-email-code.ts` (3 addresses) is the minimum | backend | Count of pending invitations equals count of approved emails; one invited test account signs in and sees only the Betty agent |
| 8 | Frontend: nothing in phase 1 beyond BettyOS's stock UI; a "Open in BettyOS" link in Betty's Ask Betty page is optional | frontend | Link opens bettyos.t3.group with the agent preselected |
| 9 | Run both side by side for 2 weeks; feedback via AgenticOS ratings | backend | Rating summary reviewed by Sherman; no P1 data-leak report |

## 4. Gaps

1. **Blocks / visual catalogue.** Ask Betty returns structured blocks from a 103-entry catalogue (`betty-next/lib/betty/ask-betty-blocks/catalogue.json`, rendered by `betty-next/components/AskBetty`, `betty-next/components/boardui`). AgenticOS has no such renderer. BettyOS would answer in markdown and artifacts, so every chart-card answer degrades. Embedding Betty's renderer in AgenticOS is a frontend project (L) and a fork divergence.
2. **Per-user entitlements.** Betty applies country, industry, role-family and feature scopes plus field redaction per signed-in user. The MCP route gives every caller one fixed session: role `viewer`, countries `SG` (widen with `BETTY_MCP_COUNTRY_SCOPES`), aggregate-only, export off, one shared key, no per-user identity or audit trail. Anyone in BettyOS reaches that one scope. Passing user identity through requires signed per-user tokens on Betty.
3. **Accenture-specific auth.** Betty signs in with email codes limited to invited addresses, with admin/viewer roles and scopes. AgenticOS supports password and OIDC (`OIDC_ISSUER` etc.), not email codes. If Accenture SSO is wanted, it is OIDC against Accenture's IdP, and nothing in either repo shows that approved.
4. **Data residency and hosting.** Betty's own docs target an Accenture-controlled AWS account with Bedrock via PrivateLink (`docs/release-1/accenture-bedrock-production-architecture.md`). BettyOS runs on the shared Betty AWS EC2 (2 vCPU, containers at low CPU priority), with no WAF, and model ids use `global.` profiles, which can route across regions. Residency, retention and invocation logging terms are not verifiable from code (`docs/compliance/subprocessor-register.md` says so). Moving Betty's conversations into a T3-run BettyOS may need Accenture's sign-off.
5. **Missing equivalents:** Rooms, planning cockpit, data intake, Bee sync, market research UI, 20 dashboard pages, `createDeck`/`createMotionStory`. These stay on Betty.
6. **MCP route fitness:** no `initialize`, no streaming, single global key (steps 4-6).
7. **Capacity:** the box is shared with production Betty; every BettyOS restart spikes load for about 3 minutes.

## 5. Recommendation

**Cut phase 1 after step 4 + 5 + 6 + 7**, i.e. a "Betty" agent in BettyOS that answers via MCP for invited users, with dashboards and blocks staying on Betty. Do not start phase 2 until the 10-question parity check passes and Sherman has signed off on the shared-scope decision (gap 2).

Do not promise visual parity: unless the block renderer is ported (L), BettyOS Ask Betty is a text and artifact experience.

**Cutting over betty.accenture.com** would need, at minimum:
1. Accenture written approval of the new hosting, region and Bedrock logging terms (gap 4), ideally the Accenture-account topology from the Release 1 architecture doc, not the shared EC2.
2. Per-user entitlement parity (gap 2) and the sign-in method agreed with Accenture (gap 3), with the invite list migrated and audited.
3. Dashboards, market research, planning and data intake either re-hosted or kept on Betty behind a path-based proxy, because BettyOS replaces none of them.
4. Dedicated host capacity (not the 2 vCPU shared box) and a rollback: DNS back to `betty-next-image`, which stays running through a 2-week freeze.
5. Sherman's go on the DNS change. The cutover is his decision and is last.
