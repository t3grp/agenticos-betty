import { BettyExecutive } from "@/components/betty/betty-executive";
import { bettyModuleView } from "@/components/betty/betty-withheld";
import { enforceBetty } from "@/lib/betty-enforce";

/** Source `/executive-insights` renders the m1 summary, so this page is the summary tab. */
export default async function BettyExecutiveInsightsPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return bettyModuleView("exec", <BettyExecutive initialTab="summary" />);
}
