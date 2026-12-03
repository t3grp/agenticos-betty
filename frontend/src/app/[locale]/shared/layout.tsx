import { NextIntlClientProvider } from "next-intl";

import { getPublicRouteMessages } from "@/lib/client-messages";

/** Public, so it is sent what it reads and nothing else (#205). */
export default async function PublicRouteLayout({ children }: { children: React.ReactNode }) {
  const messages = await getPublicRouteMessages("shared");
  return <NextIntlClientProvider messages={messages}>{children}</NextIntlClientProvider>;
}
