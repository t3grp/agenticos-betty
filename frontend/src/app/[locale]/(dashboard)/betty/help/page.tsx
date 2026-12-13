import type { Metadata } from "next";

import { BettyHelp } from "@/components/betty/betty-help";
import { enforceBetty } from "@/lib/betty-enforce";
import { getBettyTranslator } from "@/lib/betty/server-translations";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  if (await enforceBetty()) return {};
  const t = await getBettyTranslator("betty.help");
  return {
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
  };
}

export default async function BettyHelpPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyHelp />;
}
