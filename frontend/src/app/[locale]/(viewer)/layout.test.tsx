import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { getConsoleMessages } from "@/lib/client-messages";

import ViewerLayout from "./layout";

vi.mock("@/lib/client-messages", () => ({ getConsoleMessages: vi.fn(async () => ({})) }));
// The provider needs the request's locale, which only a server render has.
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl")>()),
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/assistant/viewer-assistant-widget", () => ({
  ViewerAssistantWidget: () => <button type="button">App chat</button>,
}));
vi.mock("@/components/branding/deployment-gate", () => ({
  DeploymentGate: ({ children }: { children: ReactNode }) => <>{children}</>,
  DeploymentNotices: () => null,
}));
vi.mock("@/components/layout/account-appearance", () => ({ AccountAppearance: () => null }));
vi.mock("@/components/layout/active-org-guard", () => ({ ActiveOrgGuard: () => null }));
vi.mock("@/components/layout/auth-guard", () => ({
  AuthGuard: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/impersonation-banner", () => ({ ImpersonationBanner: () => null }));
vi.mock("@/components/layout/unsaved-changes-guard", () => ({ UnsavedChangesGuard: () => null }));
vi.mock("@/components/layout/on-screen-keyboard", () => ({ OnScreenKeyboard: () => null }));
vi.mock("@/components/onboarding/onboarding-tour", () => ({ OnboardingTour: () => null }));

describe("the app viewer layout", () => {
  it("mounts the app chat launcher alongside the viewer", async () => {
    render(
      await ViewerLayout({
        children: <div>App content</div>,
      }),
    );

    expect(screen.getByText("App content")).toBeInTheDocument();
    // Less the phone shell's top inset, which `body` already pads for: a
    // full-height box there leaves the page scrollable by the inset.
    expect(screen.getByRole("main").parentElement?.className).toContain("h-app-view");
    expect(screen.getByRole("button", { name: "App chat" })).toBeInTheDocument();
  });

  it("asks for viewer copy and the server-gated walkthrough namespace", async () => {
    vi.mocked(getConsoleMessages).mockClear();
    await ViewerLayout({ children: null });
    expect(getConsoleMessages).toHaveBeenCalledWith("viewer", { withBettyTour: true });
  });
});
