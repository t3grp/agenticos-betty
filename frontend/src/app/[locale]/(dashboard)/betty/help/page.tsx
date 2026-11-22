import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { BettyHelp } from "@/components/betty/betty-help";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("betty.help");
  return {
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
  };
}

export default function BettyHelpPage() {
  return <BettyHelp />;
}
