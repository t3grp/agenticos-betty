import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";

import { DiagnosticsPresence } from "@/components/layout/diagnostics-presence";
import { AccountAppearance } from "@/components/layout/account-appearance";
import { AccountLocale } from "@/components/layout/account-locale";
import { SessionRenewal } from "@/components/layout/session-renewal";
import { getConsoleMessages } from "@/lib/client-messages";

/** Pages the desktop app draws in windows of its own; nothing a search engine should list. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function DesktopLayout({ children }: { children: React.ReactNode }) {
  const messages = await getConsoleMessages("desktop");
  if (!messages) return <SessionRenewal desktop />;
  return (
    <NextIntlClientProvider messages={messages}>
      <AccountLocale />
      <AccountAppearance />
      <DiagnosticsPresence />
      {children}
    </NextIntlClientProvider>
  );
}
