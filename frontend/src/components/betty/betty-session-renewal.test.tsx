import { render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BettySessionRenewal } from "./betty-session-renewal";

const nav = vi.hoisted(() => ({ locale: "en" }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next-intl", () => ({ useLocale: () => nav.locale }));

const lock = vi.hoisted(() => ({ recent: false }));
vi.mock("@/lib/auth-lock", () => ({
  withAuthLock: <T,>(fn: () => Promise<T>) => fn(),
  markRefreshed: vi.fn(),
  refreshedRecently: () => lock.recent,
}));

const assign = vi.fn();
const reload = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  nav.locale = "en";
  lock.recent = false;
  sessionStorage.clear();
  vi.stubGlobal("location", { assign, reload });
});

describe("BettySessionRenewal", () => {
  it("ends in a plain 404, once, when a renewal did not change the answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    const first = render(<BettySessionRenewal />);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    first.unmount();

    // The page came back with the same answer: the second visit refuses, no text, no loop.
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<BettySessionRenewal />)).toThrow("NEXT_NOT_FOUND");
    spy.mockRestore();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it("is the same empty page when the server renders it, whatever the browser holds", () => {
    sessionStorage.setItem("betty-session-renewal-tried-at", String(Date.now()));
    expect(renderToString(<BettySessionRenewal />)).toBe('<div aria-busy="true"></div>');
  });

  it("renews afresh when the last try was long ago", async () => {
    sessionStorage.setItem("betty-session-renewal-tried-at", String(Date.now() - 60_000));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    render(<BettySessionRenewal />);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("signs in instead of reloading when it cannot remember that it tried", async () => {
    const set = vi.spyOn(sessionStorage, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    render(<BettySessionRenewal />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/login"));
    expect(reload).not.toHaveBeenCalled();
    set.mockRestore();
  });

  it("reads a blocked store as no earlier try", async () => {
    const get = vi.spyOn(sessionStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    render(<BettySessionRenewal />);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    get.mockRestore();
  });

  it("renews the session and loads the page again", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const view = render(<BettySessionRenewal />);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/refresh", { method: "POST" });
    expect(assign).not.toHaveBeenCalled();
    expect(view.container.textContent).toBe("");
  });

  it("does not spend the refresh cookie when another tab just did", async () => {
    lock.recent = true;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<BettySessionRenewal />);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the person to sign in, in their language, when the session is over", async () => {
    nav.locale = "pl";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    render(<BettySessionRenewal />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/pl/login"));
    expect(reload).not.toHaveBeenCalled();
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
    expect(reload).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});
