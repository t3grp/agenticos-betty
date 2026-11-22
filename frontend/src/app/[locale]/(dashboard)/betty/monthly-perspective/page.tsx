import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { BettyMonthlyPerspective } from "@/components/betty/betty-monthly-perspective";
import { loadHeldCopy } from "@/lib/betty/account-vision-held-copy";

import classes from "./monthly-perspective.module.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("betty.monthlyPerspective");
  return {
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
  };
}

// The held sentences depend on a server flag read per request, so the page is never prerendered.
export const dynamic = "force-dynamic";

export default function BettyMonthlyPerspectivePage() {
  return <BettyMonthlyPerspective classes={classes} heldCopy={loadHeldCopy()} />;
}
