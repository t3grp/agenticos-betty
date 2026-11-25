import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BettySessionRenewal } from "./betty-session-renewal";

const nav = vi.hoisted(() => ({ refresh: vi.fn(), locale: "en" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: nav.refresh }) }));
vi.mock("next-intl", () => ({ useLocale: () => nav.locale }));

const lock = vi.hoisted(() => ({ recent: false }));
vi.mock("@/lib/auth-lock", () => ({
  withAuthLock: <T,>(fn: () => Promise<T>) => fn(),
  markRefreshed: vi.fn(),
  refreshedRecently: () => lock.recent,
}));

const assign = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  nav.locale = "en";
  lock.recent = false;
  vi.stubGlobal("location", { assign });
});

describe("BettySessionRenewal", () => {
  it("renews the session and asks the server for the page again", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const view = render(<BettySessionRenewal />);
    await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/refresh", { method: "POST" });
    expect(assign).not.toHaveBeenCalled();
    expect(view.container.textContent).toBe("");
  });

  it("does not spend the refresh cookie when another tab just did", async () => {
    lock.recent = true;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<BettySessionRenewal />);
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the person to sign in, in their language, when the session is over", async () => {
    nav.locale = "pl";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    render(<BettySessionRenewal />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/pl/login"));
    expect(nav.refresh).not.toHaveBeenCalled();
  });

  it("signs in at the unprefixed address in English, and treats a network error as over", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    render(<BettySessionRenewal />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/login"));
  });

  it("does nothing once it has been unmounted", async () => {
    let resolve!: (value: { ok: boolean }) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((r) => (resolve = r))),
    );
    const view = render(<BettySessionRenewal />);
    view.unmount();
    resolve({ ok: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(nav.refresh).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});
