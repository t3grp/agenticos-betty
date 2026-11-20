import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildMarketData } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import { emptyAction } from "@/lib/betty/future-action";
import { planningFixtureData } from "@/lib/betty/planning-fixtures";
import { useBettyAccountVision } from "./use-betty-account-vision";
const marketHook = vi.hoisted(() => vi.fn());
const planningHook = vi.hoisted(() => vi.fn());
const actionHook = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-betty-market", () => ({ useBettyMarket: marketHook }));
vi.mock("@/hooks/use-betty-planning", () => ({ useBettyPlanning: planningHook }));
vi.mock("@/hooks/use-betty-future-action", () => ({ useBettyFutureAction: actionHook }));
beforeEach(() => {
  marketHook.mockReturnValue({
    isPending: false,
    isError: false,
    data: buildMarketData(marketFixtureRows("market"), "SG"),
  });
  planningHook.mockReturnValue({ isPending: false, isError: false, data: planningFixtureData() });
  actionHook.mockReturnValue({ isPending: false, isError: false, data: emptyAction() });
});
describe("useBettyAccountVision", () => {
  it("composes market, planning and action data into section statuses", () => {
    const { result } = renderHook(() => useBettyAccountVision({ country: "SG", sector: "all" }));
    expect(result.current.isPending).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(
      Object.fromEntries(
        result.current.data!.sections.map((section) => [section.id, section.status]),
      ),
    ).toEqual({
      snapshot: "pending",
      whereWeWin: "partial",
      levers: "partial",
      scarcity: "pending",
      graduates: "pending",
      positioning: "partial",
      singapore: "pending",
    });
    expect(marketHook).toHaveBeenCalledWith("market", { country: "SG", sector: "all" });
    expect(planningHook).toHaveBeenCalledWith("scenario", { country: "SG", sector: "all" });
    expect(actionHook).toHaveBeenCalledWith("action", { country: "SG", sector: "all" });
  });
  it("reports pending when any input is pending and error when any input errors", () => {
    marketHook.mockReturnValue({ isPending: true, isError: false, data: undefined });
    const { result, rerender } = renderHook(() =>
      useBettyAccountVision({ country: "SG", sector: "all" }),
    );
    expect(result.current.isPending).toBe(true);
    expect(result.current.data).toBeNull();
    marketHook.mockReturnValue({ isPending: false, isError: true, data: undefined });
    planningHook.mockReturnValue({ isPending: false, isError: false, data: planningFixtureData() });
    rerender();
    expect(result.current.isError).toBe(true);
  });
});
