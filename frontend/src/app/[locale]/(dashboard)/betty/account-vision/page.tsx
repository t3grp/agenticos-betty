import { BettyAccountVision } from "@/components/betty/betty-account-vision";
import { loadHeldCopy } from "@/lib/betty/account-vision-held-copy";
import { loadAccountVisionRows } from "@/lib/betty/account-vision-rows";
import { enforceBetty } from "@/lib/betty-enforce";

// The held names depend on a server flag read per request, so the page is never prerendered.
export const dynamic = "force-dynamic";

export default async function BettyAccountVisionPage({
  searchParams,
}: {
  searchParams: Promise<{ deck?: string | string[] }>;
}) {
  const gate = await enforceBetty();
  if (gate) return gate;
  const { deck } = await searchParams;
  return (
    <BettyAccountVision
      deck={deck === "singapore" ? "singapore" : "asia-oceania"}
      rows={loadAccountVisionRows()}
      heldCopy={loadHeldCopy()}
    />
  );
}
