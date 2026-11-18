import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { GATED_ISSUE_URL, type AggregateTable } from "@/lib/betty/native-aggregate";

import {
  AggregatePanel,
  AggregateTableView,
  CellText,
  GatedNotice,
  MetricCard,
  PanelStatusBadge,
} from "./betty-aggregate-parts";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const table: AggregateTable = {
  columns: ["level", "headcount"],
  rows: [
    { label: "MD", cells: [{ kind: "value", text: "7" }] },
    { label: "Analyst", cells: [{ kind: "withheld" }] },
  ],
};

it("shows a status badge with its catalog key", () => {
  render(<PanelStatusBadge status="partial" />);
  expect(screen.getByText("status.partial")).toBeTruthy();
});

it("renders a panel title, its status, and a reason only when one is given", () => {
  const { rerender } = render(
    <AggregatePanel title="panels.chapter.governance" status="ported" reason={null}>
      <p>body</p>
    </AggregatePanel>,
  );
  expect(screen.getByRole("heading", { name: "panels.chapter.governance" })).toBeTruthy();
  expect(screen.getByText("body")).toBeTruthy();
  expect(screen.queryByText(/^reason\./)).toBeNull();
  rerender(
    <AggregatePanel title="panels.hero.readiness" status="gap" reason="producer">
      <p>body</p>
    </AggregatePanel>,
  );
  expect(screen.getByText("reason.producer")).toBeTruthy();
});

it("links a held view to the parity decision that gates it", () => {
  render(<GatedNotice />);
  const link = screen.getByRole("link", { name: "gated.link" });
  expect(link.getAttribute("href")).toBe(GATED_ISSUE_URL);
  expect(link.getAttribute("rel")).toContain("noreferrer");
});

it("shows each cell kind as its text, catalog entry, or withheld and not-recorded marker", () => {
  const { container } = render(
    <>
      <CellText cell={{ kind: "value", text: "12" }} />
      <CellText cell={{ kind: "key", key: "warn" }} />
      <CellText cell={{ kind: "withheld" }} />
      <CellText cell={{ kind: "notRecorded" }} />
    </>,
  );
  expect(container.textContent).toBe("12status.warnwithheldnotRecorded");
});

it("renders a metric value only when the metric has a cell", () => {
  const { rerender } = render(
    <MetricCard title="panels.hero.readiness" status="gap" reason="producer" cell={null} />,
  );
  expect(screen.queryByText(/^\d/)).toBeNull();
  rerender(
    <MetricCard
      title="panels.hero.includedWorkforce"
      status="ported"
      reason={null}
      cell={{ kind: "value", text: "6" }}
    />,
  );
  expect(screen.getByText("6")).toBeTruthy();
});

it("renders a table with translated column headers, row labels, and cells", () => {
  render(<AggregateTableView table={table} caption="panels.chapter.headcountMix" />);
  expect(screen.getByRole("table", { name: "panels.chapter.headcountMix" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "columns.level" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "columns.headcount" })).toBeTruthy();
  expect(screen.getByRole("rowheader", { name: "MD" })).toBeTruthy();
  expect(screen.getByText("7")).toBeTruthy();
  expect(screen.getByText("withheld")).toBeTruthy();
});
