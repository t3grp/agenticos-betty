import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BettyLandscape } from "./betty-landscape";
const state = vi.hoisted(() => ({ pending: false, error: false, scope: "country=SG&sector=all" }));
const hook = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-betty-landscape", () => ({ useBettyLandscape: hook }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}: ${Object.values(values).join(" | ")}` : key,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
beforeEach(() => {
  state.pending = false;
  state.error = false;
  state.scope = "country=SG&sector=all";
  hook.mockImplementation(() => ({
    isPending: state.pending,
    isError: state.error,
    data: {
      roleDemand: [],
      contractor: null,
      content: [],
      atp: [],
      comparison: [],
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
  });
  it("renders counts and excludes suppressed values from bars", () => {
    render(<BettyLandscape />);
    const table = screen.getByRole("table", { name: "panels.career" });
    expect(within(table).getByText("1,240")).toBeInTheDocument();
    const suppressed = within(table).getByRole("row", { name: "Suppressed level suppressed" });
    expect(suppressed.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(within(table).queryByText("Unknown")).toBeNull();
    expect(screen.getByText("unknownCategories: Unknown: suppressed")).toBeInTheDocument();
    expect(screen.getByText("ageGenderPlanned")).toBeInTheDocument();
    expect(screen.getByText("metrics.person_skills").nextElementSibling).toHaveTextContent(
      "suppressed",
    );
    expect(screen.getByText("metrics.job_postings").nextElementSibling).toHaveTextContent(
      "unavailable",
    );
  });
  it("renders a matrix with protected industry shares and resets selection with scope", () => {
    const view = render(<BettyLandscape />);
    const matrix = screen.getByRole("table", { name: "panels.matrix" });
    const selected = within(matrix).getByRole("button", { name: /Level A.*Industry A/ });
    fireEvent.click(selected);
    expect(screen.getByRole("status")).toHaveTextContent("Level A | Industry A | 20");
    fireEvent.click(screen.getByRole("button", { name: "matrixShare" }));
    expect(selected).toHaveTextContent("20.0%");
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
    fireEvent.click(screen.getByRole("button", { name: "tabs.organization" }));
    expect(screen.getByText("72.0%")).toBeInTheDocument();
    const employee = screen.getByRole("row", { name: "Synthetic employee 72.0%" });
    expect(employee.querySelector("span span")).toHaveStyle({ width: "72%" });
    expect(screen.getAllByText("hidden").length).toBeGreaterThan(0);
    expect(screen.getByText("structureUnavailable")).toBeInTheDocument();
    expect(screen.queryByText("ageGenderPlanned")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "tabs.risk" }));
    expect(screen.getByText("12.5%")).toBeInTheDocument();
    expect(screen.queryByText("Synthetic employee")).toBeNull();
    expect(screen.getByRole("button", { name: "tabs.risk" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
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
    expect(screen.getByRole("row", { name: "Synthetic partner 1 : 3" })).toBeInTheDocument();
  });
  it("restores the tab from the URL and preserves scope when changing it", () => {
    state.scope = "country=SG&sector=hps&tab=risk";
    render(<BettyLandscape />);
    expect(screen.getByRole("button", { name: "tabs.risk" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "tabs.organization" }));
    const params = new URLSearchParams(window.location.search);
    expect(params.get("country")).toBe("SG");
    expect(params.get("sector")).toBe("hps");
    expect(params.get("tab")).toBe("organization");
  });
  it("follows later URL tab changes after a local selection", () => {
    const view = render(<BettyLandscape />);
    fireEvent.click(screen.getByRole("button", { name: "tabs.organization" }));
    state.scope = "country=SG&sector=all&tab=risk";
    view.rerender(<BettyLandscape />);
    expect(screen.getByRole("button", { name: "tabs.risk" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
