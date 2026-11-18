import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { fetchBettySynthesis, buildSynthesisData } from "@/lib/betty/synthesis";
import { qk } from "@/lib/query-keys";

import { useBettySynthesis } from "./use-betty-synthesis";

vi.mock("@/lib/betty/tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));
vi.mock("@/lib/betty/synthesis", async (original) => ({
  ...(await original<typeof import("@/lib/betty/synthesis")>()),
  fetchBettySynthesis: vi.fn(),
}));

it("reads the synthesis for the selected country and caches it by key", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data = buildSynthesisData([], "SG");
  vi.mocked(fetchBettySynthesis).mockResolvedValue(data);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useBettySynthesis("SG"), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(fetchBettySynthesis).toHaveBeenCalledWith("SG");
  expect(client.getQueryData(qk.betty.synthesis("SG"))).toEqual(data);
  client.clear();
});
