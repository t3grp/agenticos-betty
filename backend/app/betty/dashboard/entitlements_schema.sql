-- Dashboard entitlements and RBAC audit for the BettyOS Executive dashboard (migration 0297).
-- One row per BettyOS user: the role and the country / industry / feature scopes
-- betty-next keeps on an invite or session. Scope values are matched like betty-next's
-- `scopeAllowed`: '*' or 'all' grants everything, otherwise an exact, case-insensitive match.
CREATE TABLE IF NOT EXISTS betty_workforce.dashboard_entitlements (
    user_id text PRIMARY KEY,
    role_code text NOT NULL DEFAULT 'viewer' CHECK (role_code IN ('viewer', 'admin')),
    country_scopes text[] NOT NULL DEFAULT '{}',
    industry_scopes text[] NOT NULL DEFAULT '{}',
    feature_scopes text[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS betty_workforce.rbac_audit_events (
    audit_event_id bigserial PRIMARY KEY,
    actor_identifier text NOT NULL,
    role_code text,
    action_name text NOT NULL,
    requested_country_scope text,
    requested_industry_scope text,
    requested_feature_scope text,
    decision text NOT NULL CHECK (decision IN ('allow', 'deny')),
    denial_reason text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rbac_audit_events_actor_idx
    ON betty_workforce.rbac_audit_events (actor_identifier, created_at DESC);
