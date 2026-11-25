import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { BettyHelp } from "@/components/betty/betty-help";
import { enforceBetty } from "@/lib/betty-enforce";

export async function generateMetadata(): Promise<Metadata> {
  if (await enforceBetty()) return {};
  const t = await getTranslations("betty.help");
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
