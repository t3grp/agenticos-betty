# BEE dry-run summary reconciliation (draft, #242)

This manual workflow is an offline adapter for synthetic input. Supply the
count-only JSON summary emitted by the PR #225 importer in fixture dry-run mode,
plus a synthetic target row-count snapshot. Its JSON Schema rejects non-dry-run
summaries and unknown fields. The Python step checks each importer's count
invariant (records = rows + filtered + type_filtered) and returns a per-table
row delta.

The revision is opaque and does not prove fixture provenance. Use only a summary
from the importer's --fixtures mode; the workflow has no live importer path.
The importer's log_written field is retained for summary compatibility; its
true value in dry-run output is not evidence of a BettyOS table write.

The workflow does not invoke bee_import.py: code.python.simple runs in the Monty
sandbox, which has no filesystem or network, and cannot start repository CLI
commands. It also has no table bindings or write nodes. The manual trigger
remains draft and unactivated. BettyOS may record normal workflow execution
history if a future operator runs it; this definition performs no BEE or BettyOS
table writes.

synthetic-input.json is example data. The focused backend integration test
validates the graph and drives the manual trigger, pure code step, and output
node through the workflow dispatcher using this fixture and synthetic variants.
It uses the integration test database; it does not access a live service or
write BEE or BettyOS table data.

The importer itself remains in PR #225 (scripts/betty/bee_import.py
--fixtures DIR); a live import remains gated by Betty-BEE #40, the two
environment guards, and the #222 suppression acknowledgement. This workflow
does not authorize importing, publishing, scheduling, or activating anything.
