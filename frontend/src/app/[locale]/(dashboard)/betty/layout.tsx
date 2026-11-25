import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";

import "./betty.css";
import { BettyAccessGate } from "@/components/betty/betty-access-gate";
import { BettyShell } from "@/components/betty/betty-shell";
import { getGatedMessages } from "@/lib/client-messages";

export default async function BettyLayout({ children }: { children: ReactNode }) {
  // Not yet behind a check (#205): the session and `tables:view` test that decides
  // who gets the gated namespaces has to run here on the server, before this line.
  // Until it does, a signed-out visitor to /betty still receives them.
  const messages = await getGatedMessages();
  return (
    <NextIntlClientProvider messages={messages}>
      <BettyAccessGate>
        <BettyShell>{children}</BettyShell>
      </BettyAccessGate>
    </NextIntlClientProvider>
  );
}
