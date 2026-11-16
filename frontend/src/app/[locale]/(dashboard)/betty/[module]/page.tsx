import { notFound } from "next/navigation";

import { BettyComingSoon } from "@/components/betty/betty-coming-soon";
import { BettyReadiness } from "@/components/betty/betty-readiness";
import { isBettyModuleId } from "@/lib/betty/modules";

export default async function BettyModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  // The Executive module lives at /betty; every other built-in module gets its own page as it lands.
  if (module === "exec" || !isBettyModuleId(module)) notFound();
  if (module === "readiness" || module === "skills-gap" || module === "reskilling")
    return <BettyReadiness moduleId={module} />;
  return <BettyComingSoon moduleId={module} />;
}
