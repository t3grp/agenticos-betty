import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { BettyScope } from "@/lib/betty/scope";
import { readBettyRows } from "@/lib/betty/tables-source";
import { useBettyReadinessExploration } from "./use-betty-readiness-exploration";
vi.mock("@/lib/betty/tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

it("returns no groups when no diagnostics payload exists", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(readBettyRows).mockResolvedValue([]);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const scope: BettyScope = { country: "SG", sector: "all" };
  const { result } = renderHook(() => useBettyReadinessExploration(scope), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data).toEqual([]);
  expect(readBettyRows).toHaveBeenCalledWith(
    "headcount_workbook_diagnostics",
    expect.objectContaining({ skip: 0 }),
  );
  client.clear();
});
