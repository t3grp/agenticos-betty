import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ScenarioDraft } from "@/lib/betty/planning";
import { useBettyScenarioDrafts } from "./use-betty-scenario-drafts";

const KEY = "betty-scenario-drafts";
const input = {
  name: "Base case",
  country: "SG",
  snapshot: "2026-01",
  mix: null,
  joiners: 12,
  assumptions: {
    horizon: "12 months",
    country: "SG",
    attrition: 10,
    leadTime: 8,
    confidence: "Medium" as const,
  },
};

function stored(): ScenarioDraft[] {
  return JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
}

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it("starts empty and persists a saved draft in this browser", () => {
  const { result } = renderHook(() => useBettyScenarioDrafts());
  expect(result.current.drafts).toEqual([]);
  let saved: ScenarioDraft | undefined;
  act(() => {
    saved = result.current.saveDraft(input);
  });
  expect(result.current.drafts).toEqual([saved]);
  expect(stored()).toEqual([saved]);
});

it("reloads drafts stored by an earlier visit", () => {
  const draft = { ...input, id: "d1", savedAt: "2026-01-02T00:00:00.000Z" };
  window.localStorage.setItem(KEY, JSON.stringify([draft]));
  const { result } = renderHook(() => useBettyScenarioDrafts());
  expect(result.current.drafts).toEqual([draft]);
});

it("treats a corrupt or non-list entry as no drafts", () => {
  window.localStorage.setItem(KEY, "{not json");
  expect(renderHook(() => useBettyScenarioDrafts()).result.current.drafts).toEqual([]);
  window.localStorage.setItem(KEY, JSON.stringify({ id: "x" }));
  expect(renderHook(() => useBettyScenarioDrafts()).result.current.drafts).toEqual([]);
});

it("deletes one draft and keeps the rest", () => {
  const { result } = renderHook(() => useBettyScenarioDrafts());
  let first: ScenarioDraft | undefined;
  let second: ScenarioDraft | undefined;
  act(() => {
    first = result.current.saveDraft(input);
    second = result.current.saveDraft({ ...input, name: "Second" });
  });
  act(() => result.current.deleteDraft(first!.id));
  expect(result.current.drafts).toEqual([second]);
  expect(stored()).toEqual([second]);
});

it("resolves a conflict by rebasing on mine or discarding on latest, leaving other drafts alone", () => {
  const { result } = renderHook(() => useBettyScenarioDrafts());
  let mine: ScenarioDraft | undefined;
  let other: ScenarioDraft | undefined;
  act(() => {
    mine = result.current.saveDraft(input);
    other = result.current.saveDraft({ ...input, name: "Other" });
  });
  act(() => result.current.resolveConflict(mine!.id, "mine", "2026-02"));
  expect(result.current.drafts).toEqual([{ ...mine, snapshot: "2026-02" }, other]);
  act(() => result.current.resolveConflict(mine!.id, "latest", "2026-02"));
  expect(result.current.drafts).toEqual([other]);
  expect(stored()).toEqual([other]);
});

it("keeps drafts in memory when storage refuses the write", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  const { result } = renderHook(() => useBettyScenarioDrafts());
  act(() => {
    result.current.saveDraft(input);
  });
  expect(result.current.drafts).toHaveLength(1);
});

it("renders no drafts on the server, where there is no window", () => {
  function Probe() {
    return <p>{useBettyScenarioDrafts().drafts.length}</p>;
  }
  vi.stubGlobal("window", undefined);
  try {
    expect(renderToString(<Probe />)).toContain(">0<");
  } finally {
    vi.unstubAllGlobals();
  }
});
