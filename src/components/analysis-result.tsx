import Link from "next/link";
import { ArrowRight, CircleHelp, ClipboardList, FileText, History, Lightbulb, ListChecks, Search, Sparkles, Target } from "lucide-react";
import type { RunView } from "@/lib/agent/repository";
import { benefitLabels, formatEvidence, outcomeLabels, strategyLabels } from "@/lib/agent/evidence-view";
import { campaignHref } from "@/lib/campaign-ui/routes";
import { PlanActions, TextList } from "@/components/plan-actions";

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Sao_Paulo" });


/** Lista com ícone por item, para leitura rápida das recomendações. */
function InsightList({ title, items, icon: Icon, tone }: { title: string; items: string[]; icon: typeof Lightbulb; tone: string }) {
  if (!items.length) return null;
  return <div className="space-y-3 rounded-xl border border-(--border) p-4">
    <h3 className="flex items-center gap-2 font-semibold"><Icon size={18} aria-hidden className={tone} /> {title}</h3>
    <ul className="insight-list">{items.map((item, index) => <li key={index}><Icon size={15} aria-hidden className={tone} /><span>{item}</span></li>)}</ul>
  </div>;
}

/**
 * Situação do resultado exibido em relação ao perfil atual e à tentativa mais recente. Somente leitura:
 * sem data registrada não se afirma nada sobre o perfil.
 */
export function resultFreshness(view: RunView, profileUpdatedAt?: string) {
  const { completed, latest } = view;
  if (!completed) return { staleProfile: false, laterFailed: false, laterPending: false };
  const used = completed.profile_updated_at ? Date.parse(completed.profile_updated_at) : NaN;
  const current = profileUpdatedAt ? Date.parse(profileUpdatedAt) : NaN;
  const later = Boolean(latest && latest.id !== completed.id);
  return {
    staleProfile: Number.isFinite(used) && Number.isFinite(current) && used !== current,
    laterFailed: later && latest?.status === "FAILED",
    laterPending: later && latest?.status !== "FAILED",
  };
}

export function AnalysisResult({ view, profileUpdatedAt, idPrefix, showResultNavigation = false }: {
  view: RunView; profileUpdatedAt?: string; idPrefix?: string; showResultNavigation?: boolean;
}) {
  const { completed, campaign } = view;
  const analysisTitleId = idPrefix ? `${idPrefix}-analysis-title` : "analysis-title";
  const planTitleId = idPrefix ? `${idPrefix}-plan-title` : "plan-title";
  if (!completed) return null;
  const { staleProfile, laterFailed, laterPending } = resultFreshness(view, profileUpdatedAt);
  const { diagnosis, strategy, plans } = completed;
  const evidence = diagnosis.evidence.flatMap(({ kind, ref, statement }) =>
    kind === "HYPOTHESIS" ? [] : [{ kind, ref, statement }]);
  const legacyHypotheses = diagnosis.evidence.flatMap(({ kind, statement }) => kind === "HYPOTHESIS" && statement ? [statement] : []);
  const proposal = campaign?.content.promotionProposal;
  const title = plans.outcome ? outcomeLabels[plans.outcome] : proposal ? "Proposta promocional pendente" : "Campanha orgânica";
  return <>
    <section className="panel hero-result space-y-5 wrap-break-word" aria-labelledby={analysisTitleId}>
      <div className="section-head">
        <div>
          <p className="eyebrow">Resultado da análise</p>
          <h2 id={analysisTitleId} className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
          <p className="muted mt-1 text-sm">Análise concluída · <time dateTime={completed.finished_at ?? completed.created_at}>{date.format(new Date(completed.finished_at ?? completed.created_at))}</time> · Horário de Brasília</p>
          {laterPending && !staleProfile && <p className="muted mt-1 text-sm">Último resultado concluído.</p>}
        </div>
        <span className="chip" data-tone="ai"><Target size={14} aria-hidden /> {strategyLabels[strategy.primary]}</span>
      </div>
      {(staleProfile || laterFailed) && <div className="callout text-sm" data-tone="warning" data-result-notice role="status">
        <History size={18} aria-hidden className="shrink-0" />
        <div className="space-y-1">
          {staleProfile && <p><strong>Resultado anterior à última edição do perfil.</strong> Esta análise não considera os dados atuais do restaurante. Gere uma nova análise para atualizá-la.</p>}
          {laterFailed && <p>A tentativa mais recente não gerou um novo resultado. Você está vendo o último resultado concluído.</p>}
        </div>
      </div>}
      {showResultNavigation && <p className="callout text-sm" data-result-kind={completed.tool_summary[0].tool}>
        {completed.tool_summary[0].tool === "save_diagnosis"
          ? <span>Esta análise gerou um diagnóstico comercial, não uma campanha. Consulte recomendações e histórico na página <Link href="/diagnosticos" className="underline font-semibold">Diagnósticos</Link>.</span>
          : <span>Esta análise gerou um rascunho de campanha. Revise e aprove na página <Link href="/campanhas" className="underline font-semibold">Campanhas</Link> antes de publicar.</span>}
      </p>}
      <p className="callout" data-tone="ai"><Sparkles size={18} aria-hidden /><span>Conteúdo preliminar gerado por IA. Revise números, hipóteses e recomendações. A validação automática de segurança não comprova todas as afirmações.</span></p>
      <div className="space-y-2"><h3 className="subsection-title">Diagnóstico preliminar</h3><p className="text-lg leading-relaxed">{diagnosis.summary}</p></div>
      <div className="grid gap-4 md:grid-cols-2">
        <InsightList title="Oportunidades propostas" items={diagnosis.opportunities} icon={Lightbulb} tone="text-(--success)" />
        <InsightList title="Lacunas e hipóteses a validar" items={[...diagnosis.gaps, ...legacyHypotheses]} icon={CircleHelp} tone="text-(--warning)" />
      </div>
    </section>
    {evidence.length > 0 && <details className="panel evidence-panel wrap-break-word">
      <summary className="cursor-pointer"><span className="section-title"><span className="section-icon"><Search size={18} aria-hidden /></span>Por que a IA recomendou isso?</span></summary>
      <div className="mt-4 space-y-3">
        <p className="muted text-sm">Evidências usadas pela IA, como registradas na análise. O backend reconstrói estes dados a partir do perfil, do histórico e do playbook; a IA não os escreve.</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {evidence.map((item, index) => {
            const shown = formatEvidence(item);
            return <li key={index} className="evidence-card" data-kind={item.kind}>
              <p className="accent text-xs font-semibold">{shown.source}</p>
              <p className="text-sm font-semibold">{shown.label}</p>
              <p className="text-sm">{shown.value}</p>
              <p className="muted text-xs">Referência técnica: <code>{shown.ref}</code></p>
            </li>;
          })}
        </ul>
      </div>
    </details>}
    <section className="panel space-y-5 wrap-break-word" aria-labelledby={planTitleId}>
      <div>
        <h2 id={planTitleId} className="section-title"><span className="section-icon"><ListChecks size={18} aria-hidden /></span>Proposta de estratégia e plano de ação</h2>
      </div>
      <div className="space-y-2">
        <p className="font-semibold accent text-lg">{strategyLabels[strategy.primary]}</p>
        {strategy.complementary.length > 0 && <p className="muted text-sm">Estratégias complementares · {strategy.complementary.map((id) => strategyLabels[id]).join(" · ")}</p>}
      </div>
      <dl className="grid gap-3 md:grid-cols-2">
        <div className="metric"><dt>Objetivo</dt><dd className="font-normal!">{strategy.objective}</dd></div>
        <div className="metric"><dt>Justificativa</dt><dd className="font-normal!">{strategy.rationale}</dd></div>
      </dl>
      <PlanActions actions={plans.actions} />
      <p className="callout text-sm"><ClipboardList size={16} aria-hidden /><span><strong>Critério de revisão</strong> · {plans.reviewCriterion}</span></p>
      <TextList title="Perguntas para avançar" items={plans.followUpQuestions} />
    </section>
    {campaign && <section className="panel draft-card space-y-4 wrap-break-word" aria-labelledby="draft-title">
      <div className="section-head">
        <div><p className="eyebrow">Rascunho privado</p><h2 id="draft-title" className="mt-1 text-xl font-semibold">{campaign.content.title}</h2></div>
        <span className="section-icon"><FileText size={18} aria-hidden /></span>
      </div>
      {staleProfile && campaign.state === "DRAFT" && <p className="callout text-sm" data-tone="warning" data-draft-notice><History size={16} aria-hidden className="shrink-0" /><span>Rascunho gerado com o perfil anterior. Para aprová-lo, revise e salve uma nova versão com o perfil atual.</span></p>}
      <p className="text-lg leading-relaxed">{campaign.content.message}</p>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="metric"><dt>Público</dt><dd className="font-normal!">{campaign.content.targetAudience}</dd></div>
        <div className="metric"><dt>Chamada</dt><dd className="font-normal!">{campaign.content.callToAction === "COMER_FORA_INTEREST" ? "Conhecer o Comer Fora" : "Indicar interesse em voltar"}</dd></div>
        <div className="metric"><dt>Divulgação no salão</dt><dd className="font-normal!">{campaign.content.placement}</dd></div>
        <div className="metric"><dt>Orientação à equipe</dt><dd className="font-normal!">{campaign.content.staffGuidance}</dd></div>
      </dl>
      <p className="muted text-sm">
        {campaign.state === "DRAFT" ? "Janela provisória · Datas a confirmar" : "Vigência registrada"}
        {" · "}{date.format(new Date(campaign.starts_at))} a {date.format(new Date(campaign.ends_at))}
      </p>
      {proposal && <>
        <p className="notice">Proposta privada. Condições, custos e viabilidade aguardam revisão do proprietário.</p>
        <p><strong>Benefício sugerido</strong> · {proposal.description}</p>
        <p className="muted text-sm">{proposal.benefitTypes.map((type) => benefitLabels[type]).join(" · ")}</p>
        <TextList title="Condições propostas" items={proposal.proposedConditions} />
        <TextList title="Pontos para conferir na revisão" items={[...new Set([...campaign.content.pendingConfirmations, ...proposal.missingConfirmations])]} />
      </>}
      <Link href={campaignHref(campaign.id)} className="button-primary button-lg">
        {campaign.state === "DRAFT" ? "Revisar rascunho" : "Ver campanha"} <ArrowRight size={17} aria-hidden />
      </Link>
    </section>}
  </>;
}
