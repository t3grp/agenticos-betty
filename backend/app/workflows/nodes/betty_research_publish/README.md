# betty.research.publish

This step recomputes findings or a grounded research brief from the configured research tables. It loads its own rows in the workflow run's organization; graph-supplied rows and stored review flags are not treated as evidence.

## Configure

- `mode`: choose `findings` to produce guarded findings and a review fingerprint, or `briefs` to produce a brief from a previously reviewed snapshot.
- `table`: the observations table.
- `findings_table`: the research findings table.

Both tables must match the expected research schema. Observations must come from the approved collector. The step fails closed if the collector is not configured, a table has a different schema, a row is refused by the guard, or the batch exceeds 10,000 rows.

## Bindings

The `out` port returns `rows` and an optional `review_fingerprint`. In `findings` mode, the fingerprint identifies the publishable findings for review. In `briefs` mode, bind that fingerprint to `review_fingerprint`; the step recomputes the current findings and refuses to return a brief if they changed after review.

The step reads tables but does not write them or send notifications. Connect its output to the workflow's table-writing step when the result should be stored.
