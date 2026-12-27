import { BettyPhase3 } from "@/components/betty/betty-phase3";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyPhase3Page() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyPhase3 />;
}
