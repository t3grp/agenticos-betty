-- Scenario Planning programme tracker: per skill, per lever targets with a
-- monthly actual. No rows are seeded; Bridget's template supplies the targets
-- (hiring volumes per skill) and each month's refresh adds the actuals.
-- target and actual are people, cumulative to the end of the period.

create table if not exists betty_workforce.scenario_lever_targets (
  country_code text not null check (country_code in ('SG', 'TH', 'ID', 'SEA')),
  capability text not null check (length(btrim(capability)) > 0),
  lever text not null check (lever in ('build', 'buy', 'borrow', 'rent')),
  period date not null check (period = date_trunc('month', period)::date),
  target numeric not null check (target >= 0),
  actual numeric check (actual is null or actual >= 0),
  source text,
  loaded_at timestamptz not null default now(),
  primary key (country_code, capability, lever, period)
);

comment on table betty_workforce.scenario_lever_targets is
  'Scenario Planning programme targets and monthly actuals per country, skill and Build/Buy/Borrow/Rent lever. period is the first day of the month; target and actual are cumulative people to period end.';
