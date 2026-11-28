import { notFound, redirect } from "next/navigation";
import { CampaignDisclosureScreen } from "@/components/campaign-disclosure-screen";
import { buildVersionInput, reviewContext, toDisclosureView } from "@/lib/campaign-ui/review-adapter";
import { isUuidParam } from "@/lib/campaign-ui/routes";
import { campaignPublicUrl } from "@/lib/campaigns/public";
import { getCampaign } from "@/lib/campaigns/service";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { requireOwner } from "@/lib/supabase/session";
import { confirmInStoreDisclosure } from "../../actions";

export const metadata = { title: "Divulgação da campanha" };

/** URL pública absoluta gerada no servidor a partir de APP_URL; sem configuração válida, não há QR. */
function publicUrlFor(slug: string): string | null {
  try {
    return campaignPublicUrl(slug);
  } catch {
    return null;
  }
}

export default async function CampaignDisclosurePage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  if (!isUuidParam(campaignId)) notFound();
  const { client, user } = await requireOwner();
  if (!await getCommercialContext(client, user.id)) redirect("/onboarding");
  const campaign = await getCampaign(campaignId);
  if (!campaign) notFound();
  const view = toDisclosureView(campaign, campaign.status === "LIVE" ? publicUrlFor(campaign.slug) : null);
  return <CampaignDisclosureScreen campaignId={campaign.id} result={{ state: "ready", data: view }}
    connection={{ input: buildVersionInput(reviewContext(campaign)), action: confirmInStoreDisclosure }} />;
}
