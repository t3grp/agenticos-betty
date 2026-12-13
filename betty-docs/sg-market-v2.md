# Singapore market binding 4: v2 capability contract

**Status:** internal staging only for #130 / #344. The disconnected scoped-cell stage now checks each capability's distinct eligible posting union against the full SG sector cohort, withholds unsafe sector remainders, and re-evaluates the country gate. No rows reach the manifest output, import, app, grants or release. Examples are synthetic.

## Versioned table and slot

Keep the current `Betty · agg_sg_market` table, its records, schema and reader untouched as v1 rollback. Create a separate `Betty · agg_sg_market_v2` table for the versioned replacement. Binding 4 remains the only market slot: when all prerequisites below are met, swap only slot 4 to v2. This is not a sixth app binding. Keep slots 1–3 and 5 unchanged.

V2 is a proposed replacement carrying the existing market slices plus scoped capability cells. Binding 4's published result remains the existing country-level packed slices. The #344 query now defines an internal `capability_staged_final` CTE for eligible country × capability × sector × role-family cells, after cell, residual, country and related-feed suppression. These staged rows are not included in the final SELECT, are not imported, and do not yet have the snapshot or read-path controls required for v2 delivery. They are internal calculation, not a live v2 table or app output. Preserve each legacy slice's existing `view_id`, `slice_key`, and `payload` shape verbatim in the separate v2 table. Do not alter v1.

## V2 schema and collision-free keys

V2 retains the four legacy columns `view_id`, `slice_key`, `country_code`, and `payload`, and adds top-level `sector`, `role_family`, `capability_key`, `posting_count`, and `snapshot_id`.

- Every row in the v2 table, including copied legacy slices, carries the same non-null `snapshot_id` for its import generation. A missing ID makes the whole generation invalid; no row with a null ID may be served.
- Legacy slice rows keep their current keys and payloads. Their scope dimensions may be null only when those slices have no such dimensions, so a restricted viewer is denied by the viewer predicate.
- Each capability cell is a separate `view_id = 'market'` row. It has `slice_key` prefixed `capability_v2:`, top-level `country_code`, `sector`, `role_family`, `capability_key`, and `posting_count`, and a null `payload`. The v2 reader uses these scalar fields, never parses scope values out of JSON.
- The table key remains `[view_id, slice_key]`. Preserve legacy keys exactly. For a capability row, encode the tuple (country, capability key, sector, role family) with an unambiguous length-prefixed encoding after the version prefix. This makes v2 keys disjoint from legacy slice names and identifies one eligible cell.
- Before passing any row to the importer, calculate the exact joined external ID `view_id + "|" + slice_key`. Reject it if it exceeds 255 characters. Do not pass oversized keys to the importer: its normal behavior hashes overlong IDs, which is not allowed for these keys.

Synthetic illustration only:

| view_id | slice_key | country_code | sector | role_family | capability_key | posting_count | snapshot_id |
|---|---|---|---|---|---|---:|---|
| market | capability_v2:<length-coded tuple> | SG | Synthetic sector A | Synthetic role B | ai_adoption | 12 | synthetic-generation-01 |

## Viewer scope and snapshot gate

Every v2 row has top-level scope columns. Their labels match #335: `country_code`, `sector` (industry alias), and `role_family`. Apply the viewer grant in the server before any row is returned or counted. Deny public/publisher-fallback access and deny a row if the viewer lacks a usable grant or a required scope column/value is missing. #335's `BETTY_VIEWER_SCOPES_ENFORCED` currently defaults off; because its scope helpers return no additional restriction when enforcement is off, missing, or unknown, v2 must require an explicitly active, verified enforcement state as a separate fail-closed gate. Do not depend on app-only filtering.

Use an isolated staging namespace for every refresh. Its stable identity is the organization ID plus the immutable virtual-table ID, never the display name; table rename or name reuse must not join another organization's records. Store staged records under a generation-specific key/partition that includes the unique `snapshot_id` and the record key. Do not upsert a staged generation over the current generation's keys or reuse an old snapshot ID. Keep a small authoritative generation registry per organization/table identity with the current snapshot ID, status, expiry, and a monotonically increasing or otherwise unique generation token. This registry is the sole promotion pointer; a table name, import timestamp, or presence of rows is not evidence that a generation is current.

A refresh writes and validates only its isolated staging generation. If the current generation is still complete and unexpired, it remains readable while refresh runs. After all expected rows and gates pass, promote by one atomic compare-and-swap of the registry pointer from the generation observed at refresh start to the new complete generation. Competing writers cannot overwrite one another: only a writer whose expected current pointer still matches may promote; a loser leaves its generation non-current and must restart against the new pointer. Retire or garbage-collect abandoned staging generations only through a separately safe lifecycle; readers never discover them by scanning rows.

Partial refresh outcome (synthetic): if a refresh has some missing or malformed rows, duplicate keys, import error, or a failed count/size/suppression check, mark that generation incomplete/invalid and do not move the pointer. The prior generation remains available only while it is still current, complete, unexpired, and enforcement remains active. If no valid prior generation exists, v2 is unavailable. No partial rows or counts are served, and there is no fallback to v1 totals.

Expiry outcome (synthetic): when the current generation reaches its expiry, deny all v2 rows and counts even if stored rows remain. Mark the pointer expired or clear it atomically; do not silently fall back to an older generation or v1. A later refresh must create a new generation and pass the full promotion gate. Explicit invalidation, disabled/unknown enforcement, or lost/unknown grant state also denies all reads immediately.

Every row in the v2 table, including copied legacy slices, carries the same non-null `snapshot_id` for its generation. A missing ID invalidates the whole generation; no row with a null ID may be served. Import only after viewer-scope enforcement is active and grants for intended viewers are verified. Preflight the expected row set and keys; reject the whole generation if any row is missing, duplicated, malformed, or over a limit. Promote only after all expected legacy slices and proposed capability cells are imported completely and count, key, completeness, and size checks pass. Every read matches each row's `snapshot_id` to the authoritative current-generation ID and requires status complete and unexpired.

The current #335 draft provides viewer scope predicates but does not establish an active-generation registry or freshness predicate. **Missing prerequisites:** add and review a server-side current-snapshot gate and a known enforcement-state check. Every v2 read, including count, must require enforcement explicitly enabled, a usable verified grant, and a row-generation ID equal to the authoritative current complete/unexpired ID. If enforcement is off, missing, unknown or unavailable, deny all v2 reads and counts, even when a generation pointer exists. Apply these conditions on every direct read path: list/query, count, export, single-record, linked/read-through and app/API reads. Verify enforcement and grants before any organization-visible v2 import. The #335 flag currently defaults off; do not import or swap slot 4 until enforcement is deployed, explicitly on and verified.

## Counts, legacy totals, and suppression

Count distinct eligible `job_posting_id` once per country × capability × sector × role-family cell after deduplicating posting/skill candidates. Multiple matching skill tags on one posting do not increase the posting count for that capability; counts across different capabilities may overlap and must never be summed as a unique-posting total.

Keep the v1 country-wide `skill_demand` total separate from v2 cells. Never relabel or fallback to a country total for a restricted viewer, and never add the v1 total to v2 values. The consumer renders v2 cells for capability-by-scope views and never presents v1 totals as scoped values. Legacy consumers can ignore the new `capability_v2:` slices; the migrated slot-4 consumer must not double-render v1 and v2 as one measure.

Apply the joint suppression gate before emitting a cell or any associated dimension label:

- Require at least five distinct eligible postings per country × capability × sector × role family.
- Withhold if a related skill, company, or source subgroup is below five, or its complement within the parent is one to four.
- Inherit final redactions from the skill, company-posting, sector-pulse and source-posting feeds. A withheld parent withholds the dependent capability cell and labels too.
- Publish no suppressed marker, count, excluded-member label, or reconstructable residual. Missing/withheld is not zero.

Retain the existing SQL limits of 1,000 result rows and 1,000,000 serialized bytes per record, the importer's 5,000-row aggregate cap, and all configured table/organization row and storage quotas. Apply the strictest limit to the whole generation. Recompute estimates for the new schema; reject the generation rather than truncate or expose a partial snapshot.

## Rollout and rollback

1. Keep v1, the current manifest, app reader, grants and #335 flag untouched while v2 and the snapshot gate receive separate review. No import or publication is included here. The current country-only SQL and proposed scoped-cell output must not be treated as interchangeable.
2. Implement and verify #335 viewer filtering plus the missing active-generation gate on every read path. Verify the grants and expiry policy before any organization-visible v2 import.
3. Create the new v2 table and load a complete snapshot. Keep it unreadable until the generation is atomically marked current. Only then change slot 4 to read v2; leave every other slot unchanged.
4. The consumer uses v2 scoped cells, not v1 totals, for capability-by-scope views. If v2 is absent, stale, incomplete or unauthorized, show unavailable; never fall back to v1 country totals.
5. To roll back, first invalidate v2's active generation so both app and direct API reads deny its rows. Then restore slot 4 to the untouched v1 table. Keep v2 rows stored but inaccessible; do not assume a keyed import prunes records. Any later deletion is a separately reviewed action.

**References:** #344 draft at `3c41708af481ee4c4c228974eb535b6b728042e3`; base `betty` at `96e41915847cc59ea7809a3b356928c222eb790a`; #335 scope draft at `c940ff77cbe4ef0f5e6edbf4eb911fcdbb06d064`; importer behavior in `scripts/betty/import_dashboard_tables.py`, including overlong-ID hashing at lines 331–343 and same-name table reuse at 351–376.
