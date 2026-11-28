import Link from "next/link";
import { redirect } from "next/navigation";
import { initialProfile, partnerId } from "@/lib/commercial/contracts";
import { demoPartnerPrefill } from "@/lib/commercial/demo-scenarios";
import { FlaskConical } from "lucide-react";
import { MockPartnerDataProvider } from "@/lib/commercial/partners";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { requireOwner } from "@/lib/supabase/session";
import { DeliveryHistory } from "@/components/delivery-history";
import { ProfileForm } from "@/components/profile-form";

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ parceiro?: string }> }) {
  const { client, user } = await requireOwner();
  if (await getCommercialContext(client, user.id)) redirect("/painel");

  const id = (await searchParams).parceiro;
  const parsedId = partnerId.safeParse(id);
  const partner = parsedId.success ? await new MockPartnerDataProvider(client).getPartnerProfile(parsedId.data) : undefined;
  if (id !== undefined && !partner) return <main className="shell workspace">
    <section className="panel space-y-4">
      <h1 className="text-xl font-semibold">Cenário não encontrado</h1>
      <Link href="/onboarding/parceiros" className="button-primary">Voltar ao catálogo</Link>
    </section>
  </main>;

  return <main className="shell workspace max-w-4xl!">
    <div className="page-heading">
      <p className="eyebrow">{partner ? "Origem: catálogo sintético" : "Origem: informações declaradas"}</p>
      <h1>{partner ? "Revise os dados importados" : "Preencha o perfil do parceiro"}</h1>
      <p>{partner ? "Os campos iniciais vieram do catálogo e do cenário comercial sintético. Todos podem ser editados. Revise, responda o que estiver em branco e confirme antes de salvar a sua cópia." : "Simule um parceiro sem dados suficientes no catálogo. Informe nome e categoria e escolha a resposta que melhor descreve o que você sabe nos demais campos obrigatórios."}</p>
    </div>
    <div className="space-y-5">
      {partner && <p className="callout text-sm" data-tone="warning" data-demo-notice>
        <FlaskConical size={16} aria-hidden /><span>Dados simulados para demonstração. Campos que o cenário não define, como o tíquete médio no salão e as dificuldades, ficam em branco para você responder.</span>
      </p>}
      <ProfileForm key={partner?.id ?? "manual"} initial={partner ? demoPartnerPrefill(partner) : initialProfile()}
        journey={partner ? { mode: "partner", partnerId: partner.id, scenarioVersion: partner.scenario_version } : { mode: "manual" }} />
      {partner && <DeliveryHistory partner={partner} />}
    </div>
  </main>;
}
