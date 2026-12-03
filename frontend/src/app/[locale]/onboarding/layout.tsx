import { NextIntlClientProvider } from "next-intl";

import { getAppMessages } from "@/lib/client-messages";

/** Onboarding reads the console's namespaces, which the root layout no longer sends (#205). */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const messages = await getAppMessages();
  return <NextIntlClientProvider messages={messages}>{children}</NextIntlClientProvider>;
}
