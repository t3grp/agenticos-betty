import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { buildInternalData, fetchBettyInternal } from "@/lib/betty/internal";
import { qk } from "@/lib/query-keys";

import { useBettyInternal } from "./use-betty-internal";

vi.mock("@/lib/betty/tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));
vi.mock("@/lib/betty/internal", async (original) => ({
  ...(await original<typeof import("@/lib/betty/internal")>()),
  fetchBettyInternal: vi.fn(),
}));

function wrapperFor(client: QueryClient) {
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

it("reads the source controls once the view's scope is supported, and caches them", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data = buildInternalData([]);
  vi.mocked(fetchBettyInternal).mockResolvedValue(data);
  const { result } = renderHook(() => useBettyInternal(true), { wrapper: wrapperFor(client) });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(client.getQueryData(qk.betty.internal())).toEqual(data);
  client.clear();
});

it("reads nothing while the scope is unsupported", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fetchBettyInternal).mockClear();
  const { result } = renderHook(() => useBettyInternal(false), { wrapper: wrapperFor(client) });
  expect(result.current.fetchStatus).toBe("idle");
  expect(fetchBettyInternal).not.toHaveBeenCalled();
  client.clear();
});
