# Singapore market binding 4: v2 capability contract

**Status:** design only for #130 / #344. This note does not activate the SQL, import rows, change the app, alter grants, or publish a release. Example values below are synthetic.

## Contract and compatibility

Binding 4 remains the single market binding and the existing `agg_sg_market` virtual table remains the delivery table. Do not create a sixth binding or replace the current table. Preserve the existing columns and records used by current consumers:

- `view_id`
- `slice_key`
- `country_code`
- `payload`

The current importer reuses a same-named virtual table without altering its schema. It fails with `COLUMNS_MISSING` if the source starts returning columns that the table lacks. Therefore, before any future manifest change, add nullable top-level `sector`, `role_family`, `capability_key`, and `posting_count` columns to the existing table through a separately reviewed schema migration. Do not rely on import to add them. Keep the legacy columns, labels and key intact; no destructive rename or type change.

The importer continues using the established table key `[view_id, slice_key]`. Keep every current `view_id`, `slice_key`, and payload shape unchanged. New records use `view_id = 'market'` and a versioned `slice_key` beginning `capability_v2:`. Encode the tuple (country, capability key, sector, role family) with an unambiguous length-prefixed encoding. Require the final joined key to fit the importer's 255-character external-id limit; reject an overlong identity rather than truncate or hash it. This keeps new keys disjoint from existing slice keys and unique for each country × capability × sector × role-family cell.

For a synthetic illustration only:

| view_id | slice_key | country_code | sector | role_family | capability_key | posting_count |
|---|---|---|---|---|---|---:|
| market | capability_v2:…(encoded tuple) | SG | Synthetic sector A | Synthetic role B | ai_adoption | 12 |

## Scope and totals

Every v2 row carries `country_code`, `sector`, and `role_family` as top-level virtual-table columns. These labels align with #335’s scope aliases: country uses `country_code`, industry accepts `sector`, and role-family accepts `role_family`. The server must apply the viewer predicate before listing, counting, exporting, or reading a record. Public/publisher-fallback reads remain denied when #335 enforcement is enabled. Keep the feature flag off until schema migration, all read surfaces, grants and consumer behavior have been reviewed.

V2 `posting_count` is a distinct count of eligible `job_posting_id` per country × capability × sector × role family. Deduplicate posting/skill candidates before counting; a posting with several matching skill tags counts once in each applicable capability cell. Do not sum different capability counts into a total posting count because capabilities can overlap.

Keep existing `skill_demand` and its payload unchanged during rollout. It is a legacy country-wide skill total, not a scoped subset. Never relabel it as a sector or role-family total, use it as a fallback for a viewer whose scope excludes it, or add it to v2 values. The consumer should use v2 as the only source for capability-by-scope cells. Existing readers can ignore the unknown `capability_v2:` slice key; the updated reader should prefer v2 and must not render both old and new values as one measure. For a viewer with a constrained scope, no v1 country total may appear in the capability panel if it is not authorized by the server predicate.

## Suppression and size limits

Apply the joint privacy gate before emitting a v2 row or any associated dimension label:

- Require at least five distinct eligible postings in each country × capability × sector × role-family cell.
- Also withhold the cell when a related skill, company, or source subgroup is below five, or its complement within the parent is between one and four.
- Inherit the final redaction/withholding decisions from the related skill, company-posting, sector-pulse, and source-posting feeds. If any required parent is withheld, withhold the v2 cell and its labels too.
- Never publish a withheld marker, suppressed count, excluded-member label, or a residual from which a suppressed cell can be reconstructed. Missing/withheld is not zero.

Retain the binding’s existing upper bounds: at most 1,000 result rows and at most 1,000,000 serialized bytes in any record. Also stay within the importer’s 5,000-row aggregate cap, per-record limit, configured per-table row/storage quotas, and organization storage quota; the strictest limit wins. Recompute the estimate after adding the top-level fields. If any bound is exceeded, skip the aggregate as a whole and report the limit; never truncate a cohort or silently drop rows.

## Rollout and rollback

1. Keep the current manifest output, table, app reader, #335 flag and grants unchanged while this contract receives independent review. No import or release is part of this stage.
2. Before implementation, review a migration that adds only nullable fields to the existing table and a manifest revision that preserves every legacy slice/key and emits v2 rows. Confirm top-level predicates cover list, query, count, export, single-record and app reads before enabling the flag.
3. Update the consumer to render v2 cells only after scope-filtered delivery. Keep the legacy skill feed available for older consumers; do not combine its totals with v2.
4. Enable only after the scope/privacy review and data contract are approved. Verify the actual consumer and table readback before any wider release.
5. To roll back, disable v2 emission and restore the prior consumer behavior. Leave legacy slices and existing keys intact. Do not assume a keyed import prunes v2 rows; any removal of imported v2 records needs a separately reviewed cleanup step. Keep the added nullable columns until a later reviewed migration proves no reader depends on them.

**References:** #344 draft at `3c41708af481ee4c4c228974eb535b6b728042e3`; base `betty` at `96e41915847cc59ea7809a3b356928c222eb790a`; #335 scope draft at `c940ff77cbe4ef0f5e6edbf4eb911fcdbb06d064`; importer contract in `scripts/betty/import_dashboard_tables.py` (table reuse, column matching, keying and limits).
