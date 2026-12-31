import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { planningFixtureData } from "@/lib/betty/planning-fixtures";
import { BettyPlanning } from "./betty-planning";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-planning", () => ({ useBettyPlanning: hook }));
vi.mock("@/lib/betty/people-disclosure", () => import("@/test-utils/people-disclosure-lifted"));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({ isPending: false, isError: false, data: planningFixtureData() });
});
describe("native planning modules", () => {
  it("resets local joiner inputs when the country scope changes", () => {
    const view = render(<BettyPlanning moduleId="automation" />);
    fireEvent.change(screen.getByLabelText("joiners"), { target: { value: "120" } });
    expect(screen.getByLabelText("joiners")).toHaveValue("120");
    state.scope = "country=TH&sector=all";
    hook.mockReturnValue({ isPending: false, isError: false, data: planningFixtureData("TH") });
    view.rerender(<BettyPlanning moduleId="automation" />);
    expect(screen.getByLabelText("joiners")).toHaveValue("240");
  });
  it("matches actual default Metrics Summary and preserves the previous planning views", () => {
    render(<BettyPlanning moduleId="automation" />);
    expect(screen.getByRole("heading", { name: "metricsSummary" })).toBeInTheDocument();
    expect(screen.getByText("metricsUnavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "metricsTabs.period" }));
    expect(screen.getByRole("tab", { name: "metricsTabs.period" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(screen.getByRole("tab", { name: /tabs.reinvention-partners/ }));
    const partners = screen.getByRole("table", { name: "panels.partnerFte" });
    expect(within(partners).getAllByRole("rowheader")).toHaveLength(2);
    expect(partners).toHaveTextContent("Technology480500600");
    expect(window.location.search).toContain("country=SG");
    expect(window.location.search).toContain("tab=reinvention-partners");
  });
  it("shows no joiner figure, split or slider when a lever would hold under five", () => {
    const data = planningFixtureData();
    data.slices.atpKpis!.find(
      (row) => row.values.metric === "Total Joiners" && row.values.period === "FY27",
    )!.values.count = 87;
    hook.mockReturnValue({ isPending: false, isError: false, data });
    render(<BettyPlanning moduleId="automation" />);
    expect(screen.queryByLabelText("joiners")).not.toBeInTheDocument();
    expect(screen.getByText("splitWithheld")).toBeInTheDocument();
    expect(screen.getByText("joinersUnavailable")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/87|1,100|40\.0%/);
  });
  it("withholds the simulator for a country with a lever mix and no ATP totals", () => {
    state.scope = "country=TH&sector=all&tab=headcount-model";
    const data = planningFixtureData("TH");
    data.slices.atpKpis = [];
    hook.mockReturnValue({ isPending: false, isError: false, data });
    render(<BettyPlanning moduleId="scenario" />);
    expect(screen.queryByLabelText("labels.build")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "presets.speed" })).not.toBeInTheDocument();
    expect(screen.getByText("mixUnavailable")).toBeInTheDocument();
  });
  it("labels the switched view as the picked tab's panel", () => {
    render(<BettyPlanning moduleId="scenario" />);
    fireEvent.click(screen.getByRole("tab", { name: "tabs.headcount-model" }));
    expect(screen.getByRole("tabpanel", { name: "tabs.headcount-model" })).toContainElement(
      screen.getByLabelText("labels.build"),
    );
  });
  it("labels both views of Talent Planning as tab panels", () => {
    render(<BettyPlanning moduleId="automation" />);
    expect(screen.getByRole("tabpanel", { name: "metricsTabs.overview" })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel", { name: "tabs.headcount-atp" })).toBeInTheDocument();
  });
  it("marks the preset in use and drops the mark once the mix moves away", () => {
    state.scope = "country=SG&sector=all&tab=headcount-model";
    render(<BettyPlanning moduleId="scenario" />);
    const preset = screen.getByRole("button", { name: "presets.speed" });
    fireEvent.click(preset);
    expect(preset).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("labels.buy")).toHaveValue("34");
    fireEvent.change(screen.getByLabelText("labels.buy"), { target: { value: "60" } });
    expect(preset).toHaveAttribute("aria-pressed", "false");
  });
  it("offers local scenario inputs and safe source-based model outputs", () => {
    state.scope = "country=TH&sector=all&tab=headcount-model";
    const data = planningFixtureData("TH");
    data.demand.slices.clusterGap = [
      {
        key: "cloud",
        withheld: false,
        values: {
          skill_cluster: "Cloud",
          open_roles: 100,
          with_pipeline: 50,
          coverage_percent: 50,
        },
      },
    ];
    hook.mockReturnValue({ isPending: false, isError: false, data });
    render(<BettyPlanning moduleId="scenario" />);
    expect(screen.getByRole("heading", { name: "panels.fulfillment" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("attritionInput"), { target: { value: "10" } });
    expect(screen.getByRole("table", { name: "panels.quadrant" })).toHaveTextContent("111");
    expect(hook).toHaveBeenCalledWith("scenario", { country: "TH", sector: "all" });
    expect(screen.queryByRole("button", { name: /save/i })).not.toBeInTheDocument();
  });
  it("renders safe JTBD priced sums per actual horizon and excludes named detail", () => {
    const data = planningFixtureData();
    data.slices.themeMap = [...data.slices.themeMap!].reverse();
    hook.mockReturnValue({ isPending: false, isError: false, data });
    render(<BettyPlanning moduleId="jtbd" />);
    expect(screen.getAllByRole("tab")[0]).toHaveTextContent("Synthetic growth8");
    const ranked = () => screen.getByRole("list", { name: "pipeline.rankedFor" });
    expect(ranked()).toHaveTextContent("Synthetic AI platforms$150MSynthetic cloud growth$80M");
    fireEvent.click(screen.getByRole("button", { name: "tabs.fy28" }));
    expect(ranked()).toHaveTextContent("Synthetic AI platforms$200M");
    expect(screen.getByText("pipeline.unpriced")).toBeInTheDocument();
    expect(screen.getByText("reasons.themeDetail")).toBeInTheDocument();
    expect(screen.queryByText(/private-sponsor/)).not.toBeInTheDocument();
  });
  it.each(["pending", "error", "sector"])("shows explicit %s state", (kind) => {
    if (kind === "sector") state.scope = "country=SG&sector=hps";
    hook.mockReturnValue({
      isPending: kind === "pending",
      isError: kind === "error",
      data: planningFixtureData(),
    });
    render(<BettyPlanning moduleId="scenario" />);
    expect(
      screen.getByText(
        kind === "pending" ? "loading" : kind === "error" ? "loadError" : "scopeUnavailable",
      ),
    ).toBeInTheDocument();
  });
});
