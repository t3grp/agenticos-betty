import type { ReactNode } from "react";
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores";
import type { User } from "@/types";
import { ACCOUNT_LOCALE_STORAGE_KEY } from "@/lib/account-locale";
import DesktopLayout from "@/app/[locale]/desktop/layout";

import { AccountLocale } from "./account-locale";

const replace = vi.hoisted(() => vi.fn());
const route = vi.hoisted(() => ({ path: "/agents", locale: "en" }));
vi.mock("next-intl", () => ({
  useLocale: () => route.locale,
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));
// The desktop layout is an async server component (#205); its messages come from the server.
vi.mock("@/lib/client-messages", () => ({ getConsoleMessages: async () => ({}) }));
// The layout also mounts a diagnostics presence this test does not exercise.
vi.mock("@/components/layout/diagnostics-presence", () => ({ DiagnosticsPresence: () => null }));
vi.mock("@/components/layout/account-appearance", () => ({ AccountAppearance: () => null }));
vi.mock("@/lib/locale-navigation", () => ({
  usePathname: () => route.path,
  useRouter: () => ({ replace }),
}));

const ADA: User = {
  id: "u-1",
  email: "ada@example.com",
  is_active: true,
  created_at: "2026-10-21T00:00:00Z",
};

beforeEach(() => {
  replace.mockClear();
  route.path = "/agents";
  route.locale = "en";
});

function share(value: unknown, key = ACCOUNT_LOCALE_STORAGE_KEY) {
  act(() => {
    const event = new StorageEvent("storage", { key, newValue: JSON.stringify(value) });
    // The shared test setup uses a memory-backed storage rather than jsdom's Storage.
    Object.defineProperty(event, "storageArea", { value: window.localStorage });
    window.dispatchEvent(event);
  });
}

describe("AccountLocale", () => {
  it("moves a retired-locale URL to the English language chosen by the account", () => {
    route.locale = "pl";
    useAuthStore.setState({ user: { ...ADA, locale: "en" } });

    render(<AccountLocale />);

    expect(replace).toHaveBeenCalledWith("/agents", { locale: "en" });
  });

  it("keeps the page's own state when moving from a retired locale to English", () => {
    route.locale = "pl";
    window.history.replaceState({}, "", "/agents/a-1?test=open");
    useAuthStore.setState({ user: { ...ADA, locale: "en" } });

    render(<AccountLocale />);

    expect(replace).toHaveBeenCalledWith("/agents?test=open", { locale: "en" });
    window.history.replaceState({}, "", "/");
  });

  it("stays put when the page is already in it", () => {
    useAuthStore.setState({ user: { ...ADA, locale: "en" } });

    render(<AccountLocale />);

    expect(replace).not.toHaveBeenCalled();
  });

  it("leaves the cookie to decide for an account that never chose", () => {
    useAuthStore.setState({ user: ADA });

    render(<AccountLocale />);

    expect(replace).not.toHaveBeenCalled();
  });

  it.each(["/desktop/blobby", "/desktop/quick-ask"])(
    "follows the account on first opening %s even when its URL has another language",
    async (path) => {
      route.path = path;
      route.locale = "pl";
      useAuthStore.setState({ user: { ...ADA, locale: "en" } });
      // Await the async server layout to its element, then mount that element.
      const tree = await DesktopLayout({ children: <span>native content</span> });
      render(tree);
      expect(replace).toHaveBeenCalledWith(path, { locale: "en" });
    },
  );

  it("follows the English preference from another window without adopting its identity or token", () => {
    useAuthStore.setState({ user: ADA, accessToken: "this-window-token" });
    render(<AccountLocale />);
    share({
      userId: ADA.id,
      locale: "en",
      access_token: "another-token",
      email: "other@example.com",
    });
    expect(replace).not.toHaveBeenCalled();
    expect(useAuthStore.getState().user).toEqual({ ...ADA, locale: "en" });
    expect(useAuthStore.getState().accessToken).toBe("this-window-token");
  });

  it("ignores another account, an unsupported locale and unrelated storage", () => {
    useAuthStore.setState({ user: { ...ADA, locale: "en" } });
    render(<AccountLocale />);
    share({ userId: "other", locale: "de" });
    share({ userId: ADA.id, locale: "es" });
    share({ userId: ADA.id, locale: "pl" }, "auth-storage");
    expect(replace).not.toHaveBeenCalled();
    expect(useAuthStore.getState().user?.locale).toBe("en");
  });

  it("does not turn a cached identity into an authenticated session", () => {
    useAuthStore.setState({
      user: { ...ADA, locale: "en" },
      isAuthenticated: false,
      isLoading: true,
    });
    render(<AccountLocale />);
    share({ userId: ADA.id, locale: "de" });
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().isLoading).toBe(true);
  });

  it("stops listening when the window unmounts", () => {
    useAuthStore.setState({ user: { ...ADA, locale: "en" } });
    const view = render(<AccountLocale />);
    view.unmount();
    share({ userId: ADA.id, locale: "de" });
    expect(useAuthStore.getState().user?.locale).toBe("en");
  });
});

it("ignores a language event when this window is signed out", () => {
  useAuthStore.setState({ user: null });
  render(<AccountLocale />);
  share({ userId: ADA.id, locale: "de" });
  expect(useAuthStore.getState().user).toBeNull();
  expect(replace).not.toHaveBeenCalled();
});
