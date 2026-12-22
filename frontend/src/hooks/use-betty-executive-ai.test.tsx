import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { fetchBettyExecutiveAi, type MaturityDimensionNames } from "@/lib/betty/executive-ai";
import { executiveAiFixtureData } from "@/lib/betty/executive-ai-fixtures";
import { qk } from "@/lib/query-keys";

import { useBettyExecutiveAi } from "./use-betty-executive-ai";

vi.mock("@/lib/betty/executive-ai", async (original) => ({
  ...(await original<typeof import("@/lib/betty/executive-ai")>()),
  fetchBettyExecutiveAi: vi.fn(),
}));

it("reads the AI reference data once and caches it by key", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data = executiveAiFixtureData();
  vi.mocked(fetchBettyExecutiveAi).mockResolvedValue(data);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const names: MaturityDimensionNames = {};
  const { result } = renderHook(() => useBettyExecutiveAi(names, "en"), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(fetchBettyExecutiveAi).toHaveBeenCalledTimes(1);
  expect(client.getQueryData(qk.betty.executiveAi("en"))).toEqual(data);
  client.clear();
});
