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
    ["skills-gap", "skillsGap"],
    ["reskilling", "reskilling"],
    ["pipeline", "pipeline"],
    ["clients", "clients"],
    ["ddss-sea", "ddssSea"],
    ["account-vision", "accountVision"],
    ["insights-to-be-tested", "insights"],
    ["action", "action"],
    ["synthesis", "synthesis"],
    ["internal", "internal"],
  ])("marks its own rail destination on /betty/%s", (id, key) => {
    route.pathname = `/betty/${id}`;
    render(<BettyModuleNav />);
    expect(screen.getByRole("link", { name: `shell.nav.${key}` })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });
  it("marks the data-flow entry current on /betty/data-flow", () => {
    route.pathname = "/betty/data-flow";
    render(<BettyModuleNav />);
    expect(screen.getByRole("link", { name: "shell.nav.dataFlow" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });
  it("lists every built module in rail order and preserves URL scope", () => {
    render(<BettyModuleNav />);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/apps/betty/architecture?country=TH&sector=hps",
      "/apps/betty/data-flow?country=TH&sector=hps",
      "/apps/betty/internal?country=TH&sector=hps",
      "/apps/betty/insights-to-be-tested?country=TH&sector=hps",
      "/apps/betty/synthesis?country=TH&sector=hps",
      "/apps/betty?country=TH&sector=hps",
      "/apps/betty/landscape?country=TH&sector=hps",
      "/apps/betty/readiness?country=TH&sector=hps",
      "/apps/betty/skills-gap?country=TH&sector=hps",
      "/apps/betty/reskilling?country=TH&sector=hps",
      "/apps/betty/market?country=TH&sector=hps",
      "/apps/betty/pipeline?country=TH&sector=hps",
      "/apps/betty/clients?country=TH&sector=hps",
      "/apps/betty/ddss-sea?country=TH&sector=hps",
      "/apps/betty/account-vision?country=TH&sector=hps",
      "/apps/betty/automation?country=TH&sector=hps",
      "/apps/betty/scenario?country=TH&sector=hps",
      "/apps/betty/action?country=TH&sector=hps",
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
      "shell.nav.dataFlow",
      "shell.nav.internal",
      "shell.nav.canvas",
      "shell.nav.insights",
      "shell.nav.monthly",
      "shell.nav.synthesis",
      "shell.nav.exec",
      "shell.nav.landscape",
      "shell.nav.readiness",
      "shell.nav.skillsGap",
      "shell.nav.reskilling",
      "shell.nav.market",
      "shell.nav.pipeline",
      "shell.nav.clients",
      "shell.nav.ddssSea",
      "shell.nav.accountVision",
      "shell.nav.planning",
      "shell.nav.scenario",
      "shell.nav.action",
      "shell.nav.phase3",
      "shell.nav.jobs",
      "shell.nav.future",
    ]);
  });
  it("disables unavailable source entries without Soon pills or working links", () => {
    render(<BettyModuleNav />);
    for (const key of ["canvas", "monthly"]) {
      expect(screen.getByRole("button", { name: `shell.nav.${key}` })).toBeDisabled();
    }
    // Insights is built (#361): an enabled link to its module, not a disabled entry.
    expect(screen.getByRole("link", { name: "shell.nav.insights" })).toHaveAttribute(
      "href",
      "/apps/betty/insights-to-be-tested?country=TH&sector=hps",
    );
    expect(screen.getByRole("link", { name: "shell.nav.about" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "shell.nav.future" })).toBeEnabled();
    expect(screen.queryByText("soon")).not.toBeInTheDocument();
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
