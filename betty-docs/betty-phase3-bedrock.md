# Betty Phase 3 Bedrock drafting seam (issue #387)

Phase 3 modules stay pure and synthetic. `POST /api/v1/betty/phase3/bedrock/draft`
is the one place a module drafting task may be answered by a model, through the
existing model-profile machinery — no second credential path, no model id or
secret in this repo.

## Gate order (each missing piece = labelled synthetic fallback)

1. `BETTY_PHASE3_SYNTHETIC_ENABLED=1` (the synthetic API itself; otherwise 503).
2. `BETTY_PHASE3_BEDROCK_ENABLED=1` (separate default-off flag; synthetic API on
   never implies model spend).
3. `BETTY_BEDROCK_ORGANIZATION_ID` pins exactly one organization — ambient AWS
   credentials are deployment-wide, so only that organization may spend them.
   A caller from any other organization gets the fallback.
4. A model profile in that organization, selected by
   `BETTY_PHASE3_BEDROCK_PROFILE_ID`, else by the `BETTYOS_MODEL_PROFILE` label.
   The profile must be provider `bedrock`, organization-scoped, and ambient
   (no vault secret, saved keyless): it runs on the backend's AWS identity
   (credential chain + `AWS_REGION`/`AWS_DEFAULT_REGION`), like agent runs.
5. Resolution via `ModelProfileService.resolve_for_organization`, then one
   bounded drafting call. Model/vendor errors fall back with the error type
   only; vendor text is never echoed.

Answers are always the Phase 3 envelope (`synthetic`, `draft`, `persisted:
false`, `commits_nothing: true`) plus `mode` (`bedrock` or
`synthetic_fallback`), `fallback_reason`, `owner_sign_off_required: true`, and
provenance (provider, model, profile id/label, region, prompt/output SHA-256,
timestamp). Agents draft; the named owner role signs off outside this API.
Nothing persists or commits. `GET /api/v1/betty/phase3/bedrock/status` reports
configuration shape only (no organization id, label, or model) and deliberately
reports `live_profile_verified: false`: status cannot prove the live workspace.

## Live workspace verification (signed-in check — not yet verified)

Code wiring is verified by synthetic tests; the live Betty workspace profile,
model, region, and IAM are **unverified** until a signed-in check records:

1. Sign in to the Betty workspace as owner/admin, switch to the Betty
   organization, open **Settings → AI connections**. Screenshot the model list
   showing the Bedrock profile: label (must match `BETTYOS_MODEL_PROFILE` if
   that selector is used), provider AWS Bedrock, model id, and that no vault
   key is attached. Do not screenshot any secret value.
2. Confirm deployment env names are set (values stay in the deployment, never
   in chat/repo): `BETTY_PHASE3_SYNTHETIC_ENABLED`, `BETTY_PHASE3_BEDROCK_ENABLED`,
   `BETTY_BEDROCK_ORGANIZATION_ID` (the Betty organization), the profile
   selector, and `AWS_REGION`. Screenshot the Phase 3 status
   (`/apps/betty/phase3` or `GET /api/v1/betty/phase3/bedrock/status`) showing
   `enabled: true`, `organization_pinned: true`, and the expected
   `profile_selector`.
3. Confirm the backend AWS identity may invoke the profile's model in that
   region (Bedrock invoke/converse permissions, model access enabled). A
   synthetic `POST /bedrock/draft` returning `mode: "bedrock"` with provenance
   is the end-to-end proof; `mode: "synthetic_fallback"` names the missing
   piece in `fallback_reason`. Screenshot that response (synthetic task only).
