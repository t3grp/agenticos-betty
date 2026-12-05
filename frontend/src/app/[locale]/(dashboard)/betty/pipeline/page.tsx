import { BettyPipeline } from "@/components/betty/betty-pipeline";
import { enforceBetty } from "@/lib/betty-enforce";

export default async function BettyPipelinePage() {
  const gate = await enforceBetty();
  if (gate) return gate;
  return <BettyPipeline />;
}
