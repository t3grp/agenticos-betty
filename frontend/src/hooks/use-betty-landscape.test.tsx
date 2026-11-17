import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { buildLandscapeData } from "@/lib/betty/landscape";
import type { BettyScope } from "@/lib/betty/scope";
import { fetchBettyLandscapeFromTables } from "@/lib/betty/tables-source";
import { useBettyLandscape } from "./use-betty-landscape";
vi.mock("@/lib/betty/tables-source", () => ({ fetchBettyLandscapeFromTables: vi.fn() }));

it("loads the landscape for the selected scope", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const landscape = buildLandscapeData({
    composition: {},
    metrics: [],
    structure: {},
    diagnostics: null,
    demographics: [],
    matrix: [],
  });
  vi.mocked(fetchBettyLandscapeFromTables).mockResolvedValue(landscape);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const scope: BettyScope = { country: "SG", sector: "all" };
  const { result } = renderHook(() => useBettyLandscape(scope), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual(landscape));
  expect(fetchBettyLandscapeFromTables).toHaveBeenCalledWith(scope);
  client.clear();
});
