import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicCampaignScreen } from "@/components/public-campaign-screen";
import { isUuidParam } from "@/lib/campaign-ui/routes";
import { getPublicCampaign } from "@/lib/campaigns/public";
import { recordPublicEvent } from "./actions";

export const metadata: Metadata = { title: "Campanha", robots: { index: false, follow: false } };

export default async function PublicCampaignPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // O slug é um UUID aleatório (default gen_random_uuid()::text); o backend repete a validação.
  if (!isUuidParam(slug)) notFound();
  // Somente campanha ativada, aprovada na versão exata e com perfil ainda elegível; demais casos → 404 neutro.
  // Falha de leitura lança PUBLIC_READ_FAILED e cai em c/[slug]/error.tsx.
  const campaign = await getPublicCampaign(slug);
  if (!campaign) notFound();
  return <PublicCampaignScreen result={{ state: "ready", data: campaign }} events={{ slug, record: recordPublicEvent }} />;
}
