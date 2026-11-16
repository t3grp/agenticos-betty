import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildReadinessData } from "@/lib/betty/readiness";
import { READINESS_TABLE_FIXTURES } from "@/lib/betty/readiness-fixtures";
import { BettyReadinessChart } from "./betty-readiness-chart";
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
describe("readiness chart suppression", () => {
  it("groups count-axis numbers", () => {
    render(
      <BettyReadinessChart
        rows={[
          {
            key: "large",
            withheld: false,
            values: { skill_name: "Synthetic scale", mapped_supply: 1240, market_demand: 2500 },
          },
        ]}
      />,
    );
    expect(screen.getByText("1,240")).toBeInTheDocument();
    expect(screen.getByText("2,500")).toBeInTheDocument();
  });
  it("draws the same measured capability pairs as its table", () => {
    const rows =
      buildReadinessData(READINESS_TABLE_FIXTURES).slices.dashboard_skills_readiness_rollup;
    const { container } = render(<BettyReadinessChart rows={rows} radar />);
    expect(screen.getByRole("img", { name: "panels.radar" })).toBeInTheDocument();
    expect(container.querySelectorAll("[data-series]")).toHaveLength(2);
  });
  it("does not create a dot or label for hidden, pooled, or small cells", () => {
    const rows =
      buildReadinessData(READINESS_TABLE_FIXTURES).slices.dashboard_skills_readiness_rollup;
    const { container } = render(
      <BettyReadinessChart
        rows={[
          ...rows,
          {
            key: "hidden",
            withheld: false,
            values: {
              skill_name: "Secret label",
              mapped_supply: 12,
              market_demand: 30,
              _withheld_fields: ["mapped_supply"],
            },
          },
          {
            key: "small",
            withheld: false,
            values: { skill_name: "Small label", mapped_supply: 3, market_demand: 30 },
          },
          {
            key: "pooled",
            withheld: false,
            values: {
              skill_name: "Other (<5 each)",
              mapped_supply: 12,
              market_demand: 30,
              _pooled: true,
            },
          },
        ]}
      />,
    );
    expect(container.querySelectorAll("circle")).toHaveLength(3);
    expect(container).not.toHaveTextContent("Secret label");
    expect(container).not.toHaveTextContent("Small label");
    expect(container).not.toHaveTextContent("Other (<5 each)");
  });
});
