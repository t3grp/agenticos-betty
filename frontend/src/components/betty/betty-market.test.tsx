import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildMarketData } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import { BettyMarket } from "./betty-market";
import { BettyMarketPanel, marketMetricNumber, marketMetricText } from "./betty-market-panel";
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
  window.history.replaceState(null, "", "/");
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: buildMarketData(marketFixtureRows("market"), "SG"),
  });
});
describe("native Market and DDSS", () => {
  it("renders the DDSS demand total and defers other breakdowns", () => {
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildMarketData(marketFixtureRows("ddss-sea"), "SG"),
    });
    render(<BettyMarket moduleId="ddss-sea" />);
    expect(
      within(screen.getByRole("table", { name: "panels.totals" })).getByText("240"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "panels.statuses" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "panels.channels" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "panels.pipeline" })).not.toBeInTheDocument();
    expect(screen.getByText("ddssBreakdownsDeferred")).toBeInTheDocument();
    expect(screen.getByText("ddssExcluded")).toBeInTheDocument();
  });
  it("shows neutral empty copy when the DDSS projection is unavailable", () => {
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: { slices: {}, snapshot: null },
    });
    render(<BettyMarket moduleId="ddss-sea" />);
    expect(screen.getByText("ddssSnapshotUnavailable")).toBeInTheDocument();
    expect(screen.getByText("empty")).toBeInTheDocument();
    expect(screen.getByText("ddssBreakdownsDeferred")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
  it("redirects deferred DDSS tabs to Overview while preserving scope and hash", () => {
    state.scope = "country=SG&sector=all&tab=demand";
    window.history.replaceState(null, "", "/betty/market?country=SG&sector=all&tab=demand#totals");
    render(<BettyMarket moduleId="ddss-sea" />);
    expect(window.location.search).toBe("?country=SG&sector=all&tab=overview");
    expect(window.location.hash).toBe("#totals");
  });
  it.each([
    { isPending: true, isError: false, label: "loading", role: "status" },
    { isPending: false, isError: true, label: "loadError", role: "alert" },
  ])("distinguishes $label", ({ isPending, isError, label, role }) => {
    hook.mockReturnValue({ isPending, isError });
    render(<BettyMarket moduleId="market" />);
    expect(screen.getByRole(role)).toHaveTextContent(label);
  });
  it("does not show country totals under a sector selection", () => {
    state.scope = "country=SG&sector=hps";
    render(<BettyMarket moduleId="market" />);
    expect(screen.getByRole("status")).toHaveTextContent("scopeUnavailable");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
  it("never renders suppressed cells or small counts, retaining other values", () => {
    render(
      <BettyMarketPanel
        panel={{
          id: "flow",
          slice: "flow",
          tabs: [],
          labels: ["label"],
          metrics: [
            { field: "flow_count", unit: "count" },
            { field: "score", unit: "score" },
          ],
        }}
        rows={[
          {
            key: "one",
            withheld: false,
            values: {
              label: "Synthetic",
              flow_count: 2,
              score: 3.5,
              _withheld_fields: ["flow_count"],
            },
          },
        ]}
      />,
    );
    expect(screen.getByText("hidden")).toBeInTheDocument();
    expect(screen.getByText("rating:3.5")).toBeInTheDocument();
    expect(screen.queryByText("2")).not.toBeInTheDocument();
  });
  it("formats source precision and signs", () => {
    expect(marketMetricText(1200, "count")).toBe("1,200");
    expect(marketMetricText(3.5, "score")).toBe("3.5");
    expect(marketMetricText(25, "percent")).toBe("25.0%");
    expect(marketMetricText(18, "days")).toBe("18.0");
    expect(marketMetricText(-25, "signed")).toBe("-25");
    expect(marketMetricText(60, "signed")).toBe("+60");
  });
  it("uses source rate normalization and per-score review sample thresholds", () => {
    const row = {
      key: "test",
      withheld: false,
      values: { rate: 0.073, score: 4.5, review_count: 25, rating_count: 9 },
    };
    expect(marketMetricNumber(row, { field: "rate", unit: "percent", percentScale: "rate" })).toBe(
      7.3,
    );
    expect(marketMetricNumber(row, { field: "rate", unit: "percent", percentScale: "ratio" })).toBe(
      7.3,
    );
    render(
      <BettyMarketPanel
        panel={{
          id: "reviews",
          minimumCount: 20,
          slice: "glassdoorSegments",
          tabs: [],
          labels: [],
          metrics: [{ field: "score", unit: "score", countField: "rating_count" }],
        }}
        rows={[row]}
      />,
    );
    expect(screen.getByText("notMeasured")).toBeInTheDocument();
    expect(screen.queryByText("rating:4.5")).not.toBeInTheDocument();
  });
  it("ranks bars by value with the remainder last, and keeps bands in their own order", () => {
    const row = (label: string, count: number) => ({
      key: label,
      withheld: false,
      values: { label, count },
    });
    const panel = {
      id: "statuses",
      slice: "x",
      tabs: [],
      labels: ["label"],
      metrics: [{ field: "count", unit: "count" as const }],
    };
    const rows = [row("Low", 10), row("Other", 90), row("High", 40)];
    const bars = () =>
      screen.getAllByRole("listitem", { hidden: true }).map((item) => item.textContent);
    const { rerender } = render(<BettyMarketPanel panel={panel} rows={rows} />);
    expect(bars()).toEqual(["High40", "Low10", "Other90"]);
    rerender(<BettyMarketPanel panel={{ ...panel, ordered: true }} rows={rows} />);
    expect(bars()).toEqual(["Low10", "Other90", "High40"]);
  });
});
