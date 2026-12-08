# research.intake

Reads the staged research payload by its ref, under the run's organization, and stages its
`observations` rows under a new ref. Output: `status`, `stage_ref`, `counts`. Never rows.
A payload without an `observations` list of rows is refused as `RESEARCH_PAYLOAD_MALFORMED`.
