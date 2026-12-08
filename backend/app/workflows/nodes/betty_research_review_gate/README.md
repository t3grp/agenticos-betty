# betty.research.review_gate

This pure step prevents a model's yes/no approval from skipping current findings. It allows the next step only when the reviewer supplied every ID from the current publisher output whose status is verified, whose check passed, whose privacy status passes, and whose figure is valued.

It does not decide whether a claim is true, change a finding, write a table, or notify a member. The publisher and privacy guard remain authoritative. If the candidate set is empty, the review is incomplete, an ID is malformed, or the model declines, the output is `approved: false` with a fixed reason.

`effect_kind="pure"`; retries are idempotent. No provider, database, or external call is made.
