> SUPERSEDED by v7 (#222 corroboration rewrite). The executable drafts and their generator were removed; this README and the check outputs are kept as evidence only.

# Betty research workflows v6 (#222): every publication goes through the guard

Supersedes v5 on this branch (v5 kept for history). Drafts only: unpublished, not installed, not deployed.

## What changed
- New server-side node `betty.research.publish` (app/services/betty_research_publish.py + workflow node). It is the only path to storable rows:
  - drops every guard-owned field (figure_status, withheld_reason, privacy_status) from graph input;
  - server-stamps row_id (new rows) and, for briefs, brief_date (Singapore date);
  - parses ID-list fields (JSON text from the table) into lists before the guard reads them;
  - calls the real `publish_research_rows` (held names load server-side; not an input);
  - returns ONLY the rows the guard lets through; any ResearchGuardError becomes a failed step, so nothing downstream runs.
- No new public endpoint, route or auth. Node is workflow-internal.
- Findings: analyst -> guard -> upsert. Privacy: guard re-review of checked findings -> upsert. Brief: guard (needs stored findings) -> upsert -> notify. Writes and notifications come after the adapter.
- Cross-check sets check_status and status (verified/disputed) and no privacy decision.

## Verified offline (real guard; stubbed app package; synthetic data)
- check_offline.py: 13/13 PASS (count 3 withheld; valid stored; held name blocked; graph pass flag ignored; guard decides; batch close counts withheld; equal counts kept; brief fails closed without findings; brief citing withheld refused; brief date server-stamped; re-review keeps row_id).
- chain-output.txt: single observation -> stored finding, never citable, brief fails closed (RESEARCH_GUARD_ERROR). Seven-observation aggregate n=7 -> one brief. n=3 aggregate -> withheld, no brief.
- NOT run: repo pytest suite, pinned validator, any Boat/deploy/import. No dependency install.

## Open items (for source review)
1. ANALYST BLOCKER: the guard drops ID lists under 5 entries, and a finding with fewer than 5 observation IDs cannot be re-reviewed or cited. The shipped analyst (one observation per trigger) therefore produces findings that never reach a brief. An aggregation rule over >= 5 observations is needed; it is not in source.
2. Status 'verified' is set by the cross-check graph step, not by the guard. A brief's citation therefore depends on a graph-written verification flag. Decide whether verification must be server-owned.
3. Batch grouping keys are period_start, period_end and unit. Findings carry no metric or source field, so unrelated metrics in the same period share a group (conservative: may over-withhold). Decide the grouping fields.
4. Held-name list: server-only via BETTY_HELD_NAMES_FILE / BETTY_HELD_SINGAPORE_ROWS_FILE. Not in the workflow, not in the repo.
5. Node category "betty" and registration are unverified against the registry schema (no deps installed).
6. Install-time IDs (tables, column ids, recipients) are synthetic fixtures and listed as unresolved.

## Acceptance (integration, real guard) — added after review request
Fixtures reuse #226's synthetic rows and held names. Only the held-copy file and source-host env are mocked; no verdict is simulated.
- backend/tests/betty/test_research_publish_acceptance.py (11 tests): valid supported row may brief; count 3 withheld and cannot be cited; held name blocks; graph pass flag cannot pass a held row; missing citation blocks; disputed finding cannot be cited; batch difference withholds both rows; missing held file fails closed; missing source hosts fail closed; brief without stored findings fails closed; graph brief date overwritten.
  Offline run: `python3 -I workflows/betty-research/v6/check_acceptance.py backend` -> RESULT 11/11 (acceptance-output.txt). Under pytest: `pytest backend/tests/betty/test_research_publish_acceptance.py` (not run here).
- backend/tests/betty/test_research_publish_graph.py (4 tests, JSON only): every upsert/notification follows a guard step (loop scope counted); no literal or config sets a guard-owned field; no held name or held-file reference in any graph; unresolved list names every deployment reference. Run: `pytest backend/tests/betty/test_research_publish_graph.py`.
- backend/tests/betty/test_research_publish_node.py (3 tests, needs pydantic): node returns only storable rows; guard error becomes Failed; unconfigured step fails. Not run here (no dependencies, per instruction). CI only.

## Unresolved deployment references (explicit; nothing deployed or activated)
- Table IDs: Betty research observations, findings, briefs (install-time).
- Column IDs for filters: check_status, privacy_status, figure_status (install-time).
- Member recipients for notification.send (install-time).
- Held-name files (BETTY_HELD_NAMES_FILE, BETTY_HELD_SINGAPORE_ROWS_FILE): server-side only; deployment must supply them. Not in repo.
- Source hosts (BETTY_RESEARCH_SOURCE_HOSTS): deployment value; empty means fail closed.
- Analyst aggregation rule over >= 5 observations: not in source. Shipped analyst is blocked until it exists.
- Node registration: category "betty" and the registry schema unverified (no dependencies installed).
- Activation: none. Workflows stay draft; no publish, no schedule, no notification recipients.

## Test commands (for review)
- Offline acceptance (real guard): `python3 -I workflows/betty-research/v6/check_acceptance.py backend`
- Offline graph structure: run `tests/betty/test_research_publish_graph.py` functions directly, or `pytest backend/tests/betty/test_research_publish_graph.py`
- Full CI: `pytest backend/tests/betty/test_research_publish_acceptance.py backend/tests/betty/test_research_publish_graph.py backend/tests/betty/test_research_publish_node.py` (dependencies required; not run here)
