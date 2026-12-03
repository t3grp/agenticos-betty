import { BettyDdssSea } from "@/components/betty/betty-ddss-sea";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyDdssSeaPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyDdssSea />;
}
