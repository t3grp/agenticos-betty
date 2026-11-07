import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { ENVIRONMENT_CREDENTIAL_PROVIDERS } from "./embedding-picker";

/**
 * The picker hides the key and server fields for providers in
 * ENVIRONMENT_CREDENTIAL_PROVIDERS, because the API lists them as keyless: false.
 * This pins that set to the backend catalog so a new env-credentialed provider
 * cannot be added on one side only.
 */
describe("ENVIRONMENT_CREDENTIAL_PROVIDERS", () => {
  it("matches the providers the backend catalog marks env_credentials", () => {
    const catalog = JSON.parse(
      readFileSync(
        resolve(__dirname, "../../../../backend/app/core/catalog/embedding_providers.json"),
        "utf8",
      ),
    ) as { provider: string; env_credentials?: boolean }[];
    const fromCatalog = catalog
      .filter((entry) => entry.env_credentials === true)
      .map((entry) => entry.provider)
      .sort();

    expect([...ENVIRONMENT_CREDENTIAL_PROVIDERS].sort()).toEqual(fromCatalog);
  });
});
