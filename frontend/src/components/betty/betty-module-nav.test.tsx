import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BETTY_BUILT_MODULES, BETTY_MODULE_IDS } from "@/lib/betty/modules";

import { BettyModuleNav } from "./betty-module-nav";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("country=TH&sector=hps"),
}));

vi.mock("@/lib/locale-navigation", async () => {
  const React = await import("react");
  return {
    usePathname: () => "/betty",
    Link: ({ href, ...rest }: { href: string } & Record<string, unknown>) =>
      React.createElement("a", { href, ...rest }),
  };
});

describe("BettyModuleNav", () => {
  it("lists every module from the route table, in order", () => {
    render(<BettyModuleNav />);
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toHaveLength(BETTY_MODULE_IDS.length);
    const expected = BETTY_MODULE_IDS.map((id) =>
      id === "exec" ? "/betty?country=TH&sector=hps" : `/betty/${id}?country=TH&sector=hps`,
    );
    expect(hrefs).toEqual(expected);
  });

  it("marks only the unbuilt modules as soon", () => {
    render(<BettyModuleNav />);
    expect(screen.getAllByText("soon")).toHaveLength(
      BETTY_MODULE_IDS.length - BETTY_BUILT_MODULES.size,
    );
  });

  it("marks the current module with aria-current", () => {
    render(<BettyModuleNav />);
    const current = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.map((link) => link.getAttribute("href"))).toEqual([
      "/betty?country=TH&sector=hps",
    ]);
  });
});
