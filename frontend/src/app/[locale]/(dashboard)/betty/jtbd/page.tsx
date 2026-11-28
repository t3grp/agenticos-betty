import { BettyJtbd } from "@/components/betty/betty-jtbd";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyJtbdPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyJtbd />;
}
