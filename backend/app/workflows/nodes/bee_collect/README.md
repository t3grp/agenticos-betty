# bee.collect

Fetches the 17 official statistics pinned in `app/services/official_statistics.py` (data.gov.sg and
the World Bank, public and keyless) and stages them for `bee.intake`. It takes no settings or input.

- Polite: one request at a time per publisher, six seconds apart, within robots.txt. A 403 or 429
  ends the collection and is never retried.
- All or nothing: an unreachable, malformed or cut-off source fails the run, so the figures already
  shown stay. The error names the source.
- A dataset its publisher removed (404 or 410) is listed in `removed` and has no figures. More than
  three of those fails the run.
- Output: the staged payload's ref and counts. No figure leaves this node.
