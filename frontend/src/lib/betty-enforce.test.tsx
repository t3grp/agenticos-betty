/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireBetty } from "./betty-access";
import { enforceBetty } from "./betty-enforce";

const nav = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
}));

vi.mock("next/navigation", () => nav);
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/components/betty/betty-session-renewal", () => ({
  BettySessionRenewal: () => null,
}));
vi.mock("./betty-access", () => ({ requireBetty: vi.fn() }));

import { getLocale } from "next-intl/server";

const answer = vi.mocked(requireBetty);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getLocale).mockResolvedValue("en");
});

describe("what every Betty page does before it returns anything", () => {
  it("a granted caller goes on: nothing to render in its place", async () => {
    answer.mockResolvedValue("granted");
    expect(await enforceBetty()).toBeNull();
  });

  it("a signed-out visitor is sent to sign in, with no Betty page in the answer", async () => {
    answer.mockResolvedValue("signed-out");
    await expect(enforceBetty()).rejects.toThrow("redirect:/login");
  });

  it("keeps the visitor's language on the way to sign in", async () => {
    answer.mockResolvedValue("signed-out");
    vi.mocked(getLocale).mockResolvedValue("de");
    await expect(enforceBetty()).rejects.toThrow("redirect:/de/login");
  });

  it("a signed-in caller who is not allowed gets a plain 404", async () => {
    answer.mockResolvedValue("denied");
    await expect(enforceBetty()).rejects.toThrow("not-found");
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it("a lapsed session gets the renewal component, not Betty", async () => {
    answer.mockResolvedValue("session-expired");
    expect(await enforceBetty()).not.toBeNull();
    expect(nav.redirect).not.toHaveBeenCalled();
    expect(nav.notFound).not.toHaveBeenCalled();
  });
});
