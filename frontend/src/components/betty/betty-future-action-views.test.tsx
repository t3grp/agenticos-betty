import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAction } from "@/lib/betty/future-action";
import { BettyIntoTheFuture } from "./betty-into-the-future";
import { BettyAction } from "./betty-action";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-future-action", () => ({ useBettyFutureAction: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({ isPending: false, isError: false, data: emptyAction() });
});
describe("dedicated future and action views", () => {
  it("renders Into the Future with 5 tabs, 4 lenses, and the unenforced SEA gate note", () => {
    render(<BettyIntoTheFuture />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.into-the-future");
    expect(screen.getByRole("group", { name: "tabsLabel.into-the-future" })).toBeInTheDocument();
    for (const tab of ["country", "rp", "cluster", "account", "navigate"])
      expect(screen.getByRole("button", { name: `tabs.${tab}` })).toBeInTheDocument();
    expect(screen.getByText("seaGate.title")).toBeInTheDocument();
    expect(screen.getByText("seaGate.note")).toBeInTheDocument();
    expect(screen.getByText("lenses.label")).toBeInTheDocument();
    for (const lens of ["lead", "ap27", "pipe", "soft"])
      expect(screen.getByRole("button", { name: `lenses.${lens}` })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "lenses.ap27" }));
    expect(screen.getByRole("button", { name: "lenses.ap27" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("lenses.pending")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("into-the-future", { country: "SG", sector: "all" });
  });
  it("renders Action with its tabs and the pending approved-inputs pipeline", () => {
    render(<BettyAction />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.action");
    for (const tab of ["readiness", "watchlist", "owners", "interventions", "future"])
      expect(screen.getByRole("button", { name: `tabs.${tab}` })).toBeInTheDocument();
    expect(screen.getByText("approvedInputs.title")).toBeInTheDocument();
    expect(screen.getByText("approvedInputs.pending")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("action", { country: "SG", sector: "all" });
  });
});
