import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { expect, it } from "vitest";

import type { AggregateCell, AggregateTable } from "@/lib/betty/native-aggregate";
import messages from "../../../messages/en.json";

import { AggregatePanel, AggregateTableView, CellText } from "./betty-aggregate-parts";

const show = (node: ReactElement) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Singapore">
      {node}
    </NextIntlClientProvider>,
  );

const table: AggregateTable = {
  columns: ["family", "sourceFiles"],
  rows: [
    { label: "alpha", cells: [{ kind: "value", text: "7" }] },
    { label: "beta", cells: [{ kind: "withheld" }] },
  ],
};

it("marks a panel whose figures cover every country", () => {
  show(
    <AggregatePanel title="Quality" allCountries>
      <p>body</p>
    </AggregatePanel>,
  );
  expect(screen.getByRole("heading", { name: /^Quality\s*All countries$/ })).toBeInTheDocument();
  expect(screen.getByText("body")).toBeInTheDocument();
});

it.each<[string, AggregateCell, string]>([
  ["a value", { kind: "value", text: "12" }, "12"],
  ["a catalog key", { kind: "key", key: "warn" }, "Warning"],
  ["a withheld count", { kind: "withheld" }, "Withheld"],
  ["a missing date", { kind: "notRecorded" }, "Not recorded"],
  ["a date", { kind: "date", iso: "2026-11-01" }, "Nov 1, 2026"],
  [
    "a timestamp with its time",
    { kind: "date", iso: "2026-11-01T20:30:00Z" },
    "Nov 1, 2026, 8:30 PM",
  ],
  ["text that is no date", { kind: "date", iso: "unknown" }, "unknown"],
])("shows %s", (_name, cell, text) => {
  const { container } = show(<CellText cell={cell} />);
  expect(container.textContent).toContain(text);
});

it("renders a table with translated column headers, row labels, and cells", () => {
  show(<AggregateTableView table={table} caption="Files" />);
  expect(screen.getByRole("table", { name: "Files" })).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Source family" })).toBeInTheDocument();
  expect(screen.getByRole("rowheader", { name: "alpha" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "7" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Withheld" })).toBeInTheDocument();
});
