import { notFound, redirect } from "next/navigation";

import { BettyAccountVision } from "@/components/betty/betty-account-vision";
import { BettyArchitecture } from "@/components/betty/betty-architecture";
import { BettyInsightsToBeTested } from "@/components/betty/betty-insights-to-be-tested";
import { BettyComingSoon } from "@/components/betty/betty-coming-soon";
import { BettyInternal } from "@/components/betty/betty-internal";
import { BettyReadiness } from "@/components/betty/betty-readiness";
import { BettyFutureAction } from "@/components/betty/betty-future-action";
import { BettyPlanning } from "@/components/betty/betty-planning";
import { BettyMarket } from "@/components/betty/betty-market";
import { BettySynthesis } from "@/components/betty/betty-synthesis";
import { defaultLocale, type Locale } from "@/lib/locales";
import { loadHeldCopy } from "@/lib/betty/account-vision-held-copy";
import { enforceBetty } from "@/lib/betty-enforce";
import { loadAccountVisionRows } from "@/lib/betty/account-vision-rows";
import { BETTY_APP_ROUTES, BETTY_HIDDEN_MODULES, isBettyModuleId } from "@/lib/betty/modules";

export default async function BettyModulePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale; module: string }>;
  searchParams: Promise<{ deck?: string | string[] }>;
}) {
  const gate = await enforceBetty();
  if (gate) return gate;
  const { locale, module } = await params;
  // The Executive module lives at /betty; every other built-in module gets its own page as it lands.
  if (module === "exec" || !isBettyModuleId(module) || BETTY_HIDDEN_MODULES.has(module)) notFound();
  // Modules that open an app route outside /betty forward there (none today: settings is a native page).
  const appPath = BETTY_APP_ROUTES[module];
  if (appPath) redirect(locale === defaultLocale ? appPath : `/${locale}${appPath}`);
  if (module === "readiness" || module === "skills-gap" || module === "reskilling")
    return <BettyReadiness moduleId={module} />;
  if (module === "market" || module === "pipeline" || module === "clients" || module === "ddss-sea")
    return <BettyMarket moduleId={module} />;
  if (module === "automation" || module === "scenario" || module === "jtbd")
    return <BettyPlanning moduleId={module} />;
  if (module === "into-the-future" || module === "action")
    return <BettyFutureAction moduleId={module} />;
  if (module === "synthesis") return <BettySynthesis />;
  if (module === "internal") return <BettyInternal />;
  if (module === "account-vision") {
    const { deck } = await searchParams;
    return (
      <BettyAccountVision
        deck={deck === "singapore" ? "singapore" : "asia-oceania"}
        rows={loadAccountVisionRows()}
        heldCopy={loadHeldCopy()}
      />
    );
  }
  if (module === "insights-to-be-tested")
    return <BettyInsightsToBeTested heldCopy={loadHeldCopy()} />;
  if (module === "architecture") return <BettyArchitecture />;
  return <BettyComingSoon moduleId={module} />;
}
