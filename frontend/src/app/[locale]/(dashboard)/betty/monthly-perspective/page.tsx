import type { Metadata } from "next";

import { BettyMonthlyPerspective } from "@/components/betty/betty-monthly-perspective";
import { loadHeldCopy } from "@/lib/betty/account-vision-held-copy";
import { enforceBetty } from "@/lib/betty-enforce";
import { getBettyTranslator } from "@/lib/betty/server-translations";

import classes from "./monthly-perspective.module.css";

export async function generateMetadata(): Promise<Metadata> {
  if (await enforceBetty()) return {};
  const t = await getBettyTranslator("betty.monthlyPerspective");
  return {
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
  };
}

// The held sentences depend on a server flag read per request, so the page is never prerendered.
export const dynamic = "force-dynamic";

export default async function BettyMonthlyPerspectivePage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyMonthlyPerspective classes={classes} heldCopy={loadHeldCopy()} />;
}
