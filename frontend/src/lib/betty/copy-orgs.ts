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

/**
 * The same products as whole words, for identifiers: message keys and runtime ids are camelCase,
 * so `awsServer` is read as "aws" + "server". A word on its own is a vendor or product name.
 */
// i18n-exempt: identifier words that keys and ids are tested NOT to contain; never rendered
export const INFRASTRUCTURE_WORDS =
  /^(aws|amazon|s3|ec2|bedrock|rds|alb|elb|sqs|elasticache|cloudwatch|cloudfront|iam|postgres|postgresql|pgvector|pgbouncer|docker|redis|notion|cloudflare|traefik|coolify|ovh|github|flexify|claude|anthropic|cohere|azure|typesafe)$/i;

/**
 * The client name that the release notes and the data-flow copy may not hold, as a key or in a
 * value, in any locale. Matched as a substring so `name<span>` is caught too. Other Betty
 * copy (sidebar title, Monthly Perspective, findings) still names it and is out of scope for now.
 */
// i18n-exempt: the held client name that messages are tested NOT to contain; never rendered
export const HELD_CLIENT_NAME = /accenture/i;
