import { BettyIntoTheFuture } from "@/components/betty/betty-into-the-future";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyIntoTheFuturePage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyIntoTheFuture />;
}
