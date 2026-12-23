import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  LandscapeRoleDemand,
  LandscapeContractorPanel,
  LandscapeContent,
  LandscapeMdRatio,
} from "./betty-landscape-extra";
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? key + ": " + Object.values(values).join(" | ") : key,
}));
describe("Landscape aggregate detail panels", () => {
  it("does not invent a zero trend for a market snapshot", () => {
    render(
      <LandscapeRoleDemand
        rows={[
          {
            label: "Synthetic role",
            count: null,
            previous: null,
            change: null,
            status: "snapshot",
            start: "2026-10-02",
            end: "2026-11-01",
            withheld: true,
          },
        ]}
      />,
    );
    expect(screen.getByText("roleSnapshotNote: 0 | 2026-10-02 | 2026-11-01")).toBeInTheDocument();
    expect(screen.queryByText("roleKey.growing")).toBeNull();
    expect(screen.getByText("roleHidden: 1")).toBeInTheDocument();
    expect(screen.queryByText("Synthetic role")).toBeNull();
    expect(screen.queryByText("0.0%")).toBeNull();
  });
  it("keeps contractor coverage country-wide and masks a small complementary share", () => {
    render(
      <LandscapeContractorPanel
        country="Synthetic country"
        data={{ asOf: "2026-11-01", total: 10, ending90: 9, serviceGroups: [], endBands: [] }}
      />,
    );
    expect(screen.getByText("contractor.note: Synthetic country | 2026-11-01")).toBeInTheDocument();
    expect(screen.queryByText(/contractor.share/)).toBeNull();
  });
  it("names contract end bands and states contractors without a service group apart", () => {
    const point = { percent: null };
    render(
      <LandscapeContractorPanel
        country="Synthetic country"
        data={{
          asOf: "2026-11-01",
          total: 40,
          ending90: 10,
          serviceGroups: [
            { label: "Synthetic delivery", count: 30, ...point },
            { label: "Unspecified", count: 10, ...point },
          ],
          endBands: [
            { label: "d0_30", count: 6, ...point },
            { label: "d31_60", count: null, ...point },
          ],
        }}
      />,
    );
    expect(screen.getByText("contractor.bands.d0_30: 6")).toBeInTheDocument();
    expect(screen.getByText("withheld: contractor.bands.d31_60: suppressed")).toBeInTheDocument();
    expect(screen.getByText("contractor.unknown: 10")).toBeInTheDocument();
    expect(screen.queryByText("Unspecified")).toBeNull();
    expect(screen.getByText("contractor.share: 25.0%")).toBeInTheDocument();
  });
  it("distinguishes content fact rows from covered employees and preserves withholding", () => {
    render(
      <LandscapeContent
        country="Synthetic country"
        rows={[
          { metric: "person_skills", count: 250, people: 50, withheld: false },
          { metric: "learning_enrolments", count: null, people: null, withheld: true },
        ]}
      />,
    );
    expect(screen.getByText("content.person_skills").nextElementSibling).toHaveTextContent("250");
    expect(screen.getByText("content.note: Synthetic country | 50")).toBeInTheDocument();
    expect(screen.getByText("content.learning_enrolments").nextElementSibling).toHaveTextContent(
      "hidden",
    );
    expect(screen.getByText("content.noteHidden: Synthetic country")).toBeInTheDocument();
  });
  it("publishes an overall MD benchmark only from a complete visible cohort", () => {
    const rows = [
      { label: "Synthetic Core", count: 60, percent: null, value: 11, mdCount: 5, nonMdCount: 55 },
      { label: "Synthetic Talent", count: 40, percent: null, value: 7, mdCount: 5, nonMdCount: 35 },
    ];
    const view = render(<LandscapeMdRatio rows={rows} />);
    expect(screen.getByText("1 : 9")).toBeInTheDocument();
    expect(screen.getByText("md.directors").nextElementSibling).toHaveTextContent("10");
    view.rerender(
      <LandscapeMdRatio rows={[rows[0]!, { ...rows[1]!, count: null, withheld: true }]} />,
    );
    expect(screen.queryByText("1 : 9")).toBeNull();
    expect(screen.getByText("md.average").nextElementSibling).toHaveTextContent("hidden");
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Synthetic Core1 : 11",
      "Synthetic Talenthidden",
    ]);
  });
});
