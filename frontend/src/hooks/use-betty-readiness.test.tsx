import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { BettyScope } from "@/lib/betty/scope";
import { readBettyRows } from "@/lib/betty/tables-source";
import { useBettyReadiness } from "./use-betty-readiness";
vi.mock("@/lib/betty/tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

it("reads the readiness aggregate for the selected country", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(readBettyRows).mockResolvedValue([]);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const scope: BettyScope = { country: "SG", sector: "all" };
  const { result } = renderHook(() => useBettyReadiness(scope), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data?.slices.dashboard_skills_readiness_rollup).toEqual([]);
  expect(readBettyRows).toHaveBeenCalledWith(
    "agg_readiness_native",
    expect.objectContaining({ skip: 0 }),
  );
  client.clear();
});
