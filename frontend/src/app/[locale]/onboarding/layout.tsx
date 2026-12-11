import { NextIntlClientProvider } from "next-intl";

import { SessionRenewal } from "@/components/layout/session-renewal";
import { getConsoleMessages } from "@/lib/client-messages";

/** Onboarding reads the console's namespaces, which the root layout no longer sends (#205). */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const messages = await getConsoleMessages("onboarding");
  if (!messages) return <SessionRenewal />;
  return <NextIntlClientProvider messages={messages}>{children}</NextIntlClientProvider>;
}
