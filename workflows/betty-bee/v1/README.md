# BEE import dry-run definition (draft, #242)

Draft workflow `bee-import-dry-run`: a manual trigger and a plan summary. It has no table-write, network, or schedule nodes and must not be activated.

The dry run itself is the importer on recorded synthetic fixtures (PR #225, `scripts/betty/bee_import.py --fixtures DIR`). A live write is refused unless `BEE_IMPORT_ALLOW_LIVE=1`, `BEE_IMPORT_ALLOW_WRITE=1` and `--bee-222-suppression-live` are all set, and it stays gated on Betty-BEE #40.

Checks: `python3 -m json.tool workflow.json` parses the file. The importer tests are on PR #225 head `75a7ea15b`.
