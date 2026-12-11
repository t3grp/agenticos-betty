import { render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SessionRenewal } from "./session-renewal";

const nav = vi.hoisted(() => ({ locale: "en" }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => router,
}));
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
  sessionStorage.clear();
  vi.stubGlobal("location", { assign });
});

describe("SessionRenewal", () => {
  it("ends in a plain 404, once, when a renewal did not change the answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    const first = render(<SessionRenewal />);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    first.unmount();

    // The page came back with the same answer: the second visit refuses, no text, no loop.
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<SessionRenewal />)).toThrow("NEXT_NOT_FOUND");
    spy.mockRestore();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it("is the same empty page when the server renders it, whatever the browser holds", () => {
    sessionStorage.setItem("session-renewal-tried-at", String(Date.now()));
    expect(renderToString(<SessionRenewal />)).toBe('<div aria-busy="true"></div>');
  });

  it("renews afresh when the last try was long ago", async () => {
    sessionStorage.setItem("session-renewal-tried-at", String(Date.now() - 60_000));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    render(<SessionRenewal />);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
  });

  it("signs in instead of refreshing when it cannot remember that it tried", async () => {
    const set = vi.spyOn(sessionStorage, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    render(<SessionRenewal />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/login"));
    expect(router.refresh).not.toHaveBeenCalled();
    set.mockRestore();
  });

  it("reads a blocked store as no earlier try", async () => {
    const get = vi.spyOn(sessionStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    render(<SessionRenewal />);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    get.mockRestore();
  });

  it("renews the session and refreshes the server-rendered page", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const view = render(<SessionRenewal />);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/refresh", { method: "POST" });
    expect(assign).not.toHaveBeenCalled();
    expect(view.container.textContent).toBe("");
  });

  it("does not spend the refresh cookie when another tab just did", async () => {
    lock.recent = true;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<SessionRenewal />);
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the person to sign in, in their language, when the session is over", async () => {
    nav.locale = "pl";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    render(<SessionRenewal />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/pl/login"));
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("refreshes the desktop route after a 401 clears the session cookies", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    vi.stubGlobal("fetch", fetchMock);
    render(<SessionRenewal desktop />);

    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(assign).not.toHaveBeenCalled();
  });

  it("leaves desktop blank on other refresh failures", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal("fetch", fetchMock);
    const view = render(<SessionRenewal desktop />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.container.firstChild).toBeNull());
    expect(router.refresh).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("does not send a desktop refresh refusal to sign-in or a 404", () => {
    sessionStorage.setItem("session-renewal-tried-at", String(Date.now()));
    const view = render(<SessionRenewal desktop />);

    expect(view.container.firstChild).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("signs in at the unprefixed address in English, and treats a network error as over", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    render(<SessionRenewal />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/login"));
  });

  it("does nothing once it has been unmounted", async () => {
    let resolve!: (value: { ok: boolean }) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((r) => (resolve = r))),
    );
    const view = render(<SessionRenewal />);
    view.unmount();
    resolve({ ok: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(router.refresh).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});
