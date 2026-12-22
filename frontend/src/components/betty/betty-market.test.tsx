import { fireEvent, render, screen, within } from "@testing-library/react";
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
describe("native Market and DDSS", () => {
  it.each(["pipeline"] as const)(
    "renders %s with the source M4 tabs and safe aggregate data",
    (moduleId) => {
      state.scope = "country=TH&sector=all&tab=postings";
      render(<BettyMarket moduleId={moduleId} />);
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`${moduleId}Title`);
      expect(screen.getAllByRole("button")).toHaveLength(6);
      expect(
        within(screen.getByRole("table", { name: "panels.postingKpis" })).getByText("360"),
      ).toBeInTheDocument();
      expect(hook).toHaveBeenCalledWith(moduleId, { country: "TH", sector: "all" });
      fireEvent.click(screen.getByRole("button", { name: "tabs.reviews" }));
      expect(window.location.search).toContain("country=TH");
      expect(window.location.search).toContain("tab=reviews");
      expect(screen.getByRole("table", { name: "panels.reviews" })).toBeInTheDocument();
      expect(screen.getByText("excluded")).toBeInTheDocument();
    },
  );
  it("renders Clients sector coverage and marks named-client comparison unavailable", () => {
    render(<BettyMarket moduleId="clients" />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("clientsTitle");
    expect(screen.getByRole("table", { name: "panels.clientSectorCoverage" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "panels.clientSectorDemand" })).toHaveTextContent(
      "66.7%",
    );
    expect(screen.getByText("clientsExcluded")).toBeInTheDocument();
    expect(screen.queryByText("Synthetic North")).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "panels.companies" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "tabs.data-gallery" })).not.toBeInTheDocument();
  });
  it("renders source figures and source tab slugs while retaining scope", () => {
    state.scope = "country=SG&sector=all&tab=postings";
    render(<BettyMarket moduleId="market" />);
    expect(
      within(screen.getByRole("table", { name: "panels.postingKpis" })).getByText("360"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "tabs.market" }));
    expect(window.location.search).toContain("country=SG");
    expect(window.location.search).toContain("tab=market");
    expect(screen.getByRole("table", { name: "panels.flow" })).toHaveTextContent("Synthetic North");
  });
  it.each(["demand", "urgent", "tension", "competitor", "action"])(
    "redirects deferred DDSS tab %s to Overview without dropping scope",
    (tab) => {
      state.scope = `country=SG&sector=all&tab=${tab}`;
      render(<BettyMarket moduleId="ddss-sea" />);
      expect(window.location.search).toBe("?country=SG&sector=all&tab=overview");
      expect(screen.getByRole("button", { name: "tabs.overview" })).toHaveAttribute(
        "aria-pressed", "true",
      );
    },
  );
  it("renders only the DDSS demand total while breakdowns are deferred", () => {
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildMarketData(marketFixtureRows("ddss-sea"), "SG"),
    });
    render(<BettyMarket moduleId="ddss-sea" />);
    expect(
      within(screen.getByRole("table", { name: "panels.totals" })).getByText("240"),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getByText("ddssBreakdownsDeferred")).toBeInTheDocument();
    expect(screen.getByText("ddssExcluded")).toBeInTheDocument();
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
  it("marks empty imported evidence as unavailable", () => {
    hook.mockReturnValue({ data: { slices: {}, snapshot: null } });
    render(<BettyMarket moduleId="market" />);
    expect(screen.getByRole("status")).toHaveTextContent("empty");
  });
  it("shows all chart panels through the source gallery tab", () => {
    state.scope = "tab=data-gallery";
    render(<BettyMarket moduleId="market" />);
    expect(screen.getByRole("table", { name: "panels.postingKpis" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "panels.flow" })).toBeInTheDocument();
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
  it("renders confidence without an unavailable category", () => {
    state.scope = "country=SG&sector=all&tab=quality";
    render(<BettyMarket moduleId="market" />);
    const table = screen.getByRole("table", { name: "panels.signalConfidence" });
    expect(within(table).getByText("73.0%")).toBeInTheDocument();
    expect(within(table).getByText("360")).toBeInTheDocument();
    expect(within(table).queryByText("unavailable")).not.toBeInTheDocument();
    expect(within(table).queryByText("category")).not.toBeInTheDocument();
  });
  it("keeps survey shares separate from the redacted review rating in Talent sentiment", () => {
    state.scope = "tab=quality";
    render(<BettyMarket moduleId="market" />);
    const table = screen.getByRole("table", { name: "panels.qualitySentiment" });
    expect(within(table).getByText("42.5%")).toBeInTheDocument();
    expect(within(table).getByText("rating:3.5")).toBeInTheDocument();
    expect(within(table).getByText("120")).toBeInTheDocument();
  });
});
