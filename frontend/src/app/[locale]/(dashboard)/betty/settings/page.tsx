import { BettySettings } from "@/components/betty/betty-settings";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettySettingsPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettySettings />;
}
