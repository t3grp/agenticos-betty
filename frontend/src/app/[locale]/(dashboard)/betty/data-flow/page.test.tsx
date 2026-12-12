import { beforeEach, describe, expect, it, vi } from "vitest";

const enforce = vi.hoisted(() => ({ enforceBetty: vi.fn() }));
const translations = vi.hoisted(() => ({ getBettyTranslator: vi.fn() }));

vi.mock("@/lib/betty-enforce", () => enforce);
vi.mock("@/lib/betty/server-translations", () => translations);

import DataFlowPage, { generateMetadata } from "./page";

describe("data-flow page gate", () => {
  beforeEach(() => {
    enforce.enforceBetty.mockClear();
    translations.getBettyTranslator.mockClear();
  });

  it("returns the gate response instead of the page when enforceBetty refuses", async () => {
    const gate = <div>not allowed</div>;
    enforce.enforceBetty.mockResolvedValueOnce(gate);
    const out = await DataFlowPage({ searchParams: Promise.resolve({}) });
    expect(enforce.enforceBetty).toHaveBeenCalledTimes(1);
    expect(translations.getBettyTranslator).not.toHaveBeenCalled();
    expect(out).toBe(gate);
  });

  it("checks the gate before it builds the page metadata", async () => {
    enforce.enforceBetty.mockResolvedValueOnce(<div>not allowed</div>);
    await expect(generateMetadata()).resolves.toEqual({});
    expect(enforce.enforceBetty).toHaveBeenCalledTimes(1);
    expect(translations.getBettyTranslator).not.toHaveBeenCalled();
  });
});
