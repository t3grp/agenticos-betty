import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { BettyMonthlyPerspective } from "@/components/betty/betty-monthly-perspective";

import classes from "./monthly-perspective.module.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("betty.monthlyPerspective");
  return {
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
  };
}

export default function BettyMonthlyPerspectivePage() {
  return <BettyMonthlyPerspective classes={classes} />;
}
