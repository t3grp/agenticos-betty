import { BettyAutomation } from "@/components/betty/betty-automation";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyAutomationPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyAutomation />;
}
