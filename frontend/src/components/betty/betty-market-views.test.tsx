import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildMarketData } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import { BettyDdssSea } from "./betty-ddss-sea";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-market", () => ({ useBettyMarket: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${Object.values(params).join(",")}` : key,
}));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: buildMarketData(marketFixtureRows("market"), "SG"),
  });
});
describe("dedicated market views", () => {
  it("renders DDSS-SEA as its own view and flags the routing deviation", () => {
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildMarketData(marketFixtureRows("ddss-sea"), "SG"),
    });
    render(<BettyDdssSea />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ddssTitle");
    expect(screen.getByRole("button")).toHaveTextContent("tabs.overview");
    expect(
      within(screen.getByRole("table", { name: "panels.totals" })).getByText("240"),
    ).toBeInTheDocument();
    expect(screen.getByText("ddssDeviation")).toBeInTheDocument();
    expect(screen.getByText("ddssExcluded")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("ddss-sea", { country: "SG", sector: "all" });
  });
});
