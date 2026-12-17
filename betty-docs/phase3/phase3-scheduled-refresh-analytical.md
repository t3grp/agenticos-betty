# Betty Phase 3 — Scheduled Refresh (Analytical Store)

Status: implemented synthetic module + draft spec; workshop decisions below remain open. Public-repo safe: synthetic data only.
Source: prep extract spec (monthly MVP; daily channel-routing cadence in Feb).

## Purpose
Keep analytical tables/views fresh on a schedule without ever corrupting a
signed-off snapshot: idempotent loads, watermarks, quarantine, reconciliation
gates, and explicit staleness — so every brief can state "data as of X,
extract Y, N rows quarantined" instead of implying freshness.

## Scope / non-goals
- In: schedule definitions, incremental/idempotent load, validation gates,
  analytical materialisation (spine → view tables), backfill, run ledger,
  failure/staleness signalling.
- Out: source-system connectors (separate decision: daily extract vs
  connector), real-time streaming, mutating signed-off ATP snapshots.

## Schedule model
- Job: `job_id, extract_name, cadence (monthly|daily), due_by, owner_role,
  max_staleness_days, depends_on[]`.
- MVP defaults: AP27/ATP/MMS/revenue monthly (stale > 35 days quarantines,
  per prep); myScheduling monthly in MVP, daily from Feb channel routing.
- A job is due only when its dependencies succeeded for the same cycle;
  missed due-by raises a staleness flag on dependent views, not a silent skip.

## Load pipeline (per run)
1. **Land**: file `betty_<extract>_<yyyymmdd>.csv` in approved landing zone;
   record filename, row count, SHA-256, received_at. Same hash as last
   successful run → no-op `SKIPPED_UNCHANGED` (idempotent re-delivery).
2. **Validate** (prep §5): missing columns / duplicate PK / invalid month or
   RP → reject whole file; unmatched account/skill, negative FTE/revenue,
   stale extract_date → quarantine row with reason code.
3. **Reconcile**: three prep reconciliations (revenue→ATP, ambition→RP,
   skill demand→RP); output matched/unmatched totals, variance %, exceptions.
   Variance above config threshold (default 5%) blocks promotion to
   analytical tables unless owner_role records an override with rationale.
4. **Materialise**: build analytical tables into a new versioned partition
   (`cycle + run_id`); atomically flip the `current` pointer only on success.
   Prior partitions retained for audit/rollback (retention: workshop decision).
5. **Ledger**: append-only run record — job, cycle, status
   (`SUCCEEDED|REJECTED|QUARANTINED_PARTIAL|BLOCKED|SKIPPED_UNCHANGED|FAILED`),
   counts received/accepted/quarantined, hash, timestamps, override if any.

## Rules
1. Signed-off snapshots are immutable: refresh writes new partitions only.
2. No partial promotion: analytical `current` always points at a complete,
   reconciled partition or stays on the previous one with a staleness flag.
3. Backfill = re-run a past cycle into its own partition; never rewrites
   history in place; backfill runs are labelled in the ledger.
4. Every analytical row carries `source_file, extract_date, load_run_id,
   row_hash` provenance (prep §5).
5. Failure of one extract does not block unrelated jobs; dependent views
   show per-source as-of dates.
6. Agents may run refreshes and draft exception reports; promotion overrides
   and threshold changes need a named owner (no autonomous commits).

## Outputs
- `plan(cycle)` → due jobs in dependency order with staleness status.
- `run(job, rows, file_meta)` → ledger record + promoted/quarantined counts.
- `freshness()` → per-extract as-of, age days, status for brief headers.
- Exception report per load (prep §5 format).

## Acceptance criteria
- Re-delivering identical file is a no-op; changed file creates new partition.
- Planted duplicate PK rejects file; planted unmatched skill quarantines row
  only; both appear in ledger/exceptions with reason codes.
- Reconciliation variance > threshold blocks promotion; override with
  owner+rationale promotes and is ledgered.
- Failed run leaves `current` pointer and prior data untouched.
- Freshness reports stale monthly extract (>35d) as STALE, not fresh.

## Workshop decisions
- [ ] Daily extract vs connector for Feb channel routing (+ owner, cost)
- [ ] Reconciliation variance threshold and override owners
- [ ] Partition retention / rollback window
- [ ] Alert channel and SLA for failed/stale loads

## Implementation status

Module: `backend/app/betty_phase3/phase3_scheduled_refresh_analytical.py` (pure Python, stdlib only, synthetic
data only; no client/private data, secrets, or personal names). Agents draft;
named owners sign off -- no autonomous commits. Channel/threshold/taxonomy
values remain configuration pending the workshop decisions above, which are
intentionally left unticked.

- [x] Idempotent loads (SKIPPED_UNCHANGED), whole-file rejects (missing cols/duplicate PK/invalid month/RP), row quarantine with reason codes
- [x] Reconciliation variance gate blocks promotion; named-owner override with rationale promotes and is ledgered; agent override refused
- [x] Versioned partitions, atomic current-pointer flip only on success, backfill labelled in own partition, per-row provenance (source_file/extract_date/load_run_id/row_hash)
- [x] plan() dependency order with BLOCKED/STALE flags; freshness() reports STALE over max_staleness_days
- [x] Verification: `python3 backend/app/betty_phase3/phase3_scheduled_refresh_analytical.py` run locally,
  synthetic self-checks in `__main__` pass (`OK`). No CI run.
- [ ] Workshop decisions above (owners/thresholds/taxonomy) -- still open.
- [ ] Real-extract / signed-in-view verification -- not done; synthetic only.
