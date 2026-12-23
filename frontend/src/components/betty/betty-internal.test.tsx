import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  buildInternalData,
  INTERNAL_ALL_COUNTRY_PANELS,
  INTERNAL_PANELS,
} from "@/lib/betty/internal";
import type { AggregateRow } from "@/lib/betty/native-aggregate";

import { BettyInternal } from "./betty-internal";

const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
const hook = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-betty-internal", () => ({ useBettyInternal: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({ dateTime: (date: Date) => `date:${date.toISOString()}` }),
}));

const rows: AggregateRow[] = [
  {
    country: "SG",
    slice: "cards",
    key: "approved",
    withheld: false,
    values: { label: "Approved insight cards", count: 8 },
  },
];

beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReset();
});

it("holds the view when the sector filter is set", () => {
  state.scope = "country=SG&sector=mnc";
  hook.mockReturnValue({ isPending: false, isError: false, data: buildInternalData(rows) });
  render(<BettyInternal />);
  expect(screen.getByRole("status")).toHaveTextContent("notAvailablescopeUnavailable");
});

it("reads nothing for a country the source controls do not cover", () => {
  state.scope = "country=TH&sector=all";
  hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
  render(<BettyInternal />);
  expect(hook).toHaveBeenCalledWith(false);
  expect(screen.getByRole("status")).toHaveTextContent("notAvailableunsupported");
});

it("shows the loading state while the aggregate is pending", () => {
  hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
  render(<BettyInternal />);
  expect(hook).toHaveBeenCalledWith(true);
  expect(screen.getByRole("status", { name: "loading" })).toBeInTheDocument();
});

it("offers a retry when the aggregate cannot be read", () => {
  const refetch = vi.fn();
  hook.mockReturnValue({ isPending: false, isError: true, data: undefined, refetch });
  render(<BettyInternal />);
  expect(screen.getByRole("alert")).toHaveTextContent("loadError");
  fireEvent.click(screen.getByRole("button", { name: "retry" }));
  expect(refetch).toHaveBeenCalledOnce();
});

it("shows the unavailable state, not an alert, when the aggregate table is not imported", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: null });
  render(<BettyInternal />);
  expect(screen.getByRole("status")).toHaveTextContent("notAvailableunavailable");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("renders every source panel in order, and an aggregate table where one exists", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildInternalData(rows) });
  render(<BettyInternal />);
  const allCountries: readonly string[] = INTERNAL_ALL_COUNTRY_PANELS;
  const headings = screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent);
  expect(headings).toEqual(
    INTERNAL_PANELS.map(
      (id) => `panels.${id}${allCountries.includes(id) ? "scope.allCountries" : ""}`,
    ),
  );
  const cards = screen.getByRole("table", { name: "panels.cards.summary" });
  expect(within(cards).getByRole("rowheader", { name: "Approved insight cards" })).toBeTruthy();
  expect(within(cards).getByText("8")).toBeTruthy();
});

it("holds the three record lists as planned, with no issue link", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildInternalData(rows) });
  render(<BettyInternal />);
  expect(screen.getAllByText("held.title")).toHaveLength(3);
  expect(screen.queryByRole("link")).toBeNull();
  for (const id of ["cards.rows", "evidence.links", "requirements.skills"]) {
    const panel = screen.getByRole("heading", { name: `panels.${id}` }).closest("article");
    expect(within(panel as HTMLElement).getByText("held.note")).toBeInTheDocument();
  }
});

it("labels the data quality panel as all countries", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildInternalData(rows) });
  render(<BettyInternal />);
  const quality = screen.getByRole("heading", { name: /^panels\.quality\.byFamily/ });
  expect(within(quality).getByText("scope.allCountries")).toBeTruthy();
});

it("renders the agent questions from the top insight, with the source's fallback for the third", () => {
  const data = buildInternalData(rows, [
    {
      headline: "Hiring is outpacing training",
      evidence: "Postings up",
      evidenceSummary: "Postings up",
      recommendation: "Fund the training pipeline",
      recommendedAction: "Fund the training pipeline",
      confidence: "High",
      reviewState: "validated",
      rbacScope: "SG",
      provenance: "why/atp_hc_fact",
    },
  ]);
  hook.mockReturnValue({ isPending: false, isError: false, data });
  render(<BettyInternal />);
  expect(screen.getByText("strongestSignal.prompt")).toBeInTheDocument();
  expect(screen.getByText("Hiring is outpacing training")).toBeInTheDocument();
  expect(screen.getByText("Fund the training pipeline")).toBeInTheDocument();
  expect(screen.getByText("emergingCapability.fallback")).toBeInTheDocument();
  expect(screen.getByText("why/atp_hc_fact")).toBeInTheDocument();
  expect(screen.getByText("strongestSignal.source")).toBeInTheDocument();
});

it("renders the provenance summary, withholding the file total while a count is withheld", () => {
  const freshness: AggregateRow[] = [
    {
      country: "SG",
      slice: "freshness",
      key: "atp_hc_fact/latest",
      withheld: false,
      values: {
        label: "atp_hc_fact",
        metric: "latest",
        latest_snapshot_date: "2026-11-01",
        latest_ingested_at: "2026-11-02T09:00:00Z",
      },
    },
    {
      country: "SG",
      slice: "freshness",
      key: "atp_hc_fact/withoutDate",
      withheld: false,
      values: { label: "atp_hc_fact", metric: "withoutSnapshotDate", count: 1 },
    },
    {
      country: "SG",
      slice: "freshness",
      key: "skills/latest",
      withheld: false,
      values: {
        label: "skills",
        metric: "latest",
        latest_snapshot_date: null,
        latest_ingested_at: null,
      },
    },
    {
      country: "SG",
      slice: "freshness",
      key: "skills/withoutDate",
      withheld: false,
      values: { label: "skills", metric: "withoutSnapshotDate", count: 6 },
    },
  ];
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: buildInternalData([...rows, ...freshness]),
  });
  render(<BettyInternal />);
  // The same label is also the freshness table's column header; the summary is the <dt>.
  const summary = screen.getByText("latestSnapshot", { selector: "dt" }).closest("dl");
  expect(within(summary as HTMLElement).getByText("2")).toBeInTheDocument();
  expect(
    within(summary as HTMLElement).getByText("date:2026-11-01T00:00:00.000Z"),
  ).toBeInTheDocument();
  expect(
    within(summary as HTMLElement).getByText("date:2026-11-02T09:00:00.000Z"),
  ).toBeInTheDocument();
  expect(within(summary as HTMLElement).getByText("withheld")).toBeInTheDocument();
});
