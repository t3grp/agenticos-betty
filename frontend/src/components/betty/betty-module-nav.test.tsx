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
  ])("marks the frozen parent destination on /betty/%s", (id, parent) => {
    route.pathname = `/betty/${id}`;
    render(<BettyModuleNav />);
    expect(screen.getByRole("link", { name: `shell.nav.${parent}` })).toHaveAttribute(
      "aria-current",
      "page",
    );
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
  it("keeps frozen source rail order and preserves URL scope on built destinations", () => {
    render(<BettyModuleNav />);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/betty/architecture?country=TH&sector=hps",
      "/betty/data-flow?country=TH&sector=hps",
      "/betty?country=TH&sector=hps",
      "/betty/landscape?country=TH&sector=hps",
      "/betty/readiness?country=TH&sector=hps",
      "/betty/market?country=TH&sector=hps",
      "/betty/automation?country=TH&sector=hps",
      "/betty/scenario?country=TH&sector=hps",
      "/betty/jtbd?country=TH&sector=hps",
      "/betty/into-the-future?country=TH&sector=hps",
    ]);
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
      "shell.nav.canvas",
      "shell.nav.insights",
      "shell.nav.monthly",
      "shell.nav.exec",
      "shell.nav.landscape",
      "shell.nav.readiness",
      "shell.nav.market",
      "shell.nav.planning",
      "shell.nav.scenario",
      "shell.nav.jobs",
      "shell.nav.future",
    ]);
  });
  it("disables unavailable source entries without Soon pills or working links", () => {
    render(<BettyModuleNav />);
    for (const key of ["canvas", "insights", "monthly"]) {
      expect(screen.getByRole("button", { name: `shell.nav.${key}` })).toBeDisabled();
    }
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
      "/betty/jobs-research",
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
      "/betty/chat?country=TH&sector=hps",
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
