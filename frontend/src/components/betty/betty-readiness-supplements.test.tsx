import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BettyReadinessCalendar } from "./betty-readiness-calendar";
import { BettyReadinessPeers } from "./betty-readiness-peers";
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}: ${Object.values(values).join(" ")}` : key,
}));
describe("safe readiness supplements", () => {
  it("plots reported calendar days only and excludes pooled or hidden cells", () => {
    const { container } = render(
      <BettyReadinessCalendar
        rows={[
          {
            key: "visible",
            withheld: false,
            values: { completion_day: "2026-11-01", completions: 25 },
          },
          {
            key: "visible2",
            withheld: false,
            values: { completion_day: "2026-11-03", completions: 15 },
          },
          {
            key: "hidden",
            withheld: false,
            values: {
              completion_day: "2026-11-02",
              completions: null,
              _withheld_fields: ["completions"],
            },
          },
          {
            key: "pooled",
            withheld: false,
            values: { completion_day: "Other (<5 each)", completions: 20, _pooled: true },
          },
        ]}
      />,
    );
    expect(container.querySelectorAll("rect")).toHaveLength(2);
    expect(container.querySelector('[data-day="2026-11-02"]')).toBeNull();
    expect(container).not.toHaveTextContent("Other (<5 each)");
  });
  it("keeps peer totals separate and does not sum repeated proficiency rows", () => {
    const row = {
      key: "one",
      withheld: false,
      values: {
        capability_key: "synthetic",
        skill_name: "Synthetic capability",
        mapped_supply: 20,
        ready_depth: 12.5,
        specialist_supply: 10,
      },
    };
    render(
      <BettyReadinessPeers
        country="SG"
        peers={{
          SG: [row, { ...row, key: "repeat" }],
          TH: [
            {
              ...row,
              values: { ...row.values, mapped_supply: null, _withheld_fields: ["mapped_supply"] },
            },
          ],
        }}
      />,
    );
    const table = screen.getByRole("table");
    expect(within(table).getAllByText("20")).toHaveLength(1);
    expect(within(table).getByText("hidden")).toBeInTheDocument();
    expect(within(table).queryByText("40")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "fields.ready_depth" }));
    expect(within(table).getAllByText("12.5")).toHaveLength(2);
  });
});
