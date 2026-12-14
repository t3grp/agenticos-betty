import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BettyComingSoon } from "./betty-coming-soon";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

vi.mock("@/lib/locale-navigation", async () => {
  const React = await import("react");
  return {
    usePathname: () => "/betty",
    Link: ({ href, ...rest }: { href: string } & Record<string, unknown>) =>
      React.createElement("a", { href, ...rest }),
  };
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("country=ID&sector=big"),
}));

describe("BettyComingSoon", () => {
  it("names the module and links back to the Betty home with the scope", () => {
    render(<BettyComingSoon moduleId="architecture" />);
    expect(screen.getByRole("heading", { level: 1, name: "comingSoon.title" })).toBeInTheDocument();
    expect(screen.getByText("modules.architecture.description")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "comingSoon.back" })).toHaveAttribute(
      "href",
      "/apps/betty?country=ID&sector=big",
    );
  });
});
