import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyReadiness } from "@/lib/betty/readiness";
import { BettySkillsGap } from "./betty-skills-gap";

const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-readiness", () => ({ useBettyReadiness: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}: ${Object.values(values).join(" ")}` : key,
}));

function dataWithQuadrant() {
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
        gap_to_target: -19,
      },
    },
    {
      key: "data",
      withheld: false,
      values: {
        skill_name: "Synthetic data",
        capability_key: "data",
        mapped_supply: 90,
        market_demand: 100,
        readiness_score: 90,
        target_readiness_score: 80,
        gap_to_target: 10,
      },
    },
    {
      key: "security",
      withheld: false,
      values: {
        skill_name: "Synthetic security",
        capability_key: "security",
        mapped_supply: 30,
        market_demand: 200,
        readiness_score: 40,
        target_readiness_score: 80,
        gap_to_target: -40,
      },
    },
  ];
  data.slices.agg_skill_breadth = [
    { key: "one", withheld: false, values: { bucket: "1 skill", people: 10 } },
  ];
  data.slices.agg_capability_adjacency = [
    {
      key: "cloud-data",
      withheld: false,
      values: { source: "Synthetic cloud", target: "Synthetic data", people: 5 },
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
  data.slices.agg_evidence_source_mix = [
    { key: "source", withheld: false, values: { evidence_type: "Synthetic source", people: 10 } },
  ];
  return data;
}

beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({ data: dataWithQuadrant(), isPending: false, isError: false });
});

describe("BettySkillsGap", () => {
  it("names every quadrant dot with its supply, demand and decision", () => {
    render(<BettySkillsGap />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("skills-gap.title");
    expect(screen.getByRole("img", { name: "panels.decision" })).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "panels.decision" });
    expect(within(table).getByRole("row", { name: /Synthetic security/ })).toHaveTextContent(
      "readiness.decisions.hireUrgently",
    );
    expect(within(table).getByRole("row", { name: /Synthetic cloud/ })).toHaveTextContent(
      "readiness.decisions.defend",
    );
    expect(within(table).getByRole("row", { name: /Synthetic data/ })).toHaveTextContent(
      "readiness.decisions.monitor",
    );
    expect(within(table).getByText("30 (25)")).toBeInTheDocument();
    expect(screen.getByText("skillsGap.quadrantNote")).toBeInTheDocument();
  });
  it("renders the gap, breadth, adjacency, risk and evidence panels", () => {
    render(<BettySkillsGap />);
    expect(screen.getByRole("table", { name: "panels.gap" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "panels.breadth" })).getByText("1 skill"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "panels.adjacency" })).getByText(
        "Synthetic cloud · Synthetic data",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "panels.risk" })).getByText("Synthetic security"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "panels.evidence" })).getByText("Synthetic source"),
    ).toBeInTheDocument();
  });
  it("withholds a capability with a count under five: no plotted position, no decision, no row", () => {
    const data = dataWithQuadrant();
    const security = data.slices.dashboard_skills_readiness_rollup.find(
      (row) => row.key === "security",
    );
    if (!security) throw new Error("fixture row missing");
    security.values.mapped_supply = 4;
    security.values.market_demand = 3;
    hook.mockReturnValue({ data, isPending: false, isError: false });
    const { container } = render(<BettySkillsGap />);
    const table = screen.getByRole("table", { name: "panels.decision" });
    expect(within(table).queryByRole("row", { name: /Synthetic security/ })).toBeNull();
    expect(within(table).queryByText("hidden")).toBeNull();
    expect(screen.queryByText("readiness.decisions.hireUrgently")).toBeNull();
    // Two plotted dots remain, and the withheld capability is counted, not named.
    expect(container.querySelectorAll("svg circle")).toHaveLength(2);
    expect(screen.getByText("skillsGap.withheld: 1")).toBeInTheDocument();
  });

  it("withholds a capability with demand under five even when its supply is large", () => {
    const data = dataWithQuadrant();
    const cloud = data.slices.dashboard_skills_readiness_rollup.find((row) => row.key === "cloud");
    if (!cloud) throw new Error("fixture row missing");
    cloud.values.market_demand = 2;
    hook.mockReturnValue({ data, isPending: false, isError: false });
    const { container } = render(<BettySkillsGap />);
    const table = screen.getByRole("table", { name: "panels.decision" });
    expect(within(table).queryByRole("row", { name: /Synthetic cloud/ })).toBeNull();
    expect(container.querySelectorAll("svg circle")).toHaveLength(2);
    expect(screen.getByText("skillsGap.withheld: 1")).toBeInTheDocument();
  });

  it("states a pending quadrant instead of fabricating one", () => {
    hook.mockReturnValue({ data: emptyReadiness(), isPending: false, isError: false });
    render(<BettySkillsGap />);
    expect(screen.getByText("skillsGap.quadrantPending")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "panels.decision" })).toBeNull();
  });
  it("names the capabilities the quadrant leaves unplotted for having no supply data", () => {
    const data = dataWithQuadrant();
    data.slices.dashboard_skills_readiness_rollup.push(
      {
        key: "gap-a",
        withheld: false,
        values: {
          skill_name: "Synthetic gap A",
          capability_key: "gap-a",
          mapped_supply: null,
          market_demand: 40,
          readiness_score: 50,
          target_readiness_score: 60,
          gap_to_target: -10,
        },
      },
      {
        key: "gap-b",
        withheld: false,
        values: {
          skill_name: "Synthetic gap B",
          capability_key: "gap-b",
          mapped_supply: null,
          market_demand: 30,
          readiness_score: 55,
          target_readiness_score: 60,
          gap_to_target: -5,
        },
      },
    );
    hook.mockReturnValue({ data, isPending: false, isError: false });
    render(<BettySkillsGap />);
    expect(screen.getByText("skillsGap.unplotted: 2")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "panels.decision" });
    expect(within(table).queryByText("Synthetic gap A")).toBeNull();
  });
  it("states the unplotted capabilities when no capability can be plotted", () => {
    const data = emptyReadiness();
    data.slices.dashboard_skills_readiness_rollup = [
      {
        key: "gap-a",
        withheld: false,
        values: {
          skill_name: "Synthetic gap A",
          capability_key: "gap-a",
          mapped_supply: null,
          market_demand: 40,
        },
      },
    ];
    hook.mockReturnValue({ data, isPending: false, isError: false });
    render(<BettySkillsGap />);
    expect(screen.getByText("skillsGap.quadrantPending")).toBeInTheDocument();
    expect(screen.getByText("skillsGap.unplotted: 1")).toBeInTheDocument();
  });
  it("shows no unplotted line when every quadrant capability has supply", () => {
    render(<BettySkillsGap />);
    expect(screen.queryByText(/skillsGap\.unplotted/)).toBeNull();
  });
  it("distinguishes request errors from loading and missing scope", () => {
    hook.mockReturnValue({ isPending: true });
    const view = render(<BettySkillsGap />);
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    hook.mockReturnValue({ isError: true });
    view.rerender(<BettySkillsGap />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    hook.mockReturnValue({ data: emptyReadiness() });
    state.scope = "country=SG&sector=hps";
    view.rerender(<BettySkillsGap />);
    expect(screen.getByRole("status")).toHaveTextContent("scopeUnavailable");
  });
});
