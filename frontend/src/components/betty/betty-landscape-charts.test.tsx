import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  LandscapeMatrix,
  LandscapePyramidOverlay,
  LandscapeStructure,
  landscapeSankeyData,
} from "./betty-landscape-charts";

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
    expect(screen.getByRole("button", { name: "A · First" })).toHaveTextContent("33");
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

  it("gives the grand total only when every cell is visible", () => {
    const cells = [
      { level: "A", industry: "First", count: 10 },
      { level: "B", industry: "First", count: 20 },
    ];
    const view = render(<LandscapeMatrix cells={cells} />);
    expect(screen.getByText("matrixTotal")).toBeInTheDocument();
    view.rerender(<LandscapeMatrix cells={[cells[0]!, { ...cells[1]!, count: 3 }]} />);
    expect(screen.queryByText("matrixTotal")).toBeNull();
    expect(screen.getByText("matrixTotalHidden")).toBeInTheDocument();
  });

  it("lists the drawn flows as text and says when some are hidden", () => {
    const view = render(
      <LandscapeStructure
        structure={{
          groupToFamily: [
            { source: "Group", target: "Family", count: 20 },
            { source: "Hidden group", target: "Hidden family", count: null },
          ],
          familyToProfile: [],
          total: null,
          partial: true,
        }}
      />,
    );
    expect(screen.getByText("structureRow: 20")).toBeInTheDocument();
    expect(screen.getByText("structureNoteHidden")).toBeInTheDocument();
    expect(screen.getByText("structureHidden")).toBeInTheDocument();
    expect(screen.getByText("partialStructure")).toBeInTheDocument();
    expect(screen.queryByText("Hidden group")).toBeNull();
    const structure = { groupToFamily: [], familyToProfile: [], total: null, partial: false };
    view.rerender(
      <LandscapeStructure
        structure={{ ...structure, groupToFamily: [{ source: "A", target: "B", count: 3 }] }}
      />,
    );
    expect(screen.getByText("structureHidden")).toBeInTheDocument();
    view.rerender(<LandscapeStructure structure={structure} />);
    expect(view.container).toBeEmptyDOMElement();
  });

  it("states the employee total only over a complete, visible structure", () => {
    const whole = {
      groupToFamily: [{ source: "Group", target: "Family", count: 20 as number | null }],
      familyToProfile: [],
      total: 20,
      partial: false,
    };
    const view = render(<LandscapeStructure structure={whole} />);
    expect(screen.getByText("structureNote")).toBeInTheDocument();
    view.rerender(<LandscapeStructure structure={{ ...whole, partial: true }} />);
    expect(screen.getByText("structureNoteHidden")).toBeInTheDocument();
    const links = [...whole.groupToFamily, { source: "Hidden", target: "Family", count: null }];
    view.rerender(<LandscapeStructure structure={{ ...whole, groupToFamily: links }} />);
    expect(screen.getByText("structureNoteHidden")).toBeInTheDocument();
  });

  it("renders the pyramid overlay with supply and demand and a mapped count", () => {
    render(
      <LandscapePyramidOverlay
        comparison={[
          { label: "Synthetic Engineering", supply: 60, demand: 25 },
          { label: "Synthetic Advisory", supply: 40, demand: 10 },
        ]}
        mapped={{ count: 2, change: { amount: "+1", date: "20 Oct" } }}
      />,
    );
    expect(screen.getByRole("heading", { name: "comparison.title" })).toBeInTheDocument();
    expect(
      screen.getByText("Synthetic Engineering: comparison.supply 60, comparison.demand 25"),
    ).toBeInTheDocument();
    expect(screen.getByText("comparison.note")).toBeInTheDocument();
    expect(screen.getByText("pyramid.mappedChange")).toBeInTheDocument();
  });

  it("states no market data instead of zero demand when every demand is zero", () => {
    render(
      <LandscapePyramidOverlay
        comparison={[{ label: "Only supply", supply: 10, demand: 0 }]}
        mapped={{ count: 1, change: null }}
      />,
    );
    expect(screen.getByText("pyramid.noDemand")).toBeInTheDocument();
    expect(screen.getByText("Only supply: 10")).toBeInTheDocument();
    expect(screen.queryByText(/comparison\.demand/)).toBeNull();
    expect(screen.getByText("pyramid.mappedChangePending")).toBeInTheDocument();
  });

  it("states a failed snapshots read as an error, not as no snapshot yet", () => {
    render(
      <LandscapePyramidOverlay
        comparison={[{ label: "Only supply", supply: 10, demand: 0 }]}
        mapped={{ count: 1, change: null }}
        snapshotsError
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("pyramid.mappedChangePending")).toBeNull();
  });

  it("renders nothing for an empty pyramid overlay", () => {
    const { container } = render(
      <LandscapePyramidOverlay comparison={[]} mapped={{ count: null, change: null }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
