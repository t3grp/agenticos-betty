import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { BettyShell } from "./betty-shell";

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, logout: vi.fn() }) }));
vi.mock("@/components/layout/notification-bell", () => ({ NotificationBell: () => null }));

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
  it("opens the existing native command palette from search", () => {
    const opened = vi.fn();
    window.addEventListener("command-palette:open", opened);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BettyShell>
          <p>body</p>
        </BettyShell>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("searchbox", { name: "shell.search" }));
    expect(opened).toHaveBeenCalledOnce();
    window.removeEventListener("command-palette:open", opened);
  });
  it("frames the page with the source brand, module nav and scope filters", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BettyShell>
          <p>page body</p>
        </BettyShell>
      </QueryClientProvider>,
    );
    expect(screen.getByText("sectionLabel")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "moduleNavLabel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "scope.triggerLabel" })).toBeInTheDocument();
    expect(screen.getByText("page body")).toBeInTheDocument();
  });

  it("leaves the page's own h1 as the only level-1 heading", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BettyShell>
          <h1>page title</h1>
        </BettyShell>
      </QueryClientProvider>,
    );
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "page title" })).toBeInTheDocument();
  });

  it("toggles mobile navigation and closes it with Escape", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BettyShell>
          <p>body</p>
        </BettyShell>
      </QueryClientProvider>,
    );
    const toggle = screen.getByRole("button", { name: "shell.browse" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(screen.getByRole("navigation"), { key: "Escape" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
  });
});
