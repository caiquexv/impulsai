import Link from "next/link";
import { redirect } from "next/navigation";
import { AnalysisResult } from "@/components/analysis-result";
import { DiagnosisHistory } from "@/components/diagnosis-history";
import { readDiagnosisView } from "@/lib/agent/repository";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { requireOwner } from "@/lib/supabase/session";

export const metadata = { title: "Diagnósticos comerciais · ImpulsAÍ" };

export default async function DiagnosesPage() {
  const { client, user } = await requireOwner();
  const context = await getCommercialContext(client, user.id);
  if (!context) redirect("/onboarding");
  const { diagnoses, latest, latestUnavailable } = await readDiagnosisView(client, context.id);
  const [current, ...previous] = diagnoses ?? [];
  return <main className="shell workspace min-w-0 max-w-5xl! space-y-5">
    <div className="page-heading">
      <p className="eyebrow">Inteligência comercial</p>
      <h1>Diagnósticos comerciais</h1>
      <p>Análises e recomendações para orientar as decisões do seu restaurante.</p>
    </div>
    <p className="callout text-sm">Um diagnóstico identifica oportunidades e próximos passos. Ele não é uma campanha e não pode ser publicado diretamente.</p>
    {latestUnavailable && <p className="notice" role="status">Não foi possível verificar a tentativa mais recente agora. Os diagnósticos disponíveis continuam abaixo.</p>}
    {latest?.status === "COMPLETED" && latest.tool_summary[0]?.tool === "create_campaign_draft" && <p className="callout text-sm" role="status">
      <span>A análise mais recente gerou um rascunho de campanha. <Link href="/campanhas" className="underline font-semibold">Ir para Campanhas</Link>.</span>
    </p>}
    {latest?.status === "FAILED" && <p className="callout text-sm" data-tone="warning" role="status">
      {current
        ? "A tentativa mais recente não gerou um novo resultado. Este é o diagnóstico mais recente disponível."
        : "A tentativa mais recente não gerou um novo resultado. Você pode solicitar outra análise na página Inteligência Comercial."}
    </p>}
    {latest?.status === "RUNNING" && <p className="callout text-sm" role="status">Uma nova análise está em andamento.</p>}
    {diagnoses === null
      ? <p className="notice" role="alert">Não foi possível consultar os diagnósticos agora. Recarregue a página para tentar novamente.</p>
      : current ? <>
        <h2 className="section-title">Diagnóstico mais recente disponível</h2>
        <AnalysisResult view={{ latest: current, completed: current, campaign: null }} profileUpdatedAt={context.updatedAt} />
        <DiagnosisHistory items={previous} expanded />
        <p className="muted text-sm">Histórico recente: até seis diagnósticos. Registros mais antigos ou incompatíveis podem não aparecer.</p>
      </> : <section className="panel space-y-3" aria-label="Nenhum diagnóstico">
        <h2 className="section-title">Nenhum diagnóstico criado.</h2>
        <p>Solicite uma análise na página Inteligência Comercial. O agente pode gerar um diagnóstico ou um rascunho de campanha, conforme o contexto do restaurante.</p>
      </section>}
    <Link href="/inteligencia-comercial" className="button-secondary">Ir para Inteligência Comercial</Link>
  </main>;
}
