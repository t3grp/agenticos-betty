import { BettySkillsGap } from "@/components/betty/betty-skills-gap";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettySkillsGapPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettySkillsGap />;
}
