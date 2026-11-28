import { PublicCampaignCtas } from "@/components/public-campaign-ctas";
import { PublicCampaignView } from "@/components/public-campaign-view";
import type { PublicAvailability } from "@/lib/campaign-ui/view-models";
import { syntheticPublicCampaign } from "../_fixtures";

const states: PublicAvailability[] = ["LIVE", "NOT_STARTED", "EXPIRED", "ENDED"];

export default async function PublicPreviewPage({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  const requested = (await searchParams).estado;
  const availability = states.find((state) => state === requested) ?? "LIVE";
  return <>
    <nav aria-label="Estados da página pública" className="preview-states">
      {states.map((state) => <a key={state} href={`?estado=${state}`} aria-current={state === availability ? "page" : undefined}>{state}</a>)}
    </nav>
    <PublicCampaignView campaign={{ ...syntheticPublicCampaign, availability }} ctas={<PublicCampaignCtas />} />
  </>;
}
