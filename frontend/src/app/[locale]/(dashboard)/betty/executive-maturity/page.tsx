import { BettyExecutive } from "@/components/betty/betty-executive";
import { bettyModuleView } from "@/components/betty/betty-withheld";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyExecutiveMaturityPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return bettyModuleView("exec", <BettyExecutive initialTab="maturity" />);
}
