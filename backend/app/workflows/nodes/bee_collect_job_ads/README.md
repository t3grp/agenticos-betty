# bee.collect_job_ads

Counts the job ads open on MyCareersFuture by role and by level, with the pay range advertised in
the newest 100 of each, every employer counted once, and keeps the summary for the Job Postings tab. It takes no settings or
input. Owner decision, 1 Jan 2027 (#515). The rules are in `app/services/job_ads.py`.

- Workflow: `trigger.schedule` (cron `0 7 * * 1`, timezone `Asia/Singapore`), this step,
  `core.output`. Set its `max_concurrent_runs` to 1, so two runs never ask at once. One run makes 52 requests, six seconds apart, in about eight minutes.
- Kept: counts of five or more and pay ranges from five or more employers, rounded to S$100. Never an ad, an employer or a link.
- All or nothing: a refusal (403 or 429), a cut-off answer, an ignored filter or a
  name the portal no longer knows fails the run, without a retry. The last summary stays, with its
  date, until it is five weeks old.
- Output: the number of ads open and of groups counted.
- Off switch: `BETTY_JOB_ADS_ENABLED=0` stops the step and hides the figures.
