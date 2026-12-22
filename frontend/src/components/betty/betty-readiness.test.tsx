import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildReadinessExploration,
  buildReadinessPillars,
  emptyReadiness,
} from "@/lib/betty/readiness";
import {
  READINESS_EXPLORATION_PAYLOAD,
  READINESS_PILLAR_OUTCOME_ROWS,
  READINESS_PILLAR_ROWS,
  READINESS_PILLAR_SETTING_ROWS,
} from "@/lib/betty/readiness-fixtures";
import { BettyReadiness } from "./betty-readiness";
const hook = vi.hoisted(() => vi.fn());
const pillarsHook = vi.hoisted(() => vi.fn());
const explorationHook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-readiness", () => ({ useBettyReadiness: hook }));
vi.mock("@/hooks/use-betty-readiness-pillars", () => ({
  useBettyReadinessPillars: pillarsHook,
}));
vi.mock("@/hooks/use-betty-readiness-exploration", () => ({
  useBettyReadinessExploration: explorationHook,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  const data = emptyReadiness();
  data.slices.dashboard_skills_readiness_rollup = [
    {
      key: "one",
      withheld: false,
      values: {
        skill_name: "Synthetic visible",
        capability_key: "one",
        mapped_supply: 1240,
        market_demand: 50,
        readiness_score: null,
        target_readiness_score: 80,
      },
    },
    {
      key: "two",
      withheld: false,
      values: {
        skill_name: "Synthetic hidden",
        capability_key: "two",
        mapped_supply: null,
        market_demand: 50,
        readiness_score: null,
        _withheld_fields: ["mapped_supply", "readiness_score"],
      },
    },
  ];
  hook.mockReturnValue({ data, isPending: false, isError: false });
  pillarsHook.mockReturnValue({ data: null, isPending: false, isError: false });
  explorationHook.mockReturnValue({ data: [], isPending: false, isError: false });
});
describe("native shared readiness", () => {
  it("keeps out-of-scope signals separate from capability supply", () => {
    const data = emptyReadiness();
    data.slices.dashboard_skills_readiness_rollup = [
      {
        key: "out-of-scope",
        withheld: false,
        values: {
          skill_name: "Synthetic excluded signal",
          readiness_scope: "out_of_scope",
          people_count: 20,
          classification_status: "out_of_scope",
        },
      },
    ];
    hook.mockReturnValue({ data, isPending: false, isError: false });
    render(<BettyReadiness moduleId="readiness" />);
    expect(
      within(screen.getByRole("table", { name: "panels.outOfScope" })).getByText(
        "Synthetic excluded signal",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "panels.roleFamily" })).not.toBeInTheDocument();
  });
  it("uses source tab slugs and preserves scope when switching", () => {
    state.scope = "country=TH&sector=all&tab=demand-supply";
    render(<BettyReadiness moduleId="skills-gap" />);
    expect(screen.getByRole("button", { name: "tabs.demandSupply" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "tabs.learning" }));
    expect(window.location.search).toContain("country=TH");
    expect(window.location.search).toContain("tab=learning");
  });
  it.each(["readiness", "skills-gap", "reskilling"] as const)(
    "renders actual shared rows for %s",
    (moduleId) => {
      render(<BettyReadiness moduleId={moduleId} />);
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`${moduleId}.title`);
      expect(
        within(screen.getByRole("table", { name: "panels.roleFamily" })).getByText("1,240"),
      ).toBeInTheDocument();
    },
  );
  it("keeps unmeasured readiness separate from withheld values", () => {
    render(<BettyReadiness moduleId="readiness" />);
    fireEvent.click(screen.getByRole("button", { name: "tabs.readiness" }));
    const table = screen.getByRole("table", { name: "panels.radar" });
    expect(within(table).getByRole("row", { name: /Synthetic visible/ })).toHaveTextContent(
      "notMeasured",
    );
    expect(within(table).getByRole("row", { name: /Synthetic hidden/ })).toHaveTextContent(
      "hidden",
    );
    expect(screen.queryByRole("img", { name: "panels.radar" })).toBeNull();
  });
  it("shows static FDE state without fabricated data", () => {
    render(<BettyReadiness moduleId="reskilling" />);
    fireEvent.click(screen.getByRole("button", { name: "tabs.fde" }));
    expect(screen.getByText("fdePlanned")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
  it("renders the readiness pillars with their rule actions on the capability tab", () => {
    pillarsHook.mockReturnValue({
      data: buildReadinessPillars({
        outcomeRows: READINESS_PILLAR_OUTCOME_ROWS,
        pillarRows: READINESS_PILLAR_ROWS,
        settingRows: READINESS_PILLAR_SETTING_ROWS,
        draftRowCount: 1,
        skillRows: [],
      }),
      isPending: false,
      isError: false,
    });
    render(<BettyReadiness moduleId="readiness" />);
    expect(screen.getByText("Synthetic cloud")).toBeInTheDocument();
    expect(screen.getByText("train: 1")).toBeInTheDocument();
    expect(screen.getByText("pillars.draft")).toBeInTheDocument();
    expect(screen.getAllByText("pillars.skillsPending")).toHaveLength(7);
  });
  it("offers the exploration tab only when a diagnostics payload has charts", () => {
    const view = render(<BettyReadiness moduleId="readiness" />);
    expect(screen.queryByRole("button", { name: "tabs.exploration" })).toBeNull();
    view.unmount();
    explorationHook.mockReturnValue({
      data: buildReadinessExploration(READINESS_EXPLORATION_PAYLOAD),
      isPending: false,
      isError: false,
    });
    render(<BettyReadiness moduleId="readiness" />);
    fireEvent.click(screen.getByRole("button", { name: "tabs.exploration" }));
    expect(screen.getByText("Skills exploration")).toBeInTheDocument();
    expect(screen.getByText("Synthetic cloud")).toBeInTheDocument();
    expect(screen.queryByText("Record volume by sheet")).toBeNull();
    expect(screen.queryByText("Empty group")).toBeNull();
  });
  it("states failed supplementary reads as errors, not as not imported yet", () => {
    pillarsHook.mockReturnValue({ data: null, isPending: false, isError: true });
    const view = render(<BettyReadiness moduleId="readiness" />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("pillars.pending")).toBeNull();
    view.unmount();
    pillarsHook.mockReturnValue({ data: null, isPending: false, isError: false });
    explorationHook.mockReturnValue({ data: undefined, isPending: false, isError: true });
    render(<BettyReadiness moduleId="readiness" />);
    fireEvent.click(screen.getByRole("button", { name: "tabs.exploration" }));
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("exploration.empty")).toBeNull();
  });
  it("distinguishes request errors from loading and missing scope", () => {
    hook.mockReturnValue({ isPending: true });
    const view = render(<BettyReadiness moduleId="readiness" />);
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    hook.mockReturnValue({ isError: true });
    view.rerender(<BettyReadiness moduleId="readiness" />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    hook.mockReturnValue({ data: emptyReadiness() });
    state.scope = "country=SG&sector=hps";
    view.rerender(<BettyReadiness moduleId="readiness" />);
    expect(screen.getByRole("status")).toHaveTextContent("scopeUnavailable");
  });
});
