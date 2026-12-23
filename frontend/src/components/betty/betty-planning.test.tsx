import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { planningFixtureData } from "@/lib/betty/planning-fixtures";
import { BettyPlanning } from "./betty-planning";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-planning", () => ({ useBettyPlanning: hook }));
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
    fireEvent.click(screen.getByRole("button", { name: "metricsTabs.period" }));
    expect(screen.getByRole("heading", { name: "panels.periodDetail" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "tabs.reinvention-partners" }));
    expect(screen.getByRole("table", { name: "panels.partnerFte" })).toHaveTextContent("600");
    expect(window.location.search).toContain("country=SG");
    expect(window.location.search).toContain("tab=reinvention-partners");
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
    expect(screen.getByRole("heading", { name: "panels.outcomeFlow" })).toBeInTheDocument();
    expect(screen.getByText("localOnly")).toBeInTheDocument();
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
    expect(screen.getAllByRole("button")[0]).toHaveTextContent("Synthetic growth (8)");
    expect(screen.getByRole("table", { name: "panels.themePipeline" })).toHaveTextContent("$150M");
    fireEvent.click(screen.getByRole("button", { name: "tabs.fy28" }));
    expect(screen.getByRole("table", { name: "panels.themePipelineBeyond" })).toHaveTextContent(
      "$200M",
    );
    expect(screen.getByText("excludedPanel")).toBeInTheDocument();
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
