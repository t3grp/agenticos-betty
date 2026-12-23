import { BettyReadiness } from "@/components/betty/betty-readiness";
import { bettyModuleView } from "@/components/betty/betty-withheld";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyReadinessPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return bettyModuleView("readiness", <BettyReadiness />);
}
