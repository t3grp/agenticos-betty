import { BettyChat } from "@/components/betty/betty-chat";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyChatPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyChat />;
}
