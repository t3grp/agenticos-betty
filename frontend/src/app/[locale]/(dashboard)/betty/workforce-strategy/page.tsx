import { redirect } from "next/navigation";

import { defaultLocale, type Locale } from "@/lib/locales";
import { enforceBetty } from "@/lib/betty-enforce";
import { workforceStrategyRedirect } from "@/lib/betty/workforce-strategy";

export default async function BettyWorkforceStrategyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<{
    tab?: string | string[];
    country?: string | string[];
    sector?: string | string[];
  }>;
}) {
  const gate = await enforceBetty();
  if (gate) return gate;
  const { locale } = await params;
  const target = workforceStrategyRedirect(await searchParams);
  redirect(locale === defaultLocale ? target : `/${locale}${target}`);
}
