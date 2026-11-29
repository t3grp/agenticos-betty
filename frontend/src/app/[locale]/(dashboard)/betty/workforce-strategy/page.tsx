import { redirect } from "next/navigation";

import { defaultLocale, type Locale } from "@/lib/locales";
import { enforceBetty } from "@/lib/betty-enforce";
import { workforceStrategyTarget } from "@/lib/betty/workforce-strategy";

export default async function BettyWorkforceStrategyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const gate = await enforceBetty();
  if (gate) return gate;
  const { locale } = await params;
  const { tab } = await searchParams;
  const target = workforceStrategyTarget(tab);
  redirect(locale === defaultLocale ? target : `/${locale}${target}`);
}
