import { notFound } from "next/navigation";

import { BettyAccountVision } from "@/components/betty/betty-account-vision";
import { BettyComingSoon } from "@/components/betty/betty-coming-soon";
import { BettyInternal } from "@/components/betty/betty-internal";
import { BettyReadiness } from "@/components/betty/betty-readiness";
import { BettyFutureAction } from "@/components/betty/betty-future-action";
import { BettyPlanning } from "@/components/betty/betty-planning";
import { BettyMarket } from "@/components/betty/betty-market";
import { BettySynthesis } from "@/components/betty/betty-synthesis";
import { isBettyModuleId } from "@/lib/betty/modules";

export default async function BettyModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  // The Executive module lives at /betty; every other built-in module gets its own page as it lands.
  if (module === "exec" || !isBettyModuleId(module)) notFound();
  if (module === "readiness" || module === "skills-gap" || module === "reskilling")
    return <BettyReadiness moduleId={module} />;
  if (module === "market" || module === "pipeline" || module === "clients" || module === "ddss-sea")
    return <BettyMarket moduleId={module} />;
  if (module === "automation" || module === "scenario" || module === "jtbd")
    return <BettyPlanning moduleId={module} />;
  if (module === "into-the-future" || module === "action")
    return <BettyFutureAction moduleId={module} />;
  if (module === "account-vision") return <BettyAccountVision />;
  if (module === "synthesis") return <BettySynthesis />;
  if (module === "internal") return <BettyInternal />;
  return <BettyComingSoon moduleId={module} />;
}
