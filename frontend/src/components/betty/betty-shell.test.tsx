import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BettyShell } from "./betty-shell";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("country=SG&sector=all"),
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock("@/lib/locale-navigation", async () => {
  const React = await import("react");
  return {
    usePathname: () => "/betty",
    useRouter: () => ({ replace: vi.fn() }),
    Link: ({ href, ...rest }: { href: string } & Record<string, unknown>) =>
      React.createElement("a", { href, ...rest }),
  };
});

describe("BettyShell", () => {
  it("frames the page with the section label, module nav and scope filters", () => {
    render(
      <BettyShell>
        <p>page body</p>
      </BettyShell>,
    );
    expect(screen.getByText("sectionLabel")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "moduleNavLabel" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "scope.groupLabel" })).toBeInTheDocument();
    expect(screen.getByText("page body")).toBeInTheDocument();
  });
});
