-- 096: Ask Betty admin intake, job origin and activation policy.
--
-- activation_policy: 'auto' keeps today's behaviour (a review-ready job is
-- activated by the pipeline). 'hold' leaves the job at needs_review until a
-- person confirms it (chat loads).
-- origin: where the upload came from, e.g. {"surface":"ask-betty"}; null for
-- the Settings upload card.
--
-- Safe on prod: both columns are additive and the default makes every existing
-- row 'auto', which satisfies the check.

alter table if exists betty_workforce.data_intake_jobs
  add column if not exists activation_policy text not null default 'auto',
  add column if not exists origin jsonb;

alter table if exists betty_workforce.data_intake_jobs
  drop constraint if exists data_intake_jobs_activation_policy_check;

alter table if exists betty_workforce.data_intake_jobs
  add constraint data_intake_jobs_activation_policy_check
  check (activation_policy in ('auto', 'hold'));
