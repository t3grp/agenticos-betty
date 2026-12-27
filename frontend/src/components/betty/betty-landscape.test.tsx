import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BettyLandscape } from "./betty-landscape";
const state = vi.hoisted(() => ({ pending: false, error: false, scope: "country=SG&sector=all" }));
const hook = vi.hoisted(() => vi.fn());
const refetch = vi.hoisted(() => vi.fn());
const rollupsHook = vi.hoisted(() => vi.fn());
const snapshotsHook = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-betty-landscape", () => ({ useBettyLandscape: hook }));
vi.mock("@/hooks/use-betty-landscape-rollups", () => ({
  useBettyLandscapeRollups: rollupsHook,
}));
vi.mock("@/hooks/use-betty-landscape-overlays", () => ({
  useBettyLandscapeSnapshots: snapshotsHook,
}));
const readinessHook = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-betty-readiness", () => ({ useBettyReadiness: readinessHook }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}: ${Object.values(values).join(" | ")}` : key,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
beforeEach(() => {
  state.pending = false;
  state.error = false;
  state.scope = "country=SG&sector=all";
  rollupsHook.mockReturnValue({ data: undefined, isPending: false, isError: false });
  snapshotsHook.mockReturnValue({ data: [], isPending: false, isError: false });
  readinessHook.mockReturnValue({ data: undefined });
  hook.mockImplementation(() => ({
    isPending: state.pending,
    isError: state.error,
    refetch,
    data: {
      roleDemand: [],
      contractor: null,
      content: [],
      atp: [],
      comparison: [],
      mappedRoleFamilies: null,
      panels: {
        career: [
          { label: "Synthetic level", count: 1240, percent: 50 },
          { label: "Suppressed level", count: null, percent: null },
          { label: "Unknown", count: null, percent: null },
        ],
        workforce: [
          { label: "Synthetic employee", count: 10, percent: 72 },
          { label: "Synthetic hidden", count: null, percent: 28 },
        ],
        tenure: [{ label: "Synthetic tenure", count: 5, percent: 12.5 }],
      },
      matrix: [
        { level: "Level A", industry: "Industry A", count: 20 },
        { level: "Level B", industry: "Industry A", count: 80 },
        { level: "Level A", industry: "Industry B", count: 15 },
        { level: "Level B", industry: "Industry B", count: null },
      ],
      metrics: { people: 1240, person_skills: null },
      structure: { groupToFamily: [], familyToProfile: [], total: null, partial: false },
    },
  }));
});
describe("BettyLandscape", () => {
  it("passes country and sector to the query", () => {
    state.scope = "country=TH&sector=hps";
    render(<BettyLandscape />);
    expect(hook).toHaveBeenCalledWith({ country: "TH", sector: "hps" });
  });
  it("distinguishes loading from a failed query", () => {
    state.pending = true;
    const view = render(<BettyLandscape />);
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    state.pending = false;
    state.error = true;
    view.rerender(<BettyLandscape />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByRole("heading")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    expect(refetch).toHaveBeenCalledOnce();
  });
  it("charts visible levels and names the withheld ones beside the chart", () => {
    render(<BettyLandscape />);
    const chart = screen.getByRole("group", { name: "panels.career" });
    expect(within(chart).getByText("Synthetic level: 1,240")).toBeInTheDocument();
    expect(
      within(chart).getByText("withheld: Suppressed level: suppressed, Unknown: suppressed"),
    ).toBeInTheDocument();
  });
  it("says the country has no data when nothing was read", () => {
    const base = hook.getMockImplementation()!;
    hook.mockImplementation(() => {
      const result = base();
      return { ...result, data: { ...result.data, panels: { tenure: [] }, matrix: [] } };
    });
    render(<BettyLandscape />);
    expect(screen.getByRole("status")).toHaveTextContent("countryUnavailable: countries.SG");
    expect(screen.queryByRole("tablist")).toBeNull();
  });
  it("ranks known categories only and states the rest as one total", () => {
    const base = hook.getMockImplementation()!;
    hook.mockImplementation(() => {
      const result = base();
      result.data.panels.partner = [
        { label: "Partner A", count: 30, percent: 30 },
        { label: "Partner B", count: 50, percent: 50 },
        { label: "Unspecified", count: 20, percent: 20 },
      ];
      return result;
    });
    const view = render(<BettyLandscape />);
    const rows = () =>
      within(screen.getByRole("list", { name: "panels.partner" }))
        .getAllByRole("listitem")
        .map((row) => row.textContent);
    expect(rows()).toEqual(["Partner B50%", "Partner A30%"]);
    expect(screen.getByText("unknown.partner: 20.0%")).toBeInTheDocument();
    expect(screen.queryByText("countryDiagnostics")).toBeNull();
    state.scope = "country=SG&sector=hps";
    view.rerender(<BettyLandscape />);
    expect(screen.getByText("countryDiagnostics")).toBeInTheDocument();
  });
  it("shows the plan and market panels where a country has no Sup-Org rows", () => {
    const base = hook.getMockImplementation()!;
    hook.mockImplementation(() => {
      const result = base();
      result.data.atp = [
        { label: "1", fy25: 10, fy26: 12, fy27: 14 },
        { label: "2", fy25: 10, fy26: null, fy27: 14 },
        { label: "3", fy25: null, fy26: null, fy27: 14 },
      ];
      result.data.comparison = [{ label: "Synthetic Engineering", supply: 60, demand: 25 }];
      return result;
    });
    render(<BettyLandscape />);
    expect(screen.queryByText("panels.supOrg")).toBeNull();
    expect(screen.getByText("1: FY25 10, FY26 12, FY27 14")).toBeInTheDocument();
    expect(screen.getByText("2: FY25 10, FY27 14, atp.hiddenYears: FY26")).toBeInTheDocument();
    expect(
      screen.getByText("withheld: 2: atp.hiddenYears: FY26, 3: atp.hiddenYears: FY25, FY26"),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "comparison.title" })).toBeInTheDocument();
  });
  it("renders a matrix with protected industry shares and resets selection with scope", () => {
    const view = render(<BettyLandscape />);
    const matrix = screen.getByRole("table", { name: "panels.matrix" });
    const selected = within(matrix).getByRole("button", { name: /Level A.*Industry A/ });
    fireEvent.click(selected);
    expect(screen.getByRole("status")).toHaveTextContent("matrixSelection: Level A | Industry A");
    expect(screen.getByText("matrixRecords").nextElementSibling).toHaveTextContent("20");
    fireEvent.click(screen.getByRole("button", { name: "matrixShare" }));
    expect(selected).toHaveTextContent("20");
    expect(within(matrix).getByRole("button", { name: /Level A.*Industry B/ })).toHaveTextContent(
      "hidden",
    );
    expect(within(matrix).getByRole("button", { name: /Level B.*Industry B/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "clearSelection" }));
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(selected);
    state.scope = "country=TH&sector=all";
    view.rerender(<BettyLandscape />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(
      within(screen.getByRole("table", { name: "panels.matrix" })).getByRole("button", {
        name: /Level A.*Industry A/,
      }),
    ).toHaveTextContent("20");
  });
  it("switches source tabs and formats percentages", () => {
    render(<BettyLandscape />);
    fireEvent.click(screen.getByRole("tab", { name: "tabs.organization" }));
    const mix = screen.getByRole("group", { name: "panels.workforce" });
    expect(within(mix).getByText("72.0%")).toBeInTheDocument();
    expect(within(mix).getByText("hidden")).toBeInTheDocument();
    expect(mix.querySelector(".recharts-responsive-container")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "tabs.risk" }));
    expect(screen.getByText("Synthetic tenure: 12.5%")).toBeInTheDocument();
    expect(screen.queryByText("Synthetic employee")).toBeNull();
    expect(screen.getByRole("tab", { name: "tabs.risk" })).toHaveAttribute("aria-selected", "true");
  });
  it("leads the risk view with the span that covers the most people", () => {
    const base = hook.getMockImplementation()!;
    hook.mockImplementation(() => {
      const result = base();
      result.data.panels.managerSpan = [
        { label: "1-5 reports", count: 40, percent: 60 },
        { label: "6-10 reports", count: 90, percent: 40 },
      ];
      return result;
    });
    state.scope = "country=SG&sector=all&tab=risk";
    render(<BettyLandscape />);
    expect(screen.getByText("hero.managerSpan").nextElementSibling).toHaveTextContent("90");
    expect(screen.getByText("hero.spanDetail: 6-10 reports")).toBeInTheDocument();
  });
  it("plots supply against demand from the readiness rows and counts what it leaves out", () => {
    const row = (skill_name: string, market_demand: number, mapped_supply: number | null) => ({
      key: skill_name,
      withheld: false,
      values: { skill_name, market_demand, mapped_supply },
    });
    readinessHook.mockReturnValue({
      data: {
        slices: {
          dashboard_skills_readiness_rollup: [
            row("Synthetic cloud", 100, 20),
            row("Synthetic data", 50, 80),
            row("Synthetic small", 60, 3),
          ],
        },
      },
    });
    state.scope = "country=SG&sector=all&tab=organization";
    render(<BettyLandscape />);
    expect(
      screen.getByRole("row", { name: "Synthetic cloud 100.0% 25.0% groups.hireUrgently" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("row", { name: "Synthetic data 50.0% 100.0% groups.monitor" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Synthetic small")).toBeNull();
    expect(screen.getByText("left: 1")).toBeInTheDocument();
  });
  it("formats MD ratios independently of the supporting headcount", () => {
    const base = hook.getMockImplementation()!;
    hook.mockImplementation(() => {
      const result = base();
      Object.assign(result.data.panels, {
        mdRatio: [{ label: "Synthetic partner", count: 20, percent: null, value: 3 }],
      });
      return result;
    });
    render(<BettyLandscape />);
    expect(screen.getByText("Synthetic partner").nextElementSibling).toHaveTextContent("1 : 3");
  });
  it("restores the tab from the URL and preserves scope when changing it", () => {
    state.scope = "country=SG&sector=hps&tab=risk";
    render(<BettyLandscape />);
    expect(screen.getByRole("tab", { name: "tabs.risk" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "tabs.organization" }));
    const params = new URLSearchParams(window.location.search);
    expect(params.get("country")).toBe("SG");
    expect(params.get("sector")).toBe("hps");
    expect(params.get("tab")).toBe("organization");
  });
  it("follows later URL tab changes after a local selection", () => {
    const view = render(<BettyLandscape />);
    fireEvent.click(screen.getByRole("tab", { name: "tabs.organization" }));
    state.scope = "country=SG&sector=all&tab=risk";
    view.rerender(<BettyLandscape />);
    expect(screen.getByRole("tab", { name: "tabs.risk" })).toHaveAttribute("aria-selected", "true");
  });
  it("renders the pyramid overlay with the mapped count and its week-on-week change", () => {
    const base = hook.getMockImplementation()!;
    hook.mockImplementation(() => {
      const result = base();
      result.data.comparison = [
        { label: "Synthetic Engineering", supply: 60, demand: 25 },
        { label: "Synthetic Advisory", supply: 40, demand: 10 },
        ...Array.from({ length: 10 }, (_, index) => ({
          label: `Synthetic family ${index}`,
          supply: 10,
          demand: 5,
        })),
      ];
      result.data.mappedRoleFamilies = 12;
      result.data.panels.supOrg = [{ label: "Synthetic org", count: 100, percent: 100 }];
      return result;
    });
    snapshotsHook.mockReturnValue({
      data: [
        { snapshot_date: "2026-11-01", country_code: "SG", mapped_role_family_count: 12 },
        { snapshot_date: "2026-10-20", country_code: "SG", mapped_role_family_count: 11 },
      ],
      isPending: false,
      isError: false,
    });
    render(<BettyLandscape />);
    const overlay = screen.getByRole("heading", { name: "comparison.title" }).closest("article");
    expect(within(overlay!).getByText("pyramid.mappedFamilies")).toBeInTheDocument();
    expect(within(overlay!).getByText("12")).toBeInTheDocument();
    // The week-on-week change is withheld (MAPPED_CHANGE_COMPARABLE is false): the snapshot
    // counts supply above 0, the live count keeps supply of at least 5. No change is shown.
    expect(screen.queryByText(/pyramid\.mappedChange: /)).toBeNull();
    expect(screen.getByText("pyramid.mappedChangePending")).toBeInTheDocument();
    expect(
      screen.getByText("Synthetic Engineering: comparison.supply 60, comparison.demand 25"),
    ).toBeInTheDocument();
  });
  it("attaches live mix rollups to the organization tab", () => {
    rollupsHook.mockReturnValue({
      data: {
        serviceLine: [
          { country_code: "SG", service_line: "Synthetic delivery", headcount: 80, share: 80 },
        ],
        workerType: [],
        industryClusters: [
          {
            country_code: "SG",
            leadership_cluster: "HMPS - Public Service Aligned",
            headcount: 60,
          },
        ],
      },
      isPending: false,
      isError: false,
    });
    render(<BettyLandscape />);
    fireEvent.click(screen.getByRole("tab", { name: "tabs.organization" }));
    expect(screen.queryByText("Synthetic delivery")).toBeNull();
    expect(
      within(screen.getByRole("list", { name: "panels.industryClusters" })).getByText(
        "sectors.hps · Public Service Aligned",
      ),
    ).toBeInTheDocument();
  });
  it("states failed supplementary reads as errors, not as pending", () => {
    rollupsHook.mockReturnValue({ data: undefined, isPending: false, isError: true });
    const view = render(<BettyLandscape />);
    fireEvent.click(screen.getByRole("tab", { name: "tabs.organization" }));
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    view.unmount();
    rollupsHook.mockReturnValue({ data: undefined, isPending: false, isError: false });
    snapshotsHook.mockReturnValue({ data: undefined, isPending: false, isError: true });
    const base = hook.getMockImplementation()!;
    hook.mockImplementation(() => {
      const result = base();
      result.data.comparison = [{ label: "Synthetic Engineering", supply: 60, demand: 25 }];
      result.data.mappedRoleFamilies = 1;
      result.data.panels.supOrg = [{ label: "Synthetic org", count: 10, percent: 10 }];
      return result;
    });
    render(<BettyLandscape />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("pyramid.mappedChangePending")).toBeNull();
  });
});
