-- #218: shared (multi-instance) rate limiter for Ask Betty.
--
-- rate-limit.ts was an in-memory-per-process fixed window that self-documented
-- as unsafe once Betty runs behind more than one app instance. This table
-- backs the same fixed-window algorithm with a shared store so every instance
-- enforces the same limit. Rows are short-lived (one per key per window) and
-- are opportunistically swept by the application; nothing here is read by
-- any other feature.
create table if not exists betty_workforce.rate_limit_window (
  limit_key text not null,
  window_start_ms bigint not null,
  count integer not null default 0,
  expires_at timestamptz not null,
  primary key (limit_key, window_start_ms)
);

create index if not exists rate_limit_window_expires_at_idx
  on betty_workforce.rate_limit_window (expires_at);

comment on table betty_workforce.rate_limit_window is
  'Shared fixed-window counters for lib/betty/rate-limit.ts. One row per limiter key per window; rows past expires_at are stale and swept opportunistically.';
