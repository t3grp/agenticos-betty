import { BettyLandscape } from "@/components/betty/betty-landscape";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyLandscapePage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyLandscape />;
}
