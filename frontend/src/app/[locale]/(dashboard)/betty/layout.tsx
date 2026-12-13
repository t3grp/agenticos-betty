import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./betty.css";
import { BettyAccessGate } from "@/components/betty/betty-access-gate";
import { BettyShell } from "@/components/betty/betty-shell";
import { enforceBetty } from "@/lib/betty-enforce";
import { getGatedMessages } from "@/lib/client-messages";

// A search engine has no business with these pages, and sign-up is open, so a
// crawler can hold an account. `X-Robots-Tag` says the same in `next.config.ts`.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function BettyLayout({ children }: { children: ReactNode }) {
  // The server gate runs before the page renders; private copy loads from its
  // authenticated no-store route after the browser mounts.
  const renew = await enforceBetty();
  if (renew) return renew;
  // The access check is repeated at the message boundary; this returns placeholders only.
  await getGatedMessages();
  return (
    <BettyAccessGate>
      <BettyShell>{children}</BettyShell>
    </BettyAccessGate>
  );
}
