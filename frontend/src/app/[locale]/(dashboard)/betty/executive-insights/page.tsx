import { BettyExecutive } from "@/components/betty/betty-executive";

/** Source `/executive-insights` renders the m1 summary, so this page is the summary tab. */
export default function BettyExecutiveInsightsPage() {
  return <BettyExecutive initialTab="summary" />;
}
