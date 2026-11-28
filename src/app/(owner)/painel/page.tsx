import Link from "next/link";
import { ArrowRight, CheckCircle2, Megaphone, Sparkles, Store } from "lucide-react";
import { redirect } from "next/navigation";
import { CampaignIndicatorsSection } from "@/components/campaign-indicators-section";
import { DeliveryHistory } from "@/components/delivery-history";
import { toIndicatorsResult, type IndicatorsResult } from "@/lib/campaign-ui/indicators-adapter";
import { getCampaignIndicators } from "@/lib/campaigns/service";
import { formatCents, statusLabel } from "@/lib/commercial/format";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { requireOwner } from "@/lib/supabase/session";

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ salvo?: string }> }) {
  const { client, user } = await requireOwner();
  const context = await getCommercialContext(client, user.id);
  if (!context) redirect("/onboarding");
  const { profile, imported } = context;
  const indicators = await readIndicators();

  return <main className="shell workspace space-y-5">
    <div className="page-heading page-heading-row">
      <div>
        <p className="eyebrow">Painel do restaurante</p>
        <h1>Visão geral</h1>
        <p>{profile.name} · {profile.category} · {imported ? "Integração simulada" : "Cadastro manual"}</p>
      </div>
      <nav className="page-actions" aria-label="Atalhos">
        <Link href="/inteligencia-comercial" className="button-primary"><Sparkles size={17} aria-hidden /> Inteligência comercial</Link>
        <Link href="/campanhas" className="button-secondary"><Megaphone size={17} aria-hidden /> Campanhas</Link>
      </nav>
    </div>
    {(await searchParams).salvo === "1" && <p className="success-notice" role="status">Perfil salvo com sucesso.</p>}
    <CampaignIndicatorsSection result={indicators} />
    <section className="panel space-y-5" aria-labelledby="profile-summary">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-title" id="profile-summary"><span className="section-icon"><Store size={18} aria-hidden /></span>Perfil comercial</h2>
        <span className="success-notice"><CheckCircle2 size={16} aria-hidden /> Cadastro concluído</span>
      </div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="metric"><dt>Participação declarada no Comer Fora</dt><dd>{statusLabel[profile.comer_fora]}</dd></div>
        <div className="metric"><dt>Operação presencial</dt><dd>{statusLabel[profile.dine_in]}</dd></div>
        <div className="metric"><dt>Orçamento disponível</dt><dd>{context.responses.budget === "UNDEFINED" ? "Ainda não definido" : formatCents(profile.budget_cents)}</dd></div>
        <div className="metric"><dt>Tíquete de delivery</dt><dd>{formatCents(profile.delivery_ticket_cents)}</dd></div>
      </dl>
      <p className="muted text-sm">A participação é declarada pelo proprietário e não foi verificada pelo iFood.</p>
      <p className="muted"><strong>Objetivo comercial:</strong> {profile.goal || "Não informado"}</p>
      {context.responses.promotionalPreferences === "UNCONFIRMED" && <p className="notice">Confirme suas preferências promocionais em Meu restaurante.</p>}
      <Link href="/meu-restaurante" className="button-secondary">Editar perfil <ArrowRight size={17} aria-hidden /></Link>
    </section>
    {imported ? <DeliveryHistory partner={imported} /> : <section className="panel">
      <h2 className="section-title">Histórico comercial</h2>
      <p className="muted mt-2">Este perfil foi cadastrado manualmente. Nenhum histórico comercial foi importado.</p>
    </section>}
  </main>;
}

/** Falha dos indicadores não derruba a visão geral nem aparece como zero. */
async function readIndicators(): Promise<IndicatorsResult> {
  try {
    return toIndicatorsResult(await getCampaignIndicators());
  } catch {
    return { state: "unavailable" };
  }
}
