import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlanningData, planningMix } from "@/lib/betty/planning";
import { planningJoiners } from "@/lib/betty/planning-derived";
import { planningFixtureData, planningFixtureRows } from "@/lib/betty/planning-fixtures";
import { BettyScenario } from "./betty-scenario";
import { BettyAutomation } from "./betty-automation";
import { BettyJtbd } from "./betty-jtbd";
import { BettyPlanningPanel } from "./betty-planning-panel";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-planning", () => ({ useBettyPlanning: hook }));
vi.mock("@/lib/betty/people-disclosure", () => import("@/test-utils/people-disclosure-lifted"));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string | number>) =>
    key === "scenario.draftName" ? `Draft ${values?.number}` : key,
}));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  window.localStorage.clear();
  hook.mockReturnValue({ isPending: false, isError: false, data: planningFixtureData() });
});
describe("dedicated planning views", () => {
  it("renders Scenario mission control with browser-local drafts", () => {
    render(<BettyScenario />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.scenario");
    expect(screen.getByText("missionControl.title")).toBeInTheDocument();
    expect(screen.getByText("missionControl.programmeNote")).toBeInTheDocument();
    expect(screen.getByText("drafts.title")).toBeInTheDocument();
    expect(screen.getByText("drafts.empty")).toBeInTheDocument();
    expect(screen.getByText("drafts.pending")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    expect(screen.getByText("Draft 1")).toBeInTheDocument();
    expect(screen.queryByText("drafts.empty")).not.toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("scenario", { country: "SG", sector: "all" });
  });
  it("deletes a saved scenario draft", () => {
    render(<BettyScenario />);
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    expect(screen.getByText("Draft 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "drafts.delete" }));
    expect(screen.queryByText("Draft 1")).not.toBeInTheDocument();
    expect(screen.getByText("drafts.empty")).toBeInTheDocument();
  });
  it("shows lever owners on their own tab, with every owner still open", () => {
    render(<BettyAutomation />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.automation");
    expect(screen.queryByRole("table", { name: "panels.leverOwners" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /tabs.lever-owners/ }));
    const owners = within(screen.getByRole("table", { name: "panels.leverOwners" }));
    expect(owners.getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(
      ["build", "buy", "borrow", "rent", "bot"].map((lever) => `labels.${lever}`),
    );
    expect(owners.getAllByText("unavailable")).toHaveLength(5);
    expect(owners.getByText("40.0%")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("automation", { country: "SG", sector: "all" });
  });
  it("renders Jobs to be Done with a tab and a theme count per section", () => {
    render(<BettyJtbd />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.jtbd");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Synthetic growth8",
      "Synthetic lighthouse5",
    ]);
    expect(screen.getByText("excluded")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("jtbd", { country: "SG", sector: "all" });
  });

  it("saves the simulator values the user edited, not the imported starting point", () => {
    const imported = planningMix(planningFixtureData());
    render(<BettyScenario />);
    fireEvent.click(screen.getByRole("tab", { name: "tabs.headcount-model" }));
    fireEvent.change(screen.getAllByRole("slider")[0]!, { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("attritionInput"), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText("leadTime"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("horizon"), { target: { value: "24 months" } });
    fireEvent.click(screen.getByRole("button", { name: "confidenceLevels.Low" }));
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    const [draft] = storedDrafts();
    expect(draft?.mix?.build).toBe(60);
    expect(draft?.mix).not.toEqual(imported);
    expect(Object.values(draft?.mix ?? {}).reduce((sum, value) => sum + value, 0)).toBe(100);
    expect(draft?.assumptions).toMatchObject({
      country: "SG",
      horizon: "24 months",
      attrition: 7,
      leadTime: 3,
      confidence: "Low",
    });
    expect(draft?.joiners).toBe(planningJoiners(planningFixtureData()));
  });
  it("saves the imported values when nothing was edited", () => {
    render(<BettyScenario />);
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    const [draft] = storedDrafts();
    expect(draft?.mix).toEqual(planningMix(planningFixtureData()));
    expect(draft?.assumptions).toMatchObject({ horizon: "12 months", confidence: "Medium" });
  });
  it("labels a pooled bucket as the tail when its source name says what remains, and as pooled otherwise", () => {
    const row = (key: string, label: string) => ({
      key,
      withheld: false,
      values: { label, _pooled: true, value: 3, unit: "count" },
    });
    render(
      <BettyPlanningPanel
        panel={{ id: "p", slice: "s", tabs: [] }}
        rows={[
          row("a", "Other (remaining roles)"),
          row("b", "Remaining"),
          row("c", "Small groups"),
        ]}
      />,
    );
    expect(screen.getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual([
      "tail",
      "tail",
      "pooled",
    ]);
  });
});

describe("planning view states", () => {
  it("shows loading and no workflow section while the read is pending", () => {
    hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
    for (const view of [
      <BettyScenario key="scenario" />,
      <BettyAutomation key="automation" />,
      <BettyJtbd key="jtbd" />,
    ]) {
      const { unmount } = render(view);
      expect(screen.getByRole("status")).toHaveTextContent("loading");
      expect(screen.queryByText("drafts.title")).not.toBeInTheDocument();
      expect(screen.queryByRole("tab")).not.toBeInTheDocument();
      unmount();
    }
  });
  it("shows the load error and no workflow section when the read fails", () => {
    hook.mockReturnValue({ isPending: false, isError: true, data: undefined });
    for (const view of [
      <BettyScenario key="scenario" />,
      <BettyAutomation key="automation" />,
      <BettyJtbd key="jtbd" />,
    ]) {
      const { unmount } = render(view);
      expect(screen.getByRole("alert")).toHaveTextContent("loadError");
      expect(screen.queryByRole("button", { name: "drafts.save" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab")).not.toBeInTheDocument();
      unmount();
    }
  });
  it("says a sector scope has no planning data instead of rendering the sections", () => {
    state.scope = "country=SG&sector=hps";
    for (const view of [
      <BettyScenario key="scenario" />,
      <BettyAutomation key="automation" />,
      <BettyJtbd key="jtbd" />,
    ]) {
      const { unmount } = render(view);
      expect(screen.getByRole("status")).toHaveTextContent("scopeUnavailable");
      expect(screen.queryByText("drafts.title")).not.toBeInTheDocument();
      expect(screen.queryByRole("tab")).not.toBeInTheDocument();
      unmount();
    }
  });
  it("renders the empty state and keeps every section honest when nothing was imported", () => {
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildPlanningData([], "SG"),
    });
    const scenario = render(<BettyScenario />);
    expect(screen.getByText("empty")).toBeInTheDocument();
    expect(screen.getByText("drafts.empty")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "tabs.headcount-model" }));
    expect(screen.getByText("mixUnavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    expect(storedDrafts()[0]).toMatchObject({ mix: null, joiners: null, snapshot: null });
    scenario.unmount();
    const automation = render(<BettyAutomation />);
    expect(screen.getByText("empty")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /tabs\./ })).not.toBeInTheDocument();
    automation.unmount();
    render(<BettyJtbd />);
    expect(screen.getByText("empty")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });
  it("never turns a withheld count or lever share into a number", () => {
    const withheld = planningFixtureRows().map((row) =>
      row.slice_key === "leversV2" || row.slice_key === "themeMap"
        ? { ...row, withheld: true }
        : row,
    );
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildPlanningData(withheld, "SG"),
    });
    const scenario = render(<BettyScenario />);
    fireEvent.click(screen.getByRole("tab", { name: "tabs.headcount-model" }));
    expect(screen.getByText("mixUnavailable")).toBeInTheDocument();
    expect(screen.queryByLabelText("labels.build")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    expect(storedDrafts()[0]?.mix).toBeNull();
    scenario.unmount();
    render(<BettyJtbd />);
    expect(screen.getByText("empty")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("8");
  });
});

type StoredDraft = {
  mix: Record<string, number> | null;
  joiners: number | null;
  snapshot: string | null;
  assumptions: Record<string, unknown>;
};

function storedDrafts(): StoredDraft[] {
  return JSON.parse(window.localStorage.getItem("betty-scenario-drafts") ?? "[]") as StoredDraft[];
}
