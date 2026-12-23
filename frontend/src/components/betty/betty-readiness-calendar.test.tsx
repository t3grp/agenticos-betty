import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReadinessRow } from "@/lib/betty/readiness";
import { BettyReadinessCalendar } from "./betty-readiness-calendar";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}: ${Object.values(values).join(" ")}` : key,
}));

const row = (values: Record<string, unknown>): ReadinessRow => ({
  key: String(values.completion_day),
  withheld: false,
  values,
});
const day = (date: string, completions: number, extra = {}) =>
  row({ completion_day: date, completions, distinct_learners: 6, total_hours: 10, ...extra });
const ROWS = [
  day("2025-12-30", 9),
  day("2026-11-02", 25),
  day("2026-11-04", 15, { distinct_learners: 3 }),
  day("2026-11-05", 4),
  day("2026-11-06", 7, { completions: null, _withheld_fields: ["completions"] }),
  row({ completion_day: "Other (<5 each)", completions: 20, _pooled: true }),
];
const coverage = row({
  min_date: "2025-12-30",
  max_date: "2026-11-06",
  total_distinct_learners: 31,
});
const value = (term: string) => screen.getByText(term).nextElementSibling?.textContent;

describe("learning calendar", () => {
  it("opens on the latest year and never draws a withheld day as a figure", () => {
    const { container } = render(<BettyReadinessCalendar rows={ROWS} coverage={coverage} />);
    expect(screen.getByLabelText("year")).toHaveValue("2026");
    expect(screen.getByText("totalWindow: 40 2026 2025-12-30 2026-11-06")).toBeInTheDocument();
    const shaded = [...container.querySelectorAll('[data-day]:not([data-tier="0"])')];
    expect(shaded.map((cell) => cell.getAttribute("data-day"))).toEqual([
      "2026-11-02",
      "2026-11-04",
    ]);
    expect(container.querySelector('[data-day="2026-11-03"]')).toHaveAttribute(
      "title",
      "dayUnknown: 2026-11-03",
    );
    expect(screen.getByText(/partial/)).toBeInTheDocument();
    expect(value("windowLearners")).toBe("31");
  });

  it("adds up a period, but not its distinct learners", () => {
    render(<BettyReadinessCalendar rows={ROWS} coverage={undefined} />);
    expect(value("learners")).toBe("withheld");
    expect(value("windowLearners")).toBe("withheld");
    fireEvent.change(screen.getByLabelText("grain"), { target: { value: "month" } });
    expect(screen.getByLabelText("period")).toHaveValue("2026-11");
    expect(value("completions")).toBe("40");
    expect(value("learners")).toBe("learnersGrain");
    fireEvent.change(screen.getByLabelText("year"), { target: { value: "2025" } });
    expect(value("completions")).toBe("9");
  });

  it("draws nothing without a visible day", () => {
    const { container } = render(<BettyReadinessCalendar rows={[]} coverage={coverage} />);
    expect(container).toBeEmptyDOMElement();
  });
});
