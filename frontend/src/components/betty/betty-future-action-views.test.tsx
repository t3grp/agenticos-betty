import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAction } from "@/lib/betty/future-action";
import { BettyIntoTheFuture } from "./betty-into-the-future";
import { BettyAction } from "./betty-action";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-future-action", () => ({ useBettyFutureAction: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/lib/locale-navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({ isPending: false, isError: false, data: emptyAction() });
});
describe("dedicated future and action views", () => {
  it("renders Into the Future as one panel per tab, with the lens filter inside it", async () => {
    const user = userEvent.setup();
    render(<BettyIntoTheFuture />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.into-the-future");
    expect(screen.getByRole("link", { name: "open" })).toHaveAttribute(
      "href",
      "/betty/foresight-demo",
    );
    expect(screen.getByRole("tablist", { name: "tabsLabel.into-the-future" })).toBeInTheDocument();
    for (const [tab, panel] of [
      ["country", "marketMatrix"],
      ["rp", "rpMatrix"],
      ["cluster", "clusterMatrix"],
    ]) {
      fireEvent.click(screen.getByRole("tab", { name: `tabs.${tab}` }));
      expect(screen.getAllByRole("article")).toHaveLength(1);
      expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(`panels.${panel}.title`);
      expect(screen.getByRole("status")).toHaveTextContent("skills.notAvailable");
    }
    expect(window.location.search).toContain("tab=cluster");
    await user.click(screen.getByRole("button", { name: "skills.filter" }));
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(5);
    await user.click(screen.getByRole("menuitemradio", { name: "lenses.ap27" }));
    expect(screen.getByRole("button", { name: "lenses.ap27" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("skills.emptyLens");
  });
  it("keeps the named-account tabs withheld, without a lens filter", () => {
    state.scope = "country=SG&sector=all&tab=account";
    const view = render(<BettyIntoTheFuture />);
    expect(screen.getByRole("status")).toHaveTextContent("skills.held");
    expect(screen.queryByRole("button", { name: "skills.filter" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "tabs.country" }));
    state.scope = "country=SG&sector=all&tab=navigate";
    view.rerender(<BettyIntoTheFuture />);
    expect(screen.getByRole("tab", { name: "tabs.navigate" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  it("keeps the page when a sector is chosen, and falls back from an unknown tab", () => {
    state.scope = "country=SG&sector=hps&tab=nope";
    render(<BettyIntoTheFuture />);
    expect(screen.getAllByRole("tab")).toHaveLength(5);
    expect(screen.getByRole("tab", { name: "tabs.country" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  it("shows a skeleton while pending and a retry after a failed read", () => {
    const refetch = vi.fn();
    hook.mockReturnValue({ isPending: true, isError: false });
    const view = render(<BettyIntoTheFuture />);
    expect(screen.getByRole("status", { name: "loading.into-the-future" })).toBeInTheDocument();
    hook.mockReturnValue({ isPending: false, isError: true, refetch });
    view.rerender(<BettyIntoTheFuture />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError.into-the-future");
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    expect(refetch).toHaveBeenCalledOnce();
  });
  it("renders Action with its five tabs", () => {
    render(<BettyAction />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.action");
    for (const tab of ["readiness", "watchlist", "owners", "interventions", "future"])
      expect(screen.getByRole("tab", { name: `tabs.${tab}` })).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("action", { country: "SG", sector: "all" });
  });
});
