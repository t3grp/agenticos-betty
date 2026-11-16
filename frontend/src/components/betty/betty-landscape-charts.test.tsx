import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LandscapeMatrix, LandscapeStructure, landscapeSankeyData } from "./betty-landscape-charts";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

describe("Landscape charts", () => {
  it("keeps identical group and family names separate and omits hidden flows", () => {
    const graph = landscapeSankeyData(
      [
        { source: "Shared name", target: "Shared name", count: 20 },
        { source: "Hidden group", target: "Hidden family", count: null },
        { source: "Small group", target: "Small family", count: 4 },
      ],
      "Other groups",
      "Other families",
    );
    expect(graph.nodes).toEqual([{ name: "Shared name" }, { name: "Shared name" }]);
    expect(graph.links).toEqual([{ source: 0, target: 1, value: 20 }]);
  });

  it("folds lower ranked visible groups and families into bounded Other nodes", () => {
    const graph = landscapeSankeyData(
      Array.from({ length: 14 }, (_, index) => ({
        source: `Group ${index}`,
        target: `Family ${index}`,
        count: 5 + index,
      })),
      "Other groups",
      "Other families",
    );
    expect(graph.nodes).toHaveLength(20);
    expect(graph.nodes.filter((node) => node.name === "Other groups")).toHaveLength(1);
    expect(graph.nodes.filter((node) => node.name === "Other families")).toHaveLength(1);
    expect(graph.links.reduce((sum, link) => sum + link.value, 0)).toBe(161);
  });

  it("keeps missing matrix intersections hidden instead of treating them as zero", () => {
    render(
      <LandscapeMatrix
        cells={[
          { level: "A", industry: "First", count: 10 },
          { level: "B", industry: "First", count: 20 },
          { level: "A", industry: "Second", count: 8 },
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: "B · Second" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "matrixShare" }));
    expect(screen.getByRole("button", { name: "A · Second" })).toHaveTextContent("hidden");
    expect(screen.getByRole("button", { name: "A · First" })).toHaveTextContent("33.3%");
  });

  it("never exposes small matrix counts or their derived shares", () => {
    render(
      <LandscapeMatrix
        cells={[
          { level: "A", industry: "First", count: 4 },
          { level: "B", industry: "First", count: 20 },
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: "A · First" })).toHaveTextContent("suppressed");
    expect(screen.getByRole("button", { name: "A · First" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "matrixShare" }));
    expect(screen.getByRole("button", { name: "B · First" })).toHaveTextContent("hidden");
  });

  it("preserves suppressed links in the accessible structure table", () => {
    render(
      <LandscapeStructure
        structure={{
          groupToFamily: [{ source: "Hidden group", target: "Hidden family", count: null }],
          familyToProfile: [],
          total: null,
          partial: true,
        }}
      />,
    );
    expect(screen.getByRole("table", { name: "structure" })).toBeInTheDocument();
    expect(screen.getByText("Hidden group")).toBeInTheDocument();
    expect(screen.getByText("suppressed")).toBeInTheDocument();
    expect(screen.getByText("partialStructure")).toBeInTheDocument();
  });
});
