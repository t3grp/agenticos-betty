import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { fetchSingaporeDemand } from "@/lib/betty/account-vision-singapore-demand";
import { qk } from "@/lib/query-keys";

import { useBettySingaporeDemand } from "./use-betty-singapore-demand";

vi.mock("@/lib/betty/account-vision-singapore-demand", () => ({
  fetchSingaporeDemand: vi.fn(),
}));

function wrapperFor(client: QueryClient) {
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

it("reads the demand aggregate and caches it under its key", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data = { asOf: "2026-01-02", families: {} };
  vi.mocked(fetchSingaporeDemand).mockResolvedValue(data);
  const { result } = renderHook(() => useBettySingaporeDemand(), { wrapper: wrapperFor(client) });
  await waitFor(() => expect(result.current.data).toEqual(data));
  expect(client.getQueryData(qk.betty.accountVisionDemand())).toEqual(data);
  client.clear();
});

it("reports a failed read as an error", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fetchSingaporeDemand).mockRejectedValue(new Error("down"));
  const { result } = renderHook(() => useBettySingaporeDemand(), { wrapper: wrapperFor(client) });
  await waitFor(() => expect(result.current.isError).toBe(true));
  client.clear();
});
