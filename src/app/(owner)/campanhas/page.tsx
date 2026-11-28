import { redirect } from "next/navigation";
import { CampaignsScreen } from "@/components/campaigns-screen";
import { listCampaigns } from "@/lib/campaigns/service";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { requireOwner } from "@/lib/supabase/session";

export const metadata = { title: "Campanhas" };

export default async function CampaignsPage() {
  const { client, user } = await requireOwner();
  if (!await getCommercialContext(client, user.id)) redirect("/onboarding");
  // Somente campanhas do restaurante da sessão; falha de leitura cai em campanhas/error.tsx.
  const campaigns = await listCampaigns();
  return <CampaignsScreen result={{ state: "ready", data: campaigns }} />;
}
