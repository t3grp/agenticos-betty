import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { fetchBettyMarket } from "@/lib/betty/market";
import type { MarketModule } from "@/lib/betty/market";
import { useBettyMarket } from "./use-betty-market";
vi.mock("@/lib/betty/market", () => ({ fetchBettyMarket: vi.fn() }));

it("keeps module and country results in separate cache entries", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fetchBettyMarket).mockImplementation(async (moduleId, scope) => ({
    slices: {},
    snapshot: `${moduleId}-${scope.country}`,
  }));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, rerender } = renderHook(
    ({ moduleId, country }: { moduleId: MarketModule; country: "SG" | "TH" }) =>
      useBettyMarket(moduleId, { country, sector: "all" }),
    { wrapper, initialProps: { moduleId: "market", country: "SG" } },
  );
  await waitFor(() => expect(result.current.data?.snapshot).toBe("market-SG"));
  rerender({ moduleId: "ddss-sea", country: "TH" });
  await waitFor(() => expect(result.current.data?.snapshot).toBe("ddss-sea-TH"));
  rerender({ moduleId: "market", country: "SG" });
  await waitFor(() => expect(result.current.data?.snapshot).toBe("market-SG"));
  client.clear();
});
