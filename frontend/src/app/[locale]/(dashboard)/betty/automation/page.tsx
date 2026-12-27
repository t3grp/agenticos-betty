import { BettyAutomation } from "@/components/betty/betty-automation";
import { bettyModuleView } from "@/components/betty/betty-withheld";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyAutomationPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return bettyModuleView("automation", <BettyAutomation />);
}
