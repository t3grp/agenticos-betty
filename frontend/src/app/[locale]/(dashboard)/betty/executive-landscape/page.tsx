import { BettyLandscape } from "@/components/betty/betty-landscape";
import { bettyModuleView } from "@/components/betty/betty-withheld";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyExecutiveLandscapePage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return bettyModuleView("landscape", <BettyLandscape />);
}
