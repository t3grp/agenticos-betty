import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { emptyPlanning, fetchBettyPlanning } from "@/lib/betty/planning";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";
import { useBettyPlanning } from "./use-betty-planning";
vi.mock("@/lib/betty/tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));
vi.mock("@/lib/betty/planning", async (original) => ({
  ...(await original<typeof import("@/lib/betty/planning")>()),
  fetchBettyPlanning: vi.fn(),
}));

it("reads the scenario aggregate for the selected scope and caches it by key", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const planning = emptyPlanning();
  vi.mocked(fetchBettyPlanning).mockResolvedValue(planning);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const scope: BettyScope = { country: "SG", sector: "all" };
  const { result } = renderHook(() => useBettyPlanning("scenario", scope), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data).toEqual(planning);
  expect(fetchBettyPlanning).toHaveBeenCalledWith("scenario", scope);
  expect(client.getQueryData(qk.betty.planning("scenario", "SG", "all"))).toEqual(planning);
  expect(result.current.isStale).toBe(false);
  client.clear();
});
