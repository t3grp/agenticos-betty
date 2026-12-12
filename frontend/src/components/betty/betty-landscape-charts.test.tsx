import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  LandscapeDiamondOverlay,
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

  it("renders the pyramid overlay with supply and demand and a mapped count", () => {
    render(
      <LandscapePyramidOverlay
        overlay={{
          rows: [
            { role: "Synthetic Engineering", supply: 60, demand: 25 },
            { role: "Synthetic Advisory", supply: 40, demand: 10 },
          ],
          hasDemand: true,
        }}
        mapped={{ count: 2, change: { amount: "+1", date: "20 Oct" } }}
      />,
    );
    expect(screen.getByRole("heading", { name: "comparison.title" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Synthetic Engineering 60 25" })).toBeInTheDocument();
    expect(screen.getByText("comparison.note")).toBeInTheDocument();
  });

  it("states no market data instead of zero demand when every demand is zero", () => {
    render(
      <LandscapePyramidOverlay
        overlay={{ rows: [{ role: "Only supply", supply: 10, demand: 0 }], hasDemand: false }}
        mapped={{ count: 1, change: null }}
      />,
    );
    expect(screen.getByText("pyramid.noDemand")).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "comparison.demand" })).toBeNull();
    expect(screen.getByText("pyramid.mappedChangePending")).toBeInTheDocument();
  });

  it("states unclassified diamond categories instead of ranking them", () => {
    render(
      <LandscapeDiamondOverlay
        rows={[{ label: "Diamond clients", count: 60, percent: 60 }]}
        unknownTotal={40}
      />,
    );
    expect(screen.getByRole("table", { name: "panels.diamond" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Diamond clients 60.0% 60" })).toBeInTheDocument();
    expect(screen.getByText("diamond.unknown")).toBeInTheDocument();
  });

  it("shows an unavailable share beside its headcount, never the headcount as a share", () => {
    render(
      <LandscapeDiamondOverlay
        rows={[
          { label: "Diamond clients", count: 60, percent: null },
          { label: "Diamond partners", count: null, percent: null },
        ]}
        unknownTotal={0}
      />,
    );
    expect(screen.getByRole("row", { name: "Diamond clients unavailable 60" })).toBeInTheDocument();
    expect(
      screen.getByRole("row", { name: "Diamond partners unavailable suppressed" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("diamond.unknown")).toBeNull();
  });

  it("withholds the unknown total when a contributing share is not available", () => {
    render(
      <LandscapeDiamondOverlay
        rows={[{ label: "Diamond clients", count: 60, percent: 60 }]}
        unknownTotal={null}
      />,
    );
    expect(screen.getByText("diamond.unknownUnavailable")).toBeInTheDocument();
    expect(screen.queryByText("diamond.unknown")).toBeNull();
  });

  it("keeps the withheld note when no category is ranked", () => {
    render(<LandscapeDiamondOverlay rows={[]} unknownTotal={null} />);
    expect(screen.getByText("diamond.unknownUnavailable")).toBeInTheDocument();
  });

  it("renders nothing for an empty diamond overlay", () => {
    const { container } = render(<LandscapeDiamondOverlay rows={[]} unknownTotal={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("states a failed snapshots read as an error, not as no snapshot yet", () => {
    render(
      <LandscapePyramidOverlay
        overlay={{ rows: [{ role: "Only supply", supply: 10, demand: 0 }], hasDemand: false }}
        mapped={{ count: 1, change: null }}
        snapshotsError
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
    expect(screen.queryByText("pyramid.mappedChangePending")).toBeNull();
  });

  it("renders nothing for an empty pyramid overlay", () => {
    const { container } = render(
      <LandscapePyramidOverlay
        overlay={{ rows: [], hasDemand: false }}
        mapped={{ count: null, change: null }}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
