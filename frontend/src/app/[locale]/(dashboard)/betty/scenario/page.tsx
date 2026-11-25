import { BettyScenario } from "@/components/betty/betty-scenario";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyScenarioPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyScenario />;
}
