import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  buildReadinessExploration,
  buildReadinessPillars,
  type ReadinessPillars,
} from "@/lib/betty/readiness";
import {
  READINESS_EXPLORATION_PAYLOAD,
  READINESS_PILLAR_OUTCOME_ROWS,
  READINESS_PILLAR_ROWS,
} from "@/lib/betty/readiness-fixtures";
import { BettyReadinessExploration } from "./betty-readiness-exploration";
import { BettyReadinessPillars } from "./betty-readiness-pillars";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}: ${Object.values(values).join(" ")}` : key,
}));

const build = (outcomeRows: Record<string, unknown>[], draftRowCount = 0) =>
  buildReadinessPillars({
    outcomeRows: outcomeRows as never,
    pillarRows: READINESS_PILLAR_ROWS,
    settingRows: [],
    draftRowCount,
    skillRows: [],
  })!;
const outcome = (name: string, demand: number | null, supply: number | null, action: string) => ({
  capability_key: name,
  capability_name: name,
  pillar_key: "functional",
  readiness_score: 40,
  target_readiness_score: 80,
  market_demand: demand,
  mapped_supply: supply,
  action,
  reason: `reason for ${name}`,
});
function open(pillars: ReadinessPillars) {
  render(<BettyReadinessPillars pillars={pillars} />);
  fireEvent.click(screen.getByRole("button", { name: "pillars.viewOne: Functional" }));
  return screen.getByRole("table", { name: "pillars.table: Functional" });
}

describe("readiness pillars", () => {
  it("shows one summary row per pillar and opens one pillar at a time", () => {
    render(<BettyReadinessPillars pillars={build(READINESS_PILLAR_OUTCOME_ROWS, 1)} />);
    expect(screen.getByText("pillars.draft")).toBeInTheDocument();
    const summary = screen.getByRole("table", { name: "pillars.title" });
    expect(within(summary).getAllByRole("row")).toHaveLength(8);
    expect(screen.queryByText("Synthetic cloud")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "pillars.viewOne: Functional" }));
    expect(screen.getByRole("row", { name: /Synthetic cloud/ })).toHaveTextContent("66/100");
    fireEvent.click(screen.getByRole("button", { name: "pillars.viewOne: unassigned" }));
    expect(screen.queryByText("Synthetic cloud")).toBeNull();
    expect(screen.getByRole("row", { name: /Synthetic unassigned/ })).toHaveTextContent(
      "notMeasured",
    );
    fireEvent.click(screen.getByRole("button", { name: "pillars.hideOne: unassigned" }));
    expect(screen.queryByText("Synthetic unassigned")).toBeNull();
  });

  it("withholds the score, call and reason of a row with a count under five or unknown", () => {
    const table = open(
      build([
        outcome("small-demand", 3, 40, "Train"),
        outcome("no-supply", 40, 0, "Hire"),
        outcome("unknown", null, 40, "Hire"),
        outcome("five", 5, 5, "Hire"),
      ]),
    );
    for (const name of ["small-demand", "no-supply", "unknown"]) {
      const row = within(table).getByRole("row", { name: new RegExp(name) });
      expect(within(row).getAllByText("hidden")).toHaveLength(2);
      expect(row).not.toHaveTextContent(/40\/100|train|hire|reason/);
    }
    const five = within(table).getByRole("row", { name: /five/ });
    expect(five).toHaveTextContent("40/100");
    expect(five).toHaveTextContent("hire");
  });

  it("counts visible rows only, even when the totals it is given include withheld ones", () => {
    const pillars = build([
      outcome("visible", 40, 40, "Train"),
      outcome("withheld-train", 3, 40, "Train"),
      outcome("withheld-hire", 2, 2, "Hire"),
    ]);
    const functional = pillars.pillars.find((pillar) => pillar.key === "functional")!;
    functional.capabilities[1]!.action = "Train";
    pillars.actionCounts.Train = 2;
    functional.actionCounts.Train = 2;
    render(<BettyReadinessPillars pillars={pillars} />);
    expect(screen.getByText(/pillars.totals: 1 train, 0 hire/)).toHaveTextContent(
      "pillars.withheldRows: 2",
    );
    expect(screen.getByRole("row", { name: /^Functional/ })).toHaveTextContent(
      "Functional3pillars.average: 40 11000",
    );
  });

  it("tells a table that is not imported apart from a failed read", () => {
    const view = render(<BettyReadinessPillars pillars={null} />);
    expect(screen.getByText("pillars.pending")).toBeInTheDocument();
    view.rerender(<BettyReadinessPillars pillars={null} isError />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("pillars.pending")).toBeNull();
  });

  it("says when no capability is mapped to a pillar", () => {
    render(<BettyReadinessPillars pillars={build([outcome("one", 9, 9, "Hire")])} />);
    fireEvent.click(screen.getByRole("button", { name: "pillars.viewOne: Delivery" }));
    expect(screen.getByText("pillars.empty: Delivery")).toBeInTheDocument();
  });
});

describe("readiness exploration", () => {
  it("draws every chart that has rows and names where the group comes from", () => {
    const groups = buildReadinessExploration({
      chartGroups: [
        { ...READINESS_EXPLORATION_PAYLOAD.chartGroups[0], badge: "Synthetic workbook" },
      ],
    });
    render(<BettyReadinessExploration groups={groups} />);
    expect(screen.getByRole("heading", { name: "Skills exploration" })).toBeInTheDocument();
    expect(screen.getByText("Synthetic cloud")).toBeInTheDocument();
    expect(screen.getByText("Synthetic workbook")).toBeInTheDocument();
    expect(screen.queryByText("Record volume by sheet")).toBeNull();
  });
  it("tells an empty gallery apart from a failed read, which can be retried", () => {
    const onRetry = vi.fn();
    const view = render(<BettyReadinessExploration groups={[]} />);
    expect(screen.getByRole("status")).toHaveTextContent("exploration.empty");
    view.rerender(<BettyReadinessExploration groups={[]} isError onRetry={onRetry} />);
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button"));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
