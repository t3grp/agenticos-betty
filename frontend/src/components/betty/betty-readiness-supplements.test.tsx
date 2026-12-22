import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildReadinessExploration, buildReadinessPillars } from "@/lib/betty/readiness";
import {
  READINESS_EXPLORATION_PAYLOAD,
  READINESS_PILLAR_OUTCOME_ROWS,
  READINESS_PILLAR_ROWS,
  READINESS_PILLAR_SETTING_ROWS,
} from "@/lib/betty/readiness-fixtures";
import { BettyReadinessCalendar } from "./betty-readiness-calendar";
import { BettyReadinessPeers } from "./betty-readiness-peers";
import {
  BettyReadinessExploration,
  BettyReadinessFde,
  BettyReadinessPillars,
} from "./betty-readiness-supplements";
vi.mock("next-intl", async () => {
  const { default: messages } = await import("../../../messages/en.json");
  const ruleActions = messages.betty.readiness.ruleActions as Record<string, string>;
  return {
    useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) => {
      const catalogValue =
        namespace === "betty.readiness.ruleActions" ? ruleActions[key] : undefined;
      return catalogValue ?? (values ? `${key}: ${Object.values(values).join(" ")}` : key);
    },
  };
});
describe("safe readiness supplements", () => {
  it("plots reported calendar days only and excludes pooled or hidden cells", () => {
    const { container } = render(
      <BettyReadinessCalendar
        rows={[
          {
            key: "visible",
            withheld: false,
            values: { completion_day: "2026-11-01", completions: 25 },
          },
          {
            key: "visible2",
            withheld: false,
            values: { completion_day: "2026-11-03", completions: 15 },
          },
          {
            key: "hidden",
            withheld: false,
            values: {
              completion_day: "2026-11-02",
              completions: null,
              _withheld_fields: ["completions"],
            },
          },
          {
            key: "pooled",
            withheld: false,
            values: { completion_day: "Other (<5 each)", completions: 20, _pooled: true },
          },
        ]}
      />,
    );
    expect(container.querySelectorAll("rect")).toHaveLength(2);
    expect(container.querySelector('[data-day="2026-11-02"]')).toBeNull();
    expect(container).not.toHaveTextContent("Other (<5 each)");
  });
  it("keeps peer totals separate and does not sum repeated proficiency rows", () => {
    const row = {
      key: "one",
      withheld: false,
      values: {
        capability_key: "synthetic",
        skill_name: "Synthetic capability",
        mapped_supply: 20,
        ready_depth: 12.5,
        specialist_supply: 10,
      },
    };
    render(
      <BettyReadinessPeers
        country="SG"
        peers={{
          SG: [row, { ...row, key: "repeat" }],
          TH: [
            {
              ...row,
              values: { ...row.values, mapped_supply: null, _withheld_fields: ["mapped_supply"] },
            },
          ],
        }}
      />,
    );
    const table = screen.getByRole("table");
    expect(within(table).getAllByText("20")).toHaveLength(1);
    expect(within(table).getByText("hidden")).toBeInTheDocument();
    expect(within(table).queryByText("40")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "fields.ready_depth" }));
    expect(within(table).getAllByText("12.5")).toHaveLength(2);
  });
  it("renders pillar rule actions with a draft note and an override marker", () => {
    const pillars = buildReadinessPillars({
      outcomeRows: READINESS_PILLAR_OUTCOME_ROWS,
      pillarRows: READINESS_PILLAR_ROWS,
      settingRows: READINESS_PILLAR_SETTING_ROWS,
      draftRowCount: 1,
      skillRows: [],
    });
    render(<BettyReadinessPillars pillars={pillars} />);
    expect(screen.getByText("Synthetic cloud")).toBeInTheDocument();
    expect(screen.getByText("Train: 1")).toBeInTheDocument();
    expect(screen.getByText("pillars.draft")).toBeInTheDocument();
    expect(screen.getAllByText("pillars.skillsPending")).toHaveLength(7);
    expect(screen.getByText("pillars.overrideApplied")).toBeInTheDocument();
    const functional = screen.getByRole("table", { name: "Functional" });
    expect(within(functional).getByRole("row", { name: /Synthetic cloud/ })).toHaveTextContent(
      "66/100",
    );
    const unassigned = screen.getByRole("table", { name: "readiness.unassigned" });
    expect(within(unassigned).getByRole("row", { name: /Synthetic unassigned/ })).toHaveTextContent(
      "notMeasured",
    );
  });
  it("renders a missing pillar target, demand or supply as unavailable, not as a figure", () => {
    const pillars = buildReadinessPillars({
      outcomeRows: [
        {
          capability_key: "synthetic-gap",
          capability_name: "Synthetic gap",
          pillar_key: "functional",
          readiness_score: 40,
          action: "Train",
        },
      ],
      pillarRows: [{ pillar_key: "functional", label: "Functional", sort_order: 1 }],
      settingRows: [],
      draftRowCount: 0,
      skillRows: [],
    });
    render(<BettyReadinessPillars pillars={pillars} />);
    const functional = screen.getByRole("table", { name: "Functional" });
    const row = within(functional).getByRole("row", { name: /Synthetic gap/ });
    // No demand is known, so the row is not fully visible: its score and target are withheld too.
    expect(row).not.toHaveTextContent("40/100");
    expect(row).not.toHaveTextContent("70/100");
    expect(within(row).getAllByText("unavailable")).toHaveLength(2);
    expect(within(row).getAllByText("hidden")).toHaveLength(3);
  });

  it("withholds pillar demand and supply under five, the chart's rule, and shows five as a figure", () => {
    const actionCounts = {
      Train: 0,
      Hire: 0,
      "Borrow/Rent": 0,
      "At risk": 0,
      "On track": 0,
      "Not assessed": 0,
    };
    const capability = (capabilityKey: string, demand: number, mappedSupply: number) => ({
      capabilityKey,
      capability: capabilityKey,
      readiness: 40,
      target: 80,
      demand,
      mappedSupply,
      expertPlus: null,
      bench: null,
      action: "Train" as const,
      reason: "",
      overrideApplied: false,
    });
    const pillars = {
      draft: false,
      actionCounts,
      settings: [],
      pillars: [
        {
          key: "functional",
          label: "Functional",
          description: "",
          capabilities: [
            capability("zero-cell", 0, 0),
            capability("four-cell", 4, 3),
            capability("five-cell", 5, 5),
          ],
          averageReadiness: null,
          measuredCount: 3,
          actionCounts,
          skills: null,
        },
      ],
    };
    render(<BettyReadinessPillars pillars={pillars} />);
    const functional = screen.getByRole("table", { name: "Functional" });
    const zero = within(functional).getByRole("row", { name: /zero-cell/ });
    // Readiness, target, demand, supply and the rule action are all withheld.
    expect(within(zero).getAllByText("hidden")).toHaveLength(5);
    const four = within(functional).getByRole("row", { name: /four-cell/ });
    expect(within(four).getAllByText("hidden")).toHaveLength(5);
    expect(four).not.toHaveTextContent(/\b[034]\b/);
    const five = within(functional).getByRole("row", { name: /five-cell/ });
    expect(within(five).queryByText("hidden")).toBeNull();
    expect(five).toHaveTextContent("5");
  });

  it("withholds the rule action of a row whose demand or supply is under five", () => {
    const actionCounts = {
      Train: 0,
      Hire: 1,
      "Borrow/Rent": 0,
      "At risk": 0,
      "On track": 0,
      "Not assessed": 0,
    };
    const capability = (
      capabilityKey: string,
      demand: number,
      mappedSupply: number,
      action: "Train" | "Hire",
    ) => ({
      capabilityKey,
      capability: capabilityKey,
      readiness: 40,
      target: 80,
      demand,
      mappedSupply,
      expertPlus: null,
      bench: null,
      action,
      reason: "",
      overrideApplied: false,
    });
    const pillars = {
      draft: false,
      actionCounts,
      settings: [],
      pillars: [
        {
          key: "functional",
          label: "Functional",
          description: "",
          capabilities: [
            capability("small-demand", 3, 40, "Train"),
            capability("large", 40, 40, "Hire"),
          ],
          averageReadiness: null,
          measuredCount: 2,
          actionCounts,
          skills: null,
        },
      ],
    };
    render(<BettyReadinessPillars pillars={pillars} />);
    const functional = screen.getByRole("table", { name: "Functional" });
    const small = within(functional).getByRole("row", { name: /small-demand/ });
    // The rule action is not in the cell, the row's accessible name or any tooltip.
    expect(small).not.toHaveTextContent("Train");
    expect(small.querySelector("[title]")).toBeNull();
    // Readiness, target, demand and the action are withheld; supply is shown.
    expect(within(small).getAllByText("hidden")).toHaveLength(4);
    // A row with both counts shown keeps its action.
    const large = within(functional).getByRole("row", { name: /large/ });
    expect(within(large).getByText("Hire")).toBeInTheDocument();
  });

  it("counts the chips over fully visible rows only, so withheld actions cannot be differenced out", () => {
    const actionCounts = {
      Train: 2,
      Hire: 1,
      "Borrow/Rent": 0,
      "At risk": 0,
      "On track": 0,
      "Not assessed": 0,
    };
    const row = (
      capabilityKey: string,
      demand: number | null,
      mappedSupply: number | null,
      action: "Train" | "Hire",
    ) => ({
      capabilityKey,
      capability: capabilityKey,
      readiness: 40,
      target: 80,
      demand,
      mappedSupply,
      expertPlus: null,
      bench: null,
      action,
      reason: "",
      overrideApplied: false,
    });
    const pillars = {
      draft: false,
      // The source totals include the withheld rows; the chips must not show them.
      actionCounts,
      settings: [],
      pillars: [
        {
          key: "functional",
          label: "Functional",
          description: "",
          capabilities: [
            row("visible-train", 40, 40, "Train"),
            row("withheld-train", 3, 40, "Train"),
            row("withheld-train-zero", 40, 0, "Train"),
            row("withheld-hire", 2, 2, "Hire"),
          ],
          averageReadiness: null,
          measuredCount: 4,
          actionCounts,
          skills: null,
        },
      ],
    };
    render(<BettyReadinessPillars pillars={pillars} />);
    // Only the visible Train row is counted; the three withheld rows add nothing.
    expect(screen.getByText("Train: 1")).toBeInTheDocument();
    expect(screen.getByText("Hire: 0")).toBeInTheDocument();
    expect(screen.queryByText("Train: 2")).toBeNull();
    expect(screen.queryByText("Hire: 1")).toBeNull();
    expect(screen.getByText("pillars.withheldRows: 3")).toBeInTheDocument();
  });

  it("withholds a row's score, target and action when a count is under five; header and chips count visible rows only", () => {
    const pillars = buildReadinessPillars({
      outcomeRows: [
        {
          capability_key: "visible",
          capability_name: "Visible cap",
          pillar_key: "functional",
          readiness_score: 60,
          target_readiness_score: 80,
          market_demand: 40,
          mapped_supply: 40,
          action: "Hire",
        },
        {
          capability_key: "withheld",
          capability_name: "Withheld cap",
          pillar_key: "functional",
          readiness_score: 40,
          target_readiness_score: 80,
          market_demand: 3,
          mapped_supply: 40,
          action: "Train",
        },
      ],
      pillarRows: [{ pillar_key: "functional", label: "Functional", sort_order: 1 }],
      settingRows: [],
      draftRowCount: 0,
      skillRows: [],
    });
    render(<BettyReadinessPillars pillars={pillars} />);
    // The header average and measured count are the visible row's alone: 60 over 1, not 50 over 2.
    expect(screen.getByText("pillars.average: 60 1")).toBeInTheDocument();
    const functional = screen.getByRole("table", { name: "Functional" });
    const withheld = within(functional).getByRole("row", { name: /Withheld cap/ });
    expect(withheld).not.toHaveTextContent("40/100");
    expect(withheld).not.toHaveTextContent("80/100");
    expect(withheld).not.toHaveTextContent("Train");
    expect(within(withheld).getAllByText("hidden")).toHaveLength(4);
    expect(screen.getByText("Hire: 1")).toBeInTheDocument();
    expect(screen.getByText("Train: 0")).toBeInTheDocument();
    expect(screen.getByText("pillars.withheldRows: 1")).toBeInTheDocument();
  });

  it("states pending pillars instead of fabricating them", () => {
    render(<BettyReadinessPillars pillars={null} />);
    expect(screen.getByText("pillars.pending")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
  it("states a failed pillars read as an error, not as not imported yet", () => {
    render(<BettyReadinessPillars pillars={null} isError />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("pillars.pending")).toBeNull();
  });
  it("renders exploration charts as ranked tables and omits empty charts", () => {
    render(
      <BettyReadinessExploration
        groups={buildReadinessExploration(READINESS_EXPLORATION_PAYLOAD)}
      />,
    );
    expect(screen.getByText("Skills exploration")).toBeInTheDocument();
    expect(screen.getByText("Synthetic cloud")).toBeInTheDocument();
    expect(screen.queryByText("Record volume by sheet")).toBeNull();
    expect(screen.queryByText("Empty group")).toBeNull();
  });
  it("states an empty exploration gallery instead of inventing charts", () => {
    render(<BettyReadinessExploration groups={[]} />);
    expect(screen.getByText("exploration.empty")).toBeInTheDocument();
  });
  it("states a failed exploration read as an error, not as an empty gallery", () => {
    render(<BettyReadinessExploration groups={[]} isError />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("exploration.empty")).toBeNull();
  });
  it("states FDE as planned without fabricated data", () => {
    render(<BettyReadinessFde />);
    expect(screen.getByText("fdePlanned")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
