import { notFound } from "next/navigation";

import { BettyJobsResearch } from "@/components/betty/betty-jobs-research";
import { enforceBetty } from "@/lib/betty-enforce";
import {
  fetchBettyJobsResearchData,
  type BettyJobsResearchData,
} from "@/lib/betty/jobs-research";

export default async function BettyJobsResearchPage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  if (process.env.BETTY_RESEARCH_WORKFLOWS_ENABLED !== "1") notFound();

  let data: BettyJobsResearchData | null = null;
  try {
    data = await fetchBettyJobsResearchData();
  } catch {
    // The client receives only the generic translated load-error state.
  }
  return <BettyJobsResearch data={data} />;
}
