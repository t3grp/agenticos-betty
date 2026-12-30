import { BettyForesightDemo } from "@/components/betty/betty-foresight-demo";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyForesightDemoPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyForesightDemo />;
}
