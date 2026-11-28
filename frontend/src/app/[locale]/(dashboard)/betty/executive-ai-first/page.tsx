import { BettyExecutive } from "@/components/betty/betty-executive";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyExecutiveAiFirstPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyExecutive initialTab="ai-first" />;
}
