import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { fetchOfficialStatistics } from "@/lib/betty/official-statistics";
import { qk } from "@/lib/query-keys";

import { useOfficialStatistics } from "./use-official-statistics";

const viewer = vi.hoisted(() => ({
  org: null as string | null,
  user: null as string | null,
}));

vi.mock("@/lib/betty/official-statistics", () => ({ fetchOfficialStatistics: vi.fn() }));
vi.mock("@/stores", () => ({
  useOrgStore: (selector: (state: { activeOrgId: string | null }) => unknown) =>
    selector({ activeOrgId: viewer.org }),
  useAuthStore: (selector: (state: { user: { id: string } | null }) => unknown) =>
    selector({ user: viewer.user ? { id: viewer.user } : null }),
}));

function wrapperFor(client: QueryClient) {
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

beforeEach(() => {
  vi.clearAllMocks();
  viewer.org = null;
  viewer.user = null;
});

it("reads nothing until an organization and a viewer are known", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useOfficialStatistics("SG"), {
    wrapper: wrapperFor(client),
  });
  expect(result.current.fetchStatus).toBe("idle");
  expect(fetchOfficialStatistics).not.toHaveBeenCalled();
  client.clear();
});

it("reads the country's figures once scoped, cached under that viewer", async () => {
  viewer.org = "org-1";
  viewer.user = "user-1";
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fetchOfficialStatistics).mockResolvedValue({ state: "empty" });
  const { result } = renderHook(() => useOfficialStatistics("SG"), {
    wrapper: wrapperFor(client),
  });
  await waitFor(() => expect(result.current.data).toEqual({ state: "empty" }));
  expect(fetchOfficialStatistics).toHaveBeenCalledWith("SG");
  expect(client.getQueryData(qk.betty.officialStatistics("org-1", "user-1", "SG"))).toEqual({
    state: "empty",
  });
  client.clear();
});
