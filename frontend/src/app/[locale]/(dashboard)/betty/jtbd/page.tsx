import { BettyJtbd } from "@/components/betty/betty-jtbd";
import { bettyModuleView } from "@/components/betty/betty-withheld";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyJtbdPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return bettyModuleView("jtbd", <BettyJtbd />);
}
