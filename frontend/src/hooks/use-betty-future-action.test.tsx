import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { emptyAction, fetchBettyFutureAction } from "@/lib/betty/future-action";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";
import { useBettyFutureAction } from "./use-betty-future-action";
vi.mock("@/lib/betty/tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));
vi.mock("@/lib/betty/future-action", async (original) => ({
  ...(await original<typeof import("@/lib/betty/future-action")>()),
  fetchBettyFutureAction: vi.fn(),
}));

it("reads the action aggregates for the selected scope and caches them by key", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const action = emptyAction(true);
  vi.mocked(fetchBettyFutureAction).mockResolvedValue(action);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const scope: BettyScope = { country: "SG", sector: "all" };
  const { result } = renderHook(() => useBettyFutureAction("action", scope), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data).toEqual(action);
  expect(fetchBettyFutureAction).toHaveBeenCalledWith("action", scope);
  expect(client.getQueryData(qk.betty.futureAction("action", "SG", "all"))).toEqual(action);
  expect(result.current.isStale).toBe(false);
  client.clear();
});
