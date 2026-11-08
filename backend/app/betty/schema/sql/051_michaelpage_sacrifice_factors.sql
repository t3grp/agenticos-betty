-- #264: complete the MichaelPage Talent Trends 2026 sacrifice-factor lists.
-- Source: KB upload "Michael Page - Talent Sentiments Industry Report.pdf"
-- (sha256 982297a4172b8c157fc25bf3b216f9b1e87db8aa5cf2f59c11f03fd1de57d856),
-- the same file already recorded as source_checksum on the approved
-- michaelpage_talent_trends batch. Its body pages are images only, so the
-- 2026-06 Notion extract carried just 2-3 sacrifice factors per country.
-- Values below are transcribed from the "What Matters Most" bar charts
-- (pages 3/7/11/15). The report contains no salary tables and prints no
-- numbers on the "Job Seeking Status" pie, so neither is loaded here.
-- "Other" and "Prefer not to say" bars are omitted as non-factors.
-- Idempotent: rows attach to the batch only when that exact checksum exists
-- and never overwrite existing approved rows.

insert into betty_workforce.m4_sentiment_signals (
  m4_batch_id, country_code, sentiment_topic, metric_label, metric_value,
  denominator_label, reason_category, approval_status, source_file_name, as_of_date
)
select b.m4_batch_id, v.country_code, 'sacrifice_factor', v.metric_label, v.metric_value,
  'MichaelPage Talent Trends respondents',
  case when v.metric_label = 'Work-life balance sacrifice' then 'wellbeing' else 'sacrifice' end,
  'approved', b.source_file_name, b.as_of_date
from betty_workforce.m4_market_ingestion_batches b
cross join (values
  ('SG', 'Familiarity sacrifice', 0.54),
  ('SG', 'Work-life balance sacrifice', 0.51),
  ('SG', 'Relationships sacrifice', 0.46),
  ('SG', 'Commute sacrifice', 0.36),
  ('SG', 'Job security sacrifice', 0.36),
  ('SG', 'Pay and benefits sacrifice', 0.21),
  ('SG', 'Progression sacrifice', 0.21),
  ('SG', 'Reputation sacrifice', 0.18),
  ('SG', 'Recognition sacrifice', 0.15),
  ('MY', 'Work-life balance sacrifice', 0.66),
  ('MY', 'Job security sacrifice', 0.46),
  ('MY', 'Commute sacrifice', 0.45),
  ('MY', 'Pay and benefits sacrifice', 0.45),
  ('MY', 'Familiarity sacrifice', 0.41),
  ('MY', 'Relationships sacrifice', 0.38),
  ('MY', 'Recognition sacrifice', 0.36),
  ('MY', 'Progression sacrifice', 0.35),
  ('MY', 'Reputation sacrifice', 0.20),
  ('ID', 'Work-life balance sacrifice', 0.68),
  ('ID', 'Familiarity sacrifice', 0.44),
  ('ID', 'Job security sacrifice', 0.44),
  ('ID', 'Pay and benefits sacrifice', 0.44),
  ('ID', 'Relationships sacrifice', 0.29),
  ('ID', 'Recognition sacrifice', 0.29),
  ('ID', 'Progression sacrifice', 0.27),
  ('ID', 'Commute sacrifice', 0.24),
  ('ID', 'Reputation sacrifice', 0.22),
  ('TH', 'Work-life balance sacrifice', 0.62),
  ('TH', 'Relationships sacrifice', 0.41),
  ('TH', 'Commute sacrifice', 0.41),
  ('TH', 'Recognition sacrifice', 0.31),
  ('TH', 'Progression sacrifice', 0.31),
  ('TH', 'Familiarity sacrifice', 0.28),
  ('TH', 'Job security sacrifice', 0.28),
  ('TH', 'Pay and benefits sacrifice', 0.28),
  ('TH', 'Reputation sacrifice', 0.24)
) as v(country_code, metric_label, metric_value)
where b.source_family = 'michaelpage_talent_trends'
  and b.source_checksum = '982297a4172b8c157fc25bf3b216f9b1e87db8aa5cf2f59c11f03fd1de57d856'
on conflict (country_code, sentiment_topic, lower(metric_label), source_file_name, as_of_date) do nothing;
