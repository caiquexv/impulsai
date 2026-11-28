import { redirect } from "next/navigation";
import { Compass } from "lucide-react";
import { AnalysisControl } from "@/components/analysis-control";
import { AnalysisResult } from "@/components/analysis-result";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { formatCents, statusLabel } from "@/lib/commercial/format";
import { requireOwner } from "@/lib/supabase/session";
import { readAgentView } from "@/lib/agent/repository";
import { failureCode } from "@/lib/agent/status";

export const maxDuration = 120;

export default async function IntelligencePage() {
  const { client, user } = await requireOwner();
  const context = await getCommercialContext(client, user.id);
  if (!context) redirect("/onboarding");
  const { profile, responses } = context;
  const view = await readAgentView(client, context.id).catch(() => null);
  const latest = view?.latest;
  const running = latest?.status === "RUNNING";
  const lastError = latest?.status === "FAILED" ? failureCode.safeParse(latest.error_code).data ?? "PERSISTENCE_FAILED" : null;
  return <main className="shell workspace min-w-0 max-w-5xl! space-y-5">
    <div className="page-heading">
      <p className="eyebrow">Agente de IA</p>
      <h1>Inteligência comercial</h1>
      <p>Diagnóstico, estratégia e próximos passos para {profile.name}.</p>
    </div>
    <section className="panel space-y-4">
      <div>
        <h2 className="section-title"><span className="section-icon"><Compass size={18} aria-hidden /></span>Contexto da análise</h2>
        <p className="mt-2">{profile.goal || "Objetivo comercial a definir."}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="metric"><dt>Comer Fora declarado</dt><dd>{statusLabel[profile.comer_fora]}</dd></div>
        <div className="metric"><dt>Atendimento presencial</dt><dd>{statusLabel[profile.dine_in]}</dd></div>
        <div className="metric"><dt>Orçamento declarado</dt><dd>{responses.budget === "UNDEFINED" ? "Ainda não definido" : formatCents(profile.budget_cents)}</dd></div>
        <div className="metric"><dt>Origem</dt><dd>{context.imported ? "Catálogo sintético" : "Cadastro manual"}</dd></div>
      </dl>
      {context.imported?.history && <p className="muted text-sm">O histórico importado é sintético e se refere ao delivery.</p>}
      {view ? <AnalysisControl running={running} lastError={lastError} />
        : <p className="notice" role="alert">Não foi possível consultar as análises. Recarregue a página para tentar novamente.</p>}
    </section>
    {view && <AnalysisResult view={view} profileUpdatedAt={context.updatedAt} showResultNavigation />}
  </main>;
}
