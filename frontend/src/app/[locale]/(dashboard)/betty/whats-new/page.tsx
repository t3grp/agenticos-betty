import type { Metadata } from "next";

import { BettyWhatsNew } from "@/components/betty/betty-whats-new";
import { loadHeldCopy } from "@/lib/betty/account-vision-held-copy";
import { enforceBetty } from "@/lib/betty-enforce";
import { getBettyTranslator } from "@/lib/betty/server-translations";
import updates from "@/lib/betty/whats-new.json";

export async function generateMetadata(): Promise<Metadata> {
  if (await enforceBetty()) return {};
  const t = await getBettyTranslator("betty.whatsNew");
  return {
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
  };
}

// The held sentences depend on a server flag read per request, so the page is never prerendered.
export const dynamic = "force-dynamic";

export default async function BettyWhatsNewPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyWhatsNew updates={updates} heldCopy={loadHeldCopy()} />;
}
