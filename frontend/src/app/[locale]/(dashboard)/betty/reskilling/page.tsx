import { BettyReskilling } from "@/components/betty/betty-reskilling";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyReskillingPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyReskilling />;
}
