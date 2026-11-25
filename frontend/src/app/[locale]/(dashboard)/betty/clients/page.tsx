import { BettyClients } from "@/components/betty/betty-clients";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyClientsPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyClients />;
}
