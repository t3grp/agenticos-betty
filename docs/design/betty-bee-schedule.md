# Betty BEE intake schedule and source pointer (repo only)

Decided 2026-12-14: the `bee-intake-promote` workflow is published and scheduled
twice a day; dashboard-table ingestion is scheduled twice daily aligned with it.
Marley owns the source pointer. Live provisioning waits for the 1.120.0 deploy to
verify; this page is the prepared contract, not evidence it is applied live.

## Schedule

- `bee-intake-promote` starts from `trigger.schedule`, cron `30 6,18 * * *`.
  The platform reads a cron in the workflow's timezone and in UTC when the
  workflow has none, so provisioning sets `settings.timezone` to
  `Asia/Singapore` before publishing: ticks fire 06:30 and 18:30 SGT.
  Publishing is what switches the schedule on, and it needs a member session
  who can run the workflow (an API key cannot publish an unattended trigger).
- Provisioning paths, both idempotent: `bee_pipeline_install.install` in-process,
  and `scripts/betty/rollout_bee_workflows.py --apply` over the API. Reapplying
  the same graph in the same timezone cuts no new version.
- Dashboard tables: `scripts/betty/run_dashboard_import.py` under
  `scripts/betty/systemd/betty-dashboard-import.timer` at 06:45 and 18:45
  Asia/Singapore, fifteen minutes after each intake tick. The importer is a
  host CLI holding source-database and API credentials, so it cannot be a
  workflow node; the timer is its schedule. It fails closed on missing
  environment, refuses to overlap itself, logs start/finish/exit to the
  journal, and the import upserts keyed rows in place, so a rerun is safe.
  Operator steps on the ingestion host: install the units, provide
  `/etc/betty/dashboard-import.env` (private, never in git), adjust
  `WorkingDirectory`, `systemctl enable --now betty-dashboard-import.timer`.

## Source pointer

- Where it lives: the `pointer` record (`external_id = "pointer"`) in the
  org's `Betty · bee_sync_runs` table; its `content_revision` column is the
  active revision, `"none"` before the first import. Each promoted run also
  writes a `run-<workflow_run_id>` log row beside it.
- Who advances it: only `bee.write_pointer`, the last step, in one transaction
  under the table row lock, after every `bee.write_table` for the run has
  succeeded and only when the pointer still holds the revision the run was
  planned against (the snapshot read before intake). Marley owns the producer
  side: stage a fresh payload through `POST /bee/payloads` before each tick.
- How a tick gets its payload: the schedule input names no ref, so
  `bee.intake` claims the newest unexpired staged payload in the pinned org
  (one-hour TTL). The batch is not consumed, so a run that fails before the
  pointer moves can be retried against the same payload while it is fresh.
- Fail-closed, no silent re-ingest:
  - Nothing fresh staged: intake fails `BEE_SOURCE_NOT_STAGED`; no writes,
    pointer unchanged.
  - Staged revision already active: promote refuses `already_active`; the
    writers never run, pointer unchanged.
  - Pointer moved during the run: promote refuses
    `active_revision_changed`, or the pointer write refuses
    `POINTER_REVISION_CHANGED`; the winner's revision stands.
  - Partial write failure: earlier table upserts are keyed and replay-safe,
    the pointer does not advance, and the next tick re-plans against the old
    revision.
  - Gate: `bee.*` nodes run only with `BETTY_BEE_WORKFLOWS_ENABLED=1`, only
    in the pinned `BETTY_BEE_ORGANIZATION_ID` org, only real mode, only
    API- or schedule-started. Everything else is refused before the handler.

## Owed at deploy verification

1. Apply rollout with a member session token; confirm `live_trigger` is
   `trigger.schedule`, `trigger_active` true, timezone `Asia/Singapore`.
2. Stage a synthetic payload, run once manually, confirm pointer advance;
   confirm the next tick with nothing staged fails closed.
3. Install the dashboard timer on the ingestion host; confirm one run's
   journal lines and table counts.
