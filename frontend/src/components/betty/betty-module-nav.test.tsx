import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BettyModuleNav } from "./betty-module-nav";
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
const route = vi.hoisted(() => ({ pathname: "/betty" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("country=TH&sector=hps"),
}));
vi.mock("@/lib/locale-navigation", async () => {
  const React = await import("react");
  return {
    usePathname: () => route.pathname,
    Link: ({ href, ...rest }: { href: string } & Record<string, unknown>) =>
      React.createElement("a", { href, ...rest }),
  };
});
describe("BettyModuleNav", () => {
  beforeEach(() => {
    route.pathname = "/betty";
  });
  it.each([
    ["skills-gap", "readiness"],
    ["reskilling", "readiness"],
    ["pipeline", "market"],
    ["clients", "market"],
    ["executive-maturity", "exec"],
    ["executive-landscape", "landscape"],
    ["account-vision", "canvas"],
    ["insights-to-be-tested", "insights"],
    ["monthly-perspective", "monthly"],
  ])("lights one rail row on /betty/%s", (id, key) => {
    route.pathname = `/betty/${id}`;
    render(<BettyModuleNav />);
    expect(screen.getByRole("link", { name: `shell.nav.${key}` })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });
  it.each(["action", "ddss-sea", "synthesis", "internal", "data-flow"])(
    "lights no rail row on /betty/%s, which opens from quick search",
    (id) => {
      route.pathname = `/betty/${id}`;
      render(<BettyModuleNav />);
      expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
    },
  );
  it("lists betty-next's rail rows in order and preserves URL scope", () => {
    render(<BettyModuleNav />);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/apps/betty/architecture?country=TH&sector=hps",
      "/apps/betty/account-vision?country=TH&sector=hps",
      "/apps/betty/insights-to-be-tested?country=TH&sector=hps",
      "/apps/betty/monthly-perspective",
      "/apps/betty?country=TH&sector=hps",
      "/apps/betty/landscape?country=TH&sector=hps",
      "/apps/betty/readiness?country=TH&sector=hps",
      "/apps/betty/market?country=TH&sector=hps",
      "/apps/betty/automation?country=TH&sector=hps",
      "/apps/betty/scenario?country=TH&sector=hps",
      "/apps/betty/phase3?country=TH&sector=hps",
      "/apps/betty/jtbd?country=TH&sector=hps",
      "/apps/betty/into-the-future?country=TH&sector=hps",
    ]);
    // Knowledge is hidden, so it has no rail destination.
    expect(screen.queryByRole("link", { name: /knowledge/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("group").map((group) => group.getAttribute("aria-label"))).toEqual([
      "shell.groups.foresight",
      "shell.groups.intelligence",
      "shell.groups.playbook",
      "shell.groups.transformation",
    ]);
    const rows = document.querySelectorAll(".betty-nav-entry");
    expect(Array.from(rows, (row) => row.textContent)).toEqual([
      "shell.nav.about",
      "shell.nav.canvas",
      "shell.nav.insights",
      "shell.nav.monthly",
      "shell.nav.exec",
      "shell.nav.landscape",
      "shell.nav.readiness",
      "shell.nav.market",
      "shell.nav.planning",
      "shell.nav.scenario",
      "shell.nav.phase3",
      "shell.nav.jobs",
      "shell.nav.future",
    ]);
  });
  it("has no disabled rows: every one opens a page", () => {
    render(<BettyModuleNav />);
    expect(document.querySelectorAll(".betty-nav-entry:disabled")).toHaveLength(0);
  });
  it("shows jobs research only when its server-side feature flag is enabled", () => {
    const { unmount } = render(<BettyModuleNav />);
    expect(screen.queryByRole("link", { name: "shell.nav.jobsResearch" })).not.toBeInTheDocument();
    unmount();

    render(<BettyModuleNav researchEnabled />);
    expect(screen.getByRole("link", { name: "shell.nav.jobsResearch" })).toHaveAttribute(
      "href",
      "/apps/betty/jobs-research",
    );
  });
  it("marks exactly one current destination and switches sidebar tabs", () => {
    render(<BettyModuleNav />);
    expect(screen.getByRole("link", { name: "shell.nav.exec" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    fireEvent.click(screen.getByRole("tab", { name: "shell.assistant" }));
    expect(screen.getByRole("tab", { name: "shell.assistant" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("link", { name: "shell.newChat" })).toHaveAttribute(
      "href",
      "/apps/betty/chat?country=TH&sector=hps",
    );
    expect(screen.queryByRole("link")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("tab", { name: "shell.assistant" }), { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "shell.workspace" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "shell.workspace" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
