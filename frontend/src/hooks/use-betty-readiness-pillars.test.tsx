import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { BettyScope } from "@/lib/betty/scope";
import { readBettyRows } from "@/lib/betty/tables-source";
import { useBettyReadinessPillars } from "./use-betty-readiness-pillars";
vi.mock("@/lib/betty/tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

it("returns null when the pillar tables have not been imported yet", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(readBettyRows).mockResolvedValue([]);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const scope: BettyScope = { country: "SG", sector: "all" };
  const { result } = renderHook(() => useBettyReadinessPillars(scope), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data).toBeNull();
  expect(readBettyRows).toHaveBeenCalledWith(
    "readiness_rule_outcomes",
    expect.objectContaining({
      filters: [{ column: "country_code", op: "eq", value: "SG" }],
    }),
  );
  client.clear();
});
