import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { emptyPlanning } from "@/lib/betty/planning";
import { BettyScenario } from "./betty-scenario";

vi.mock("@/hooks/use-betty-planning", () => ({
  useBettyPlanning: () => ({ isPending: false, isError: false, data: emptyPlanning() }),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("country=SG&sector=all"),
}));
vi.mock("next-intl", () => ({
  useTranslations: () =>
    Object.assign((key: string) => key, { rich: (key: string) => key, has: () => false }),
  useFormatter: () => ({ number: String }),
}));

it("keeps Scenario planning open without figures and offers no draft to save", () => {
  render(<BettyScenario />);
  expect(screen.getByText("state.withheld")).toBeInTheDocument();
  expect(screen.queryByText("drafts.save")).not.toBeInTheDocument();
});
