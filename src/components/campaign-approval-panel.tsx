"use client";

import { useId, type ReactNode } from "react";
import { BadgeCheck, Ban, ListChecks } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { blockerMessage, formatPeriod, kindLabels, kindNotes } from "@/lib/campaign-ui/labels";
import type { ActionOutcome, CampaignKind } from "@/lib/campaign-ui/view-models";

const AI_CHECKS_TITLE = "Pontos para conferir antes de aprovar";
const AI_CHECKS_NOTE = "Lacunas apontadas pela IA. Não bloqueiam a aprovação automaticamente, mas precisam ser consideradas na sua revisão antes de aprovar.";

type Props = {
  title: string; kind: CampaignKind; version: number; approvedVersion: number | null;
  startsAt: string; endsAt: string;
  pendingConfirmations: string[];
  /** Bloqueios calculados pelo backend; a interface apenas exibe. */
  blockers: string[];
  /** Há edição local não salva. */
  dirty: boolean;
  /** Etapa de revisão ainda não concluída nesta tela (confirmações ou condições). Não substitui a verificação do servidor. */
  reviewIncomplete?: string;
  /** Resumo exibido no diálogo, ex.: confirmações marcadas. */
  reviewSummary?: string;
  /** Confirmações ou condições da versão, exibidas antes do botão de aprovação. */
  children?: ReactNode;
  onApprove?: () => Promise<ActionOutcome>;
  onDone?: () => void;
};

export function CampaignApprovalPanel(props: Props) {
  const { title, kind, version, approvedVersion, startsAt, endsAt, pendingConfirmations, blockers, dirty, reviewIncomplete, reviewSummary, children, onApprove, onDone } = props;
  const id = useId();
  const disabledReason = dirty ? "Salve ou descarte as alterações antes de aprovar."
    : blockers.length ? "Resolva os bloqueios indicados antes de aprovar." : reviewIncomplete;

  return <section className="panel approval-panel space-y-4" aria-labelledby={id}>
    <div>
      <p className="eyebrow">Aprovação humana</p>
      <h2 id={id} className="mt-1 text-2xl font-semibold tracking-tight">Versão {version}</h2>
      <p className="muted mt-1 text-sm">
        {approvedVersion === version ? "Esta versão já foi aprovada."
          : approvedVersion ? `A aprovação da versão ${approvedVersion} não vale para a versão atual.`
            : "Esta versão ainda não foi aprovada."}
      </p>
    </div>

    <p className="text-sm"><strong>{kindLabels[kind]}</strong> · {kindNotes[kind]}</p>

    {blockers.length > 0 && <div className="notice space-y-1 text-sm" role="status">
      <p className="flex items-center gap-2 font-semibold"><Ban size={16} aria-hidden /> Aprovação indisponível</p>
      <p className="text-xs font-semibold">Impede a aprovação</p>
      <ul className="list-disc ps-5">{blockers.map((item, index) => <li key={index}>{blockerMessage(item)}</li>)}</ul>
    </div>}

    {/* Lacunas textuais registradas pela IA: informativas. Quem bloqueia a aprovação é o servidor (bloqueios acima). */}
    {pendingConfirmations.length > 0 && <div className="callout flex-col gap-2!" data-tone="info">
      <p className="flex items-center gap-2 font-semibold"><ListChecks size={17} aria-hidden /> {AI_CHECKS_TITLE}</p>
      <p className="text-xs">{AI_CHECKS_NOTE}</p>
      <ul className="list-disc space-y-1 ps-5 text-sm">{pendingConfirmations.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </div>}

    {children}

    <p className="muted text-sm">A publicação acontece apenas no ImpulsAÍ, sem integração oficial com o iFood. Edições posteriores exigem nova aprovação.</p>

    <ConfirmDialog
      triggerLabel={<><BadgeCheck size={17} aria-hidden /> Aprovar e publicar versão {version}</>}
      triggerClassName="button-primary button-lg button-block" triggerDisabledReason={disabledReason}
      title={`Aprovar a versão ${version}?`}
      description={<>
        <p>A aprovação vale somente para a versão {version}. O servidor confere perfil, condições, orçamento, vigência e sobreposição antes de publicar. Se a versão mudar, será preciso revisar de novo.</p>
      </>}
      acknowledgement={`Revisei o conteúdo, as condições e a vigência da versão ${version} e autorizo sua publicação.`}
      confirmLabel="Aprovar e publicar" pendingLabel="Publicando…"
      onConfirm={onApprove} onDone={onDone}>
      <dl className="grid gap-2 text-sm">
        <div className="metric"><dt>Campanha</dt><dd>{title}</dd></div>
        <div className="metric"><dt>Tipo</dt><dd>{kindLabels[kind]}</dd></div>
        <div className="metric"><dt>Vigência (horário de Brasília)</dt><dd>{formatPeriod(startsAt, endsAt)}</dd></div>
        {reviewSummary && <div className="metric"><dt>Revisão nesta tela</dt><dd>{reviewSummary}</dd></div>}
        {pendingConfirmations.length > 0 && <div className="metric"><dt>Pontos sinalizados pela IA para conferência</dt>
          <dd><ul className="list-disc ps-5 font-normal">{pendingConfirmations.map((item, index) => <li key={index}>{item}</li>)}</ul>
            <p className="muted mt-1 text-xs font-normal">Não bloqueiam a aprovação automaticamente; confirme que foram considerados.</p></dd></div>}
      </dl>
    </ConfirmDialog>
  </section>;
}
