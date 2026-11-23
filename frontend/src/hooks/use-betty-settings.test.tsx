import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchBettySettingsDataQuality,
  fetchBettySettingsDataSources,
  type BettySettingsDataQualityRow,
  type BettySettingsDataSource,
} from "@/lib/betty/settings";
import { qk } from "@/lib/query-keys";

import { useBettySettingsDataQuality, useBettySettingsDataSources } from "./use-betty-settings";

vi.mock("@/lib/betty/settings", () => ({
  fetchBettySettingsDataQuality: vi.fn(),
  fetchBettySettingsDataSources: vi.fn(),
}));

const sources: BettySettingsDataSource[] = [
  {
    sourceFileId: "f1",
    sourceFamily: "employee_headcount",
    snapshotDate: "2026-01-31",
    ingestedAt: "2026-02-01T00:00:00Z",
    fileSha256: "abcdef0123456789",
    rawRowCount: 42,
  },
];

const quality: BettySettingsDataQualityRow[] = [
  {
    sourceFamily: "employee_headcount",
    rawRowCount: 100,
    findingCount: 2,
    qualityStatus: "warn",
  },
];

/** A fresh client per test, retries off, so a failed read is reported on its first attempt. */
function freshClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useBettySettingsDataSources", () => {
  it("returns the catalogue and holds it under its registered query key", async () => {
    vi.mocked(fetchBettySettingsDataSources).mockResolvedValue(sources);
    const client = freshClient();
    const { result } = renderHook(() => useBettySettingsDataSources(), {
      wrapper: wrapperFor(client),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(sources);
    expect(client.getQueryData(qk.betty.settingsDataSources())).toEqual(sources);
  });

  it("reports a failed read as an error, never as an empty catalogue", async () => {
    vi.mocked(fetchBettySettingsDataSources).mockRejectedValue(new Error("read failed"));
    const { result } = renderHook(() => useBettySettingsDataSources(), {
      wrapper: wrapperFor(freshClient()),
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe("useBettySettingsDataQuality", () => {
  it("returns the rollup and holds it under its registered query key", async () => {
    vi.mocked(fetchBettySettingsDataQuality).mockResolvedValue(quality);
    const client = freshClient();
    const { result } = renderHook(() => useBettySettingsDataQuality(), {
      wrapper: wrapperFor(client),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(quality);
    expect(client.getQueryData(qk.betty.settingsDataQuality())).toEqual(quality);
  });

  it("reports a failed read as an error, never as an empty rollup", async () => {
    vi.mocked(fetchBettySettingsDataQuality).mockRejectedValue(new Error("read failed"));
    const { result } = renderHook(() => useBettySettingsDataQuality(), {
      wrapper: wrapperFor(freshClient()),
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});
