/**
 * Organisation, vendor and platform names that no visible Betty copy may contain. The Account
 * Vision rows and the data-flow page are both tested against this one list.
 */
// i18n-exempt: names that copy is tested NOT to contain; this list is never rendered
export const COPY_ORGS = [
  "ST Telemedia",
  "NTUC",
  "DBS",
  "NETS",
  "ASM",
  "Grab",
  "Power",
  "Accenture",
  "Palantir",
  "Snowflake",
  "Databricks",
  "Azure",
  "AWS",
  "Salesforce",
  "Pega",
  "ServiceNow",
  "Oracle",
  "Copilot",
  "Sunline",
  "Temus",
];

/**
 * Infrastructure products that only the flag-gated technical graph may name. The public data-flow
 * copy and payload say "reverse proxy", "deployment platform", "connection pooler" and so on.
 */
// i18n-exempt: product names that copy is tested NOT to contain; this pattern is never rendered
export const INFRASTRUCTURE_PRODUCTS =
  /cloudflare|traefik|coolify|\bovh\b|github actions|pgbouncer|pgvector|postgres|docker|redis|elasticache|\bsqs\b|cloudwatch|typesafe|pg_dump|claude|let's encrypt|\bnotion\b/i;
