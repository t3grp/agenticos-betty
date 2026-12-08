import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { BettyScope } from "@/lib/betty/scope";
import { readBettyRows } from "@/lib/betty/tables-source";
import { useBettyLandscapeRollups } from "./use-betty-landscape-rollups";
vi.mock("@/lib/betty/tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

it("reads the live mix rollups for the selected country", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(readBettyRows).mockResolvedValue([]);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const scope: BettyScope = { country: "SG", sector: "all" };
  const { result } = renderHook(() => useBettyLandscapeRollups(scope), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data).toEqual({
    serviceLine: [],
    workerType: [],
    industryClusters: [],
  });
  expect(readBettyRows).toHaveBeenCalledWith(
    "dashboard_service_line_mix_rollup",
    expect.objectContaining({
      filters: [{ column: "country_code", op: "eq", value: "SG" }],
    }),
  );
  client.clear();
});
