import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { BettyBarList, BettyBars, BettyDonut, BettyMetrics } from "./betty-charts";
import { BettyState } from "./betty-state";

const mount = (ui: ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
const items = Array.from({ length: 7 }, (_, i) => ({
  key: `k${i}`,
  label: `Row ${i}`,
  value: 70 - i,
}));

describe("Betty charts", () => {
  it("keeps the caller's order and holds rows past the limit behind Show all", () => {
    mount(<BettyBarList label="Rows" items={items} format={String} />);
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Row 070",
      "Row 169",
      "Row 268",
      "Row 367",
      "Row 466",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Show all 7" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("lists a chart's figures in a hidden table only when asked to", () => {
    const chart = (rowHeader?: string) => (
      <BettyBars
        label="Synthetic shares"
        rows={[
          { label: "One", a: 12, b: null },
          { label: "Two", a: 30, b: 8 },
        ]}
        series={[
          { key: "a", name: "First" },
          { key: "b", name: "Second" },
        ]}
        format={(value) => `${value}%`}
        rowHeader={rowHeader}
      />
    );
    const view = mount(chart("Name"));
    const table = screen.getByRole("table", { name: "Synthetic shares" });
    expect(
      within(table)
        .getAllByRole("row")
        .map((row) => row.textContent),
    ).toEqual(["NameFirstSecond", "One12%—", "Two30%8%"]);
    view.unmount();
    mount(chart());
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("states every share as text beside the ring", () => {
    mount(<BettyDonut label="Mix" items={items.slice(0, 2)} format={String} />);
    expect(screen.getByRole("img", { name: "Mix" })).toBeInTheDocument();
    expect(screen.getByText("50.4%")).toBeInTheDocument();
  });

  it("pairs each figure with its label, and offers a retry only when one is possible", () => {
    const retry = vi.fn();
    mount(
      <>
        <BettyMetrics items={[{ key: "m", label: "Open roles", value: "12" }]} />
        <BettyState kind="error" title="Could not load" onRetry={retry} />
      </>,
    );
    expect(screen.getByRole("term")).toHaveTextContent("Open roles");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
