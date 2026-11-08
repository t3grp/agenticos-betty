-- Normalise country onto the Navigate drill-down rows of the SEA FY27 Future
-- Skills source (betty_workforce.future_skills_account_skill, migration 048).
-- The source navigation entries carry account_name only, so country-filtered
-- reads (M7 theme cards, M6 skill priorities) could not tell a Singapore
-- account from an Indonesian one and summed role demand region-wide.
--
-- The mapping below is the same map as
-- components/betty/data/future-skills-account-countries.ts, which
-- scripts/load-future-skills.ts applies on every reload; keep the two in step.
-- Accounts that match the source account list (future_skills_account) take
-- their country from it. DBS Bank, IRAS, SP Digital and NTUC FPG (SG), Astra
-- International and Medco (ID), PTT and PTT OR (TH) are not in that list: their
-- country is the account's home market, assigned here, not read from the
-- source. Hoya Corporation is left null (market unknown) rather than guessed.

alter table betty_workforce.future_skills_account_skill
  add column if not exists country_code text
  check (country_code is null or country_code in ('SG','MY','ID','TH','PH','VN'));

comment on column betty_workforce.future_skills_account_skill.country_code is
  'Country of account_name. The source navigation rows carry no country: it is taken from the source account list where the account is in it, else the account home market (see scripts/load-future-skills.ts). Null where unknown.';

create index if not exists future_skills_account_skill_country_idx
  on betty_workforce.future_skills_account_skill (source_key, country_code);

update betty_workforce.future_skills_account_skill as s
set country_code = m.country_code
from (values
  ('BCA', 'ID'),
  ('Danantara', 'ID'),
  ('Pertamina', 'ID'),
  ('Maybank', 'MY'),
  ('Petronas', 'MY'),
  ('TNB', 'MY'),
  ('ASM International', 'SG'),
  ('Changi Airport Group', 'SG'),
  ('Changi Airport', 'SG'),
  ('Dyson', 'SG'),
  ('Frasers Property', 'SG'),
  ('L''Oreal', 'SG'),
  ('MAS', 'SG'),
  ('NTUC', 'SG'),
  ('OCBC', 'SG'),
  ('Singapore Citizen Services', 'SG'),
  ('Singapore Defence', 'SG'),
  ('Singapore National', 'SG'),
  ('SP Group', 'SG'),
  ('Singtel', 'SG'),
  ('Temasek', 'SG'),
  ('UOB', 'SG'),
  ('Central Retail', 'TH'),
  ('KBank', 'TH'),
  ('PTT Global Chemical', 'TH'),
  ('DBS Bank', 'SG'),
  ('IRAS', 'SG'),
  ('SP Digital', 'SG'),
  ('NTUC FPG', 'SG'),
  ('Astra International', 'ID'),
  ('Medco', 'ID'),
  ('PTT', 'TH'),
  ('PTT OR', 'TH')
) as m(account_name, country_code)
where s.account_name = m.account_name
  and s.country_code is distinct from m.country_code;
