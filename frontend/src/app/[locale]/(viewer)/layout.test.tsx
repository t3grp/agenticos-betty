import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { getAppMessages } from "@/lib/client-messages";

import ViewerLayout from "./layout";

const betty = vi.hoisted(() => ({ access: "denied" as string }));
vi.mock("@/lib/betty-access", () => ({ requireBetty: async () => betty.access }));
vi.mock("@/lib/client-messages", () => ({ getAppMessages: vi.fn(async () => ({})) }));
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
vi.mock("@/components/layout/active-org-guard", () => ({ ActiveOrgGuard: () => null }));
vi.mock("@/components/layout/auth-guard", () => ({
  AuthGuard: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/impersonation-banner", () => ({ ImpersonationBanner: () => null }));
vi.mock("@/components/onboarding/onboarding-tour", () => ({ OnboardingTour: () => null }));

describe("the app viewer layout", () => {
  it("mounts the app chat launcher alongside the viewer", async () => {
    render(
      await ViewerLayout({
        children: <div>App content</div>,
      }),
    );

    expect(screen.getByText("App content")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "App chat" })).toBeInTheDocument();
  });

  for (const [access, expected] of [
    ["granted", true],
    ["denied", false],
    ["signed-out", false],
    ["session-expired", false],
  ] as const) {
    it(`${expected ? "sends" : "holds back"} the walkthrough's Betty stops for a caller found ${access}`, async () => {
      betty.access = access;
      vi.mocked(getAppMessages).mockClear();
      await ViewerLayout({ children: null });
      expect(getAppMessages).toHaveBeenCalledWith({ withBettyTour: expected });
    });
  }
});
