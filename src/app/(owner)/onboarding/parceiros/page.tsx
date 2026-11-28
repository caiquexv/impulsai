import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/supabase/session";
import { MockPartnerDataProvider } from "@/lib/commercial/partners";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { PartnerList } from "@/components/partner-list";

export default async function PartnersPage() {
  const { client, user } = await requireOwner();
  if (await getCommercialContext(client, user.id)) redirect("/painel");
  const partners = await new MockPartnerDataProvider(client).listPartners();
  return <main className="shell workspace">
    <div className="page-heading">
      <p className="eyebrow">Integração simulada</p>
      <h1>Selecione um restaurante fictício</h1>
      <p>Escolha um cenário para revisar os dados comerciais. Sua cópia será privada.</p>
    </div>
    <PartnerList partners={partners} />
  </main>;
}
