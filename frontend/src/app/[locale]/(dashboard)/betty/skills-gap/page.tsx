import { BettyReadiness } from "@/components/betty/betty-readiness";
import { bettyModuleView } from "@/components/betty/betty-withheld";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettySkillsGapPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return bettyModuleView("skills-gap", <BettyReadiness />);
}
