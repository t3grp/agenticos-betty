import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildReadinessPillars, emptyReadiness } from "@/lib/betty/readiness";
import {
  READINESS_PILLAR_OUTCOME_ROWS,
  READINESS_PILLAR_ROWS,
  READINESS_PILLAR_SETTING_ROWS,
} from "@/lib/betty/readiness-fixtures";
import { BettyReskilling } from "./betty-reskilling";

const hook = vi.hoisted(() => vi.fn());
const pillarsHook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-readiness", () => ({ useBettyReadiness: hook }));
vi.mock("@/hooks/use-betty-readiness-pillars", () => ({
  useBettyReadinessPillars: pillarsHook,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

function dataWithPanels() {
  const data = emptyReadiness();
  data.slices.dashboard_skills_readiness_rollup = [
    {
      key: "cloud",
      withheld: false,
      values: {
        skill_name: "Synthetic cloud",
        capability_key: "cloud",
        mapped_supply: 120,
        market_demand: 180,
        readiness_score: 66,
        target_readiness_score: 85,
        intervention_feasibility: "Build",
        build_capacity_score: 80,
        buy_market_supply_score: 60,
        borrow_partner_score: 40,
        rent_vendor_score: 30,
        recommended_action: "Train",
      },
    },
  ];
  data.slices.agg_career_level_readiness = [
    {
      key: "band",
      withheld: false,
      values: { band: "Synthetic band", people: 10, ready_depth: 2.5, depth_per_person: 0.5 },
    },
  ];
  data.slices.dashboard_learning_capability_rollup = [
    {
      key: "category",
      withheld: false,
      values: {
        capability_category: "Synthetic category",
        capability_confidence: "High",
        capability_review_status: "Reviewed",
        enrolment_count: 20,
      },
    },
  ];
  data.slices.agg_learning_completion_daily = [
    {
      key: "day",
      withheld: false,
      values: {
        completion_day: "2026-11-01",
        completions: 25,
        distinct_learners: 10,
        total_hours: 5,
      },
    },
  ];
  data.slices.agg_skills_at_risk = [
    {
      key: "security",
      withheld: false,
      values: {
        capability: "Synthetic security",
        at_risk_people: 5,
        roster_exited: 0,
        terminated_12m: 0,
        at_risk_depth: 1.5,
      },
    },
  ];
  return data;
}

beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({ data: dataWithPanels(), isPending: false, isError: false });
  pillarsHook.mockReturnValue({ data: null, isPending: false, isError: false });
});

describe("BettyReskilling", () => {
  it("shows the pillar rule actions as transition pathways and the reskilling panels", () => {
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
    render(<BettyReskilling />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("reskilling.title");
    expect(screen.getByText("train: 1")).toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "panels.intervention" })).getByText(
        "Synthetic cloud",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "panels.career" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "panels.coverage" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "panels.calendar" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "panels.risk" })).toBeInTheDocument();
  });
  it("states pending pathways instead of fabricating them", () => {
    render(<BettyReskilling />);
    expect(screen.getByText("pillars.pending")).toBeInTheDocument();
    expect(screen.queryByText("train: 1")).toBeNull();
  });
  it("states a failed pillars read as an error, not as pending pathways", () => {
    pillarsHook.mockReturnValue({ data: null, isPending: false, isError: true });
    render(<BettyReskilling />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("pillars.pending")).toBeNull();
  });
  it("distinguishes request errors from loading and missing scope", () => {
    hook.mockReturnValue({ isPending: true });
    const view = render(<BettyReskilling />);
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    hook.mockReturnValue({ isError: true });
    view.rerender(<BettyReskilling />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    hook.mockReturnValue({ data: emptyReadiness() });
    state.scope = "country=SG&sector=hps";
    view.rerender(<BettyReskilling />);
    expect(screen.getByRole("status")).toHaveTextContent("scopeUnavailable");
  });
});
