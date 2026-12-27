import { BettyAction } from "@/components/betty/betty-action";
import { bettyModuleView } from "@/components/betty/betty-withheld";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyActionPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return bettyModuleView("action", <BettyAction />);
}
