/**
 * The walkthrough for a caller who was not sent the Betty text (#205).
 *
 * Every other test of this hook runs on the full English catalog. This one gives it
 * the catalog the server sends a caller who is not allowed Betty - no `betty`
 * namespace at all - and checks the tour has no Betty stop, rather than a stop
 * whose caption is a missing key.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useOnboardingTour } from "./use-onboarding";
import { apiClient } from "@/lib/api-client";
import { TOUR_STEPS, stepsForPage, visibleTourSteps } from "@/lib/onboarding/tour";
import { useAuthStore, useOnboardingStore } from "@/stores";
import { Perm } from "@/types/permissions";

const nav = vi.hoisted(() => ({ pathname: "/betty/help" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next-intl")>();
  const { betty: _betty, ...sent } = (await import("../../messages/en.json")).default;
  return {
    ...actual,
    useTranslations: (namespace?: string) =>
      actual.createTranslator({
        locale: "en",
        messages: sent as Parameters<typeof actual.createTranslator>[0]["messages"],
        namespace: namespace as never,
      }),
  };
});

vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
  return { ...actual, apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ALL = Object.values(Perm);

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  useOnboardingStore.setState({ isOpen: false, index: 0, mode: "tour", systemAgentPage: false });
  useAuthStore.setState({
    user: { id: "u1", email: "a@example.com", is_active: true, created_at: "2026-01-01T00:00:00Z" },
    isAuthenticated: true,
    isLoading: false,
  });
  vi.mocked(apiClient.get).mockResolvedValue({
    organization_id: "org-1",
    role: "owner",
    is_app_admin: false,
    permissions: ALL.map((permission) => ({ permission, scope: "all" })),
  });
});

describe("the tour without the Betty text", () => {
  it("has no Betty stop in the first-run walk, though the caller holds tables:view", async () => {
    const withBetty = visibleTourSteps(() => true, { networks: false }).filter(
      (step) => step.gated,
    ).length;
    const total = visibleTourSteps(() => true, { networks: false }).length;
    const { result } = renderHook(() => useOnboardingTour(), { wrapper });
    await waitFor(() => expect(result.current.steps.length).toBe(total - withBetty));
    expect(result.current.steps.some((step) => step.gated)).toBe(false);
  });

  it("has none on a Betty page's '?' either", async () => {
    useOnboardingStore.setState({ isOpen: true, index: 0, mode: "page" });
    const all = stepsForPage("/betty/help", () => true);
    expect(all.some((step) => step.gated)).toBe(true);
    const { result } = renderHook(() => useOnboardingTour(), { wrapper });
    await waitFor(() => expect(useOnboardingStore.getState().isOpen).toBe(false));
    expect(result.current.steps).toEqual([]);
  });

  it("marks every Betty stop gated, so none can slip past the filter", () => {
    const betty = TOUR_STEPS.filter((step) => step.id.startsWith("betty-"));
    expect(betty.length).toBeGreaterThan(0);
    expect(betty.every((step) => step.gated === true)).toBe(true);
  });
});
