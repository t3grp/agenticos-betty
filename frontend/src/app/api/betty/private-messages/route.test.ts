/**
 * @vitest-environment node
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ access: "granted" as string }));
vi.mock("@/lib/betty-access", () => ({ requireBetty: async () => state.access }));
vi.mock("next-intl/server", () => ({
  getMessages: async () => ({
    betty: { title: "Synthetic placeholder", tour: { steps: { first: { title: "Synthetic step" } } } },
  }),
}));

import { GET } from "./route";

const fixtureDir = mkdtempSync(join(tmpdir(), "betty-private-messages-"));
const malformedPath = join(fixtureDir, "malformed.json");
const wrongShapePath = join(fixtureDir, "wrong-shape.json");
const privatePath = join(fixtureDir, "private.json");
writeFileSync(malformedPath, "{");
writeFileSync(wrongShapePath, "null");
writeFileSync(
  privatePath,
  JSON.stringify({
    betty: { title: "Synthetic private label", tour: { steps: { first: { title: "Synthetic tour step" } } } },
  }),
);

beforeEach(() => {
  state.access = "granted";
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

describe("GET /api/betty/private-messages", () => {
  it("keeps public placeholders when the private source is unset", async () => {
    vi.stubEnv("BETTY_PRIVATE_MESSAGES_FILE", "");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await GET();

    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("");
    expect(logged).toHaveBeenCalledWith("Betty private message source is missing");
  });

  it("keeps placeholders and returns no error details for malformed synthetic copy", async () => {
    vi.stubEnv("BETTY_PRIVATE_MESSAGES_FILE", malformedPath);

    const response = await GET();

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });

  it("keeps placeholders when a synthetic catalog has the wrong shape", async () => {
    vi.stubEnv("BETTY_PRIVATE_MESSAGES_FILE", wrongShapePath);

    const response = await GET();

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });

  it("refuses a denied caller before private data is read", async () => {
    state.access = "denied";
    vi.stubEnv("BETTY_PRIVATE_MESSAGES_FILE", privatePath);

    const response = await GET();

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("");
  });

  it("returns only the validated synthetic Betty namespace to a granted caller", async () => {
    vi.stubEnv("BETTY_PRIVATE_MESSAGES_FILE", privatePath);

    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      betty: {
        title: "Synthetic private label",
        tour: { steps: { first: { title: "Synthetic tour step" } } },
      },
    });
  });
});
