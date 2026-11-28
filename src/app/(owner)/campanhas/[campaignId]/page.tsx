import { notFound, redirect } from "next/navigation";
import { CampaignReviewScreen } from "@/components/campaign-review-screen";
import { reviewContext, toReviewView } from "@/lib/campaign-ui/review-adapter";
import { isUuidParam } from "@/lib/campaign-ui/routes";
import { getCampaign } from "@/lib/campaigns/service";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { requireOwner } from "@/lib/supabase/session";
import { approveAndActivateCampaign, endCampaign, saveCampaignDraft } from "../actions";

export const metadata = { title: "Revisar campanha" };

export default async function CampaignReviewPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  if (!isUuidParam(campaignId)) notFound();
  const { client, user } = await requireOwner();
  if (!await getCommercialContext(client, user.id)) redirect("/onboarding");
  // Propriedade verificada no servidor (sessão + restaurante + RLS); ausente ou alheia → 404.
  // Falhas de leitura lançam erro de categoria fixa e caem em campanhas/error.tsx.
  const campaign = await getCampaign(campaignId);
  if (!campaign) notFound();
  return <CampaignReviewScreen campaignId={campaign.id} result={{ state: "ready", data: toReviewView(campaign) }}
    connection={{ context: reviewContext(campaign), actions: { save: saveCampaignDraft, approve: approveAndActivateCampaign, end: endCampaign } }} />;
}
