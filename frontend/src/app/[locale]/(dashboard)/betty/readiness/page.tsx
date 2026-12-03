import { BettyReadiness } from "@/components/betty/betty-readiness";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyReadinessPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyReadiness moduleId="readiness" />;
}
