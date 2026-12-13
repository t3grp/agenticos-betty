import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  access: "granted" as string,
  locale: "en",
  messages: {
    betty: {
      help: {
        metaTitle: "Synthetic public placeholder",
        metaDescription: "Synthetic public description",
      },
    },
  },
  privateReads: 0,
  privateResult: {
    status: "missing" as "missing" | "unavailable" | "ready",
    value: {} as Record<string, unknown>,
  },
}));

vi.mock("next-intl", () => ({
  createTranslator: ({
    messages,
    namespace,
  }: {
    messages: Record<string, unknown>;
    namespace: string;
  }) =>
    (key: string) => {
      const value = [...namespace.split("."), ...key.split(".")].reduce<unknown>(
        (current, part) =>
          current !== null && typeof current === "object"
            ? (current as Record<string, unknown>)[part]
            : undefined,
        messages,
      );
      return typeof value === "string" ? value : "";
    },
}));

vi.mock("next-intl/server", () => ({
  getLocale: async () => state.locale,
  getMessages: async () => state.messages,
}));

vi.mock("@/lib/betty-access", () => ({ requireBetty: async () => state.access }));

vi.mock("@/lib/betty/private-runtime", () => ({
  readPrivateBettyMessages: () => {
    state.privateReads += 1;
    return state.privateResult;
  },
}));

import { getBettyTranslator } from "./server-translations";

describe("getBettyTranslator", () => {
  beforeEach(() => {
    state.access = "granted";
    state.privateReads = 0;
    state.privateResult = { status: "missing", value: {} };
    vi.restoreAllMocks();
  });

  it("keeps the public placeholder when the private source is missing", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const t = await getBettyTranslator("betty.help");

    expect(t("metaTitle")).toBe("Synthetic public placeholder");
    expect(logged).toHaveBeenCalledOnce();
    expect(logged).toHaveBeenCalledWith("Betty private message source is missing");
  });

  it("keeps the public placeholder without logging file details when the source is malformed", async () => {
    state.privateResult = { status: "unavailable", value: {} };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const t = await getBettyTranslator("betty.help");

    expect(t("metaDescription")).toBe("Synthetic public description");
    expect(logged).not.toHaveBeenCalled();
  });

  it("uses the private translation only for a granted caller", async () => {
    state.privateResult = {
      status: "ready",
      value: {
        help: {
          metaTitle: "Synthetic private title",
          metaDescription: "Synthetic private description",
        },
      },
    };

    const t = await getBettyTranslator("betty.help");

    expect(t("metaTitle")).toBe("Synthetic private title");
    expect(state.privateReads).toBe(1);
  });

  it("does not read the private source for a denied caller", async () => {
    state.access = "denied";
    state.privateResult = {
      status: "ready",
      value: { help: { metaTitle: "Synthetic private title" } },
    };

    const t = await getBettyTranslator("betty.help");

    expect(t("metaTitle")).toBe("Synthetic public placeholder");
    expect(state.privateReads).toBe(0);
  });
});
