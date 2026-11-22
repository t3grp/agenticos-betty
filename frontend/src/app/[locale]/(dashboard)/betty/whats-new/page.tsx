import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { BettyWhatsNew } from "@/components/betty/betty-whats-new";
import updates from "@/lib/betty/whats-new.json";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("betty.whatsNew");
  return {
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
  };
}

export default function BettyWhatsNewPage() {
  return <BettyWhatsNew updates={updates} />;
}
