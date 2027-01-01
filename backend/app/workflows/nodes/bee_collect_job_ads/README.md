# bee.collect_job_ads

Counts the job ads open on one job site by role (and by level on MyCareersFuture), with the pay
range advertised in up to 100 ads of each, every employer counted once, and keeps the summary for
the Job Postings tab. Owner decisions, 1 Jan 2027 (#515, #516). The rules are in
`app/services/job_ads.py`; how the Thai sites lay out a page is in `job_ads_thailand.py`.

- Setting: `site`, one of `mycareersfuture` (the default), `jobthai` or `jobtopgun`.
- Workflow, one per site: `trigger.schedule` (timezone `Asia/Singapore`), this step, `core.output`.
  Set its `max_concurrent_runs` to 1, so two runs never ask a site at once. Requests are at least
  six seconds apart.

  | Site | Cron | Requests | Takes about |
  | --- | --- | --- | --- |
  | `mycareersfuture` | `0 7 * * 1` | 52 | 8 minutes |
  | `jobthai` | `0 8 * * 1` | about 200 | 25 minutes |
  | `jobtopgun` | `0 10 * * 1` | about 80 | 10 minutes |

- Kept: counts of five or more and pay ranges from five or more employers, rounded to 100. Never an
  ad, an employer or a link.
- All or nothing: a refusal (403 or 429), a cut-off answer, an ignored filter or a name the site no
  longer knows fails the run, without a retry. The last summary stays, with its date, until it is
  five weeks old. A worker
  restart during a run has the same effect; start the workflow again by hand.
- Output: the number of ads open and of groups counted.
- Off switch: `BETTY_JOB_ADS_ENABLED=0` stops the step and hides the figures.
  `BETTY_JOB_ADS_OFF=jobthai,jobtopgun` does so for the sites it names.
