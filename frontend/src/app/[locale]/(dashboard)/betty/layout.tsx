import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";

import "./betty.css";
import { BettyAccessGate } from "@/components/betty/betty-access-gate";
import { BettyShell } from "@/components/betty/betty-shell";
import { enforceBetty } from "@/lib/betty-enforce";
import { isBettyResearchEnabled } from "@/lib/betty/research-feature";
import { getGatedMessages } from "@/lib/client-messages";

// A search engine has no business with these pages, and sign-up is open, so a
// crawler can hold an account. `X-Robots-Tag` says the same in `next.config.ts`.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function BettyLayout({ children }: { children: ReactNode }) {
  // The `betty` text is put into the page only after the server has asked the
  // backend whether this caller can read the Betty data (#205).
  const renew = await enforceBetty();
  if (renew) return renew;
  const messages = await getGatedMessages();
  const researchEnabled = isBettyResearchEnabled();
  return (
    <NextIntlClientProvider messages={messages}>
      <BettyAccessGate>
        <BettyShell researchEnabled={researchEnabled}>{children}</BettyShell>
      </BettyAccessGate>
    </NextIntlClientProvider>
  );
}
