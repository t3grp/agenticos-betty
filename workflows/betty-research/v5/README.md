> SUPERSEDED by v7 (#222 corroboration rewrite). The executable drafts and their generator were removed; this README and the check outputs are kept as evidence only.

# Betty research workflows v5 (#222) — drafts, unpublished

Base: feat/betty-research-guard-220 (cfdc4e959224aece3a1458d9e3ae955012e32e7a), which holds the real research tables (`scripts/betty/create_research_tables.py`) and the server-side guard (`backend/app/services/betty_research_guard.py`).

## What changed from v4 (defects fixed)
- Real schema: labels and enums from the #220 table script (figure_status value|withheld, check_status pending|verified|disputed, privacy_status pass|block, status draft|verified|disputed).
- No invented n. Analyst copies the collector's n and figure fields from the observation. n below 5 or missing gives figure_status withheld with reason small_count.
- Cross-check: verified only if citations (source_url https, binding_key, content_sha256) and observation ids are present and nothing upstream is disputed; otherwise disputed with a note.
- Privacy: pass only when check verified, figure value, not held, and a server guard verdict of pass is present. Otherwise block (fails closed).
- Brief: cites only findings with check verified, privacy pass and figure value (three filters on three columns). Summary is constant text, so no numerals reach a free-text field.
- Foreach done path wired to core.output (structured from the loop done port). Loop body uses scope_id, as in the batch-report journey test.

## Open items (kept explicit)
- GUARD GAP: no workflow node calls publish_research_rows. privacy_status cannot reach pass in the shipped draft. The fixture passes only with a simulated guard verdict.
- Held-name list stays server-side (BETTY_HELD_NAMES_FILE). The workflow never holds it.
- brief_date: a writer-controlled date must be stamped server-side. Not set here.
- Install-time IDs (table, column, recipients) are synthetic fixtures and listed under unresolved. Agent pin is not used.
- Analyst aggregation: one observation per finding, copying the collector's n. The real rule is not in source.

## Verification
- Node, edge and binding references: checked by script.
- Full-chain fixtures (check_v5.py, output in fixture-output.txt): A count3 withheld; B valid n7 briefed (with simulated guard pass); C disputed blocked; D held name blocked; E missing citation blocked. Free text has no numerals. Summary has no numerals.
- NOT run: the pinned validator (`validate_nodes.py`). No dependency sync was done, per instruction. Stage is drafted, not checked.

## Files
analyst.v5.workflow.json, cross-checker.v5.workflow.json, privacy-reviewer.v5.workflow.json, brief-writer.v5.workflow.json, build_v5.py (generator), check_v5.py (fixtures), fixture-output.txt.
