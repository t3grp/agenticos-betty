import { BettyMarket } from "@/components/betty/betty-market";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyMarketPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyMarket moduleId="market" showDepth />;
}
