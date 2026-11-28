"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, PencilLine, QrCode, Save, Sparkles, Undo2 } from "lucide-react";
import { CampaignApprovalPanel } from "@/components/campaign-approval-panel";
import { CampaignContentPreview } from "@/components/campaign-content-preview";
import { CampaignKindTag, CampaignStatusBadge } from "@/components/campaign-status-badge";
import { EndCampaignControl } from "@/components/end-campaign-control";
import { FeedbackMessage } from "@/components/feedback-message";
import { OrganicReviewChecklist } from "@/components/organic-review-checklist";
import { PromotionalApprovalChecklist } from "@/components/promotional-approval-checklist";
import { PromotionalConditionsFields } from "@/components/promotional-conditions-fields";
import { ReviewSteps, type ReviewStep } from "@/components/review-steps";
import { hasInvalid, initialPromoValues, isComplete, promoFieldStatus, samePromoValues, toPromoInput, type PromoFormValues } from "@/lib/campaign-ui/promotional-form";
import { failureMessage, formatPeriod, fromBrasiliaInput, INTEGRATION_PENDING, toBrasiliaInput } from "@/lib/campaign-ui/labels";
import {
  organicConfirmationKeys, promotionalConfirmationKeys,
  type ActionOutcome, type ApprovalConfirmations, type CampaignEditableFields, type CampaignReviewView, type OrganicConfirmations, type PromotionalApprovalAnswers,
} from "@/lib/campaign-ui/view-models";

const noConfirmations: OrganicConfirmations = { resourcesConfirmed: false, noIncrementalCost: false, contentReviewed: false, windowReviewed: false };
const noPromoAnswers: PromotionalApprovalAnswers = { resourcesConfirmed: false, contentReviewed: false, windowReviewed: false, noIncrementalCost: null };

/** Confirmações completas da versão, prontas para envio; null enquanto faltar alguma resposta. */
function approvalConfirmations(organic: boolean, organicValue: OrganicConfirmations, promoValue: PromotionalApprovalAnswers): ApprovalConfirmations | null {
  if (organic) return organicConfirmationKeys.every((key) => organicValue[key])
    ? { contentReviewed: true, resourcesConfirmed: true, windowReviewed: true, noIncrementalCost: true } : null;
  const { noIncrementalCost } = promoValue;
  return promotionalConfirmationKeys.every((key) => promoValue[key]) && noIncrementalCost !== null
    ? { contentReviewed: true, resourcesConfirmed: true, windowReviewed: true, noIncrementalCost } : null;
}

// Limites de exibição alinhados ao schema persistido do rascunho; a validação definitiva é do servidor.
const SHORT = 160;
const PROSE = 500;

type FormValues = { title: string; message: string; placement: string; staffGuidance: string; startsAt: string; endsAt: string };

function initialValues(review: CampaignReviewView): FormValues {
  const { title, message, placement, staffGuidance } = review.content;
  return { title, message, placement, staffGuidance, startsAt: toBrasiliaInput(review.startsAt), endsAt: toBrasiliaInput(review.endsAt) };
}

type Props = {
  review: CampaignReviewView;
  onSave?: (fields: CampaignEditableFields, expectedVersion: number) => Promise<ActionOutcome>;
  /** Confirmações humanas completas da versão exibida; chamada apenas quando todas foram respondidas. */
  onApprove?: (version: number, confirmations: ApprovalConfirmations) => Promise<ActionOutcome>;
  onEnd?: () => Promise<ActionOutcome>;
  /** Link para a página de divulgação, quando a campanha está publicada. */
  disclosureHref?: string;
};

export function CampaignReviewWorkspace({ review, onSave, onApprove, onEnd, disclosureHref }: Props) {
  const id = useId();
  const router = useRouter();
  const initial = initialValues(review);
  const [values, setValues] = useState(initial);
  const initialPromo = review.promotionalConditions ? initialPromoValues(review.promotionalConditions) : null;
  const [promo, setPromo] = useState<PromoFormValues | null>(initialPromo);
  const [confirmations, setConfirmations] = useState(noConfirmations);
  const [promoAnswers, setPromoAnswers] = useState(noPromoAnswers);
  // Nova versão recebida do servidor (salvar ou recarregar): formulário volta ao conteúdo persistido
  // e as confirmações, que pertencem à versão anterior, são desmarcadas.
  const [syncedVersion, setSyncedVersion] = useState(review.version);
  if (review.version !== syncedVersion) {
    setSyncedVersion(review.version);
    setValues(initial);
    setPromo(initialPromo);
    setConfirmations(noConfirmations);
    setPromoAnswers(noPromoAnswers);
  }
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const savingRef = useRef(false);
  const editable = review.status === "DRAFT";
  const promoDirty = Boolean(promo && initialPromo && !samePromoValues(promo, initialPromo));
  const dirty = promoDirty || (Object.keys(initial) as (keyof FormValues)[]).some((key) => values[key] !== initial[key]);
  const promoInvalid = Boolean(promo && hasInvalid(promoFieldStatus(promo)));
  const savedPromoComplete = initialPromo ? isComplete(promoFieldStatus(initialPromo)) : true;
  const organic = review.content.kind === "ORGANIC";
  // Primeira revisão (ou perfil alterado desde a revisão): o servidor exige um salvamento da versão,
  // mesmo sem mudança de conteúdo, para registrar a revisão com o perfil atual.
  const needsReviewSave = review.approvalBlockers.includes("PROFILE_CHANGED");
  const promoUnconfirmed = Boolean(promo && promoDirty && !promo.suggestionConfirmed);
  const confirmedCount = organicConfirmationKeys.filter((key) => confirmations[key]).length;
  const readyConfirmations = approvalConfirmations(organic, confirmations, promoAnswers);
  const reviewIncomplete = organic
    ? (readyConfirmations ? undefined : `Marque as ${organicConfirmationKeys.length} confirmações da versão ${review.version}.`)
    : review.promotionalConditions === null ? "As condições promocionais desta versão ainda não estão disponíveis."
      : !savedPromoComplete ? "Complete, confirme e salve as condições promocionais antes de aprovar."
        : readyConfirmations ? undefined : `Marque as confirmações e responda sobre gasto incremental da versão ${review.version}.`;
  const step: ReviewStep = dirty || needsReviewSave ? 3 : reviewIncomplete ? 2 : 4;
  const startsAt = fromBrasiliaInput(values.startsAt);
  const endsAt = fromBrasiliaInput(values.endsAt);
  const windowError = !startsAt || !endsAt ? "Informe início e fim da vigência."
    : Date.parse(endsAt) <= Date.parse(startsAt) ? "O fim da vigência deve ser posterior ao início." : null;

  function update(key: keyof FormValues, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
    setFeedback(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSave || savingRef.current || !(dirty || needsReviewSave) || windowError || promoInvalid || promoUnconfirmed || !startsAt || !endsAt) return;
    savingRef.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      const outcome = await onSave({
        title: values.title.trim(), message: values.message.trim(), placement: values.placement.trim(),
        staffGuidance: values.staffGuidance.trim(), startsAt, endsAt,
        // Condições seguem somente quando revisadas e confirmadas; sem confirmação, as já salvas são preservadas.
        ...(promo?.suggestionConfirmed ? { promotionalConditions: toPromoInput(promo) } : {}),
      }, review.version);
      if (outcome.ok) {
        setFeedback({ tone: "success", text: dirty ? "Alterações salvas como nova versão. Revise antes de aprovar." : "Revisão registrada como nova versão. Marque as confirmações antes de aprovar." });
        router.refresh();
      } else setFeedback({ tone: "error", text: failureMessage(outcome.code) });
    } catch {
      setFeedback({ tone: "error", text: failureMessage("UNKNOWN") });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return <div className="review-layout">
    <div className="min-w-0 space-y-5">
      <section className="panel review-header" aria-labelledby={`${id}-review`}>
        <div className="space-y-3">
          <div className="meta-row">
            <CampaignStatusBadge status={review.status} /><CampaignKindTag kind={review.content.kind} />
            <span className="chip">Versão {review.version}</span>
          </div>
          <div>
            <p className="eyebrow">Revisão de campanha</p>
            <h2 id={`${id}-review`} className="mt-1 text-2xl font-semibold tracking-tight wrap-break-word sm:text-3xl">{review.content.title}</h2>
            <p className="muted mt-1 text-sm">{formatPeriod(review.startsAt, review.endsAt)} · Horário de Brasília</p>
          </div>
        </div>
        <p className="callout" data-tone="ai"><Sparkles size={18} aria-hidden /><span>Conteúdo preliminar gerado por IA. Revise mensagem, público, condições e datas antes de aprovar.</span></p>
        {editable && <ReviewSteps current={step} version={review.version} />}
      </section>

      {editable ? <form className="panel space-y-4" onSubmit={save} aria-labelledby={`${id}-edit`}>
        <div>
          <h2 id={`${id}-edit`} className="section-title"><span className="section-icon"><PencilLine size={18} aria-hidden /></span>Editar rascunho</h2>
          <p className="muted mt-1 text-sm">Salvar cria uma nova versão. A aprovação vale apenas para a versão salva.</p>
        </div>
        <label className="field">Título *
          <input name="title" required maxLength={SHORT} value={values.title} disabled={saving}
            onChange={(event) => update("title", event.target.value)} />
        </label>
        <label className="field">Mensagem ao cliente *
          <textarea name="message" required rows={4} maxLength={PROSE} value={values.message} disabled={saving}
            aria-describedby={`${id}-message`} onChange={(event) => update("message", event.target.value)} />
          <span id={`${id}-message`} className="muted text-xs font-normal">{values.message.length}/{PROSE} caracteres. Evite prometer resultados ou condições não confirmadas.</span>
        </label>
        <label className="field">Divulgação no salão *
          <input name="placement" required maxLength={SHORT} value={values.placement} disabled={saving}
            onChange={(event) => update("placement", event.target.value)} />
        </label>
        <label className="field">Orientação à equipe *
          <textarea name="staffGuidance" required rows={3} maxLength={PROSE} value={values.staffGuidance} disabled={saving}
            onChange={(event) => update("staffGuidance", event.target.value)} />
        </label>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Vigência (horário de Brasília) *</legend>
          <label className="field">Início
            <input type="datetime-local" name="startsAt" required value={values.startsAt} disabled={saving}
              aria-describedby={`${id}-window`} onChange={(event) => update("startsAt", event.target.value)} />
          </label>
          <label className="field">Fim
            <input type="datetime-local" name="endsAt" required value={values.endsAt} disabled={saving}
              aria-describedby={`${id}-window`} onChange={(event) => update("endsAt", event.target.value)} />
          </label>
          <p id={`${id}-window`} className={`text-xs sm:col-span-2 ${windowError ? "accent" : "muted"}`}>
            {windowError ?? "As datas sugeridas pela IA são provisórias. O servidor confere a vigência e a sobreposição."}
          </p>
        </fieldset>
        {promo && <PromotionalConditionsFields values={promo} disabled={saving}
          onChange={(next) => { setPromo(next); setFeedback(null); }} savedExposureCents={review.financialExposureCents}
          windowSummary={startsAt && endsAt ? `${formatPeriod(startsAt, endsAt)} (horário de Brasília)` : "datas incompletas"} />}
        {!organic && !promo && <FeedbackMessage tone="info">As condições estruturadas desta proposta ainda não estão disponíveis. A aprovação de promoções depende da integração com o backend.</FeedbackMessage>}
        {feedback && <FeedbackMessage tone={feedback.tone}>{feedback.text}</FeedbackMessage>}
        {promoInvalid && <FeedbackMessage tone="error">Corrija os campos marcados como inválidos para salvar.</FeedbackMessage>}
        {promoUnconfirmed && <FeedbackMessage tone="info">Marque a confirmação da mecânica, do público, do benefício e das condições para salvar as alterações promocionais.</FeedbackMessage>}
        {needsReviewSave && !dirty && <FeedbackMessage tone="info">Esta versão ainda não foi revisada com o perfil atual. Confira o conteúdo e as datas e registre a revisão, mesmo sem alterações.</FeedbackMessage>}
        {!onSave && <p className="muted text-sm">{INTEGRATION_PENDING}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" className="button-primary" disabled={!onSave || !(dirty || needsReviewSave) || saving || Boolean(windowError) || promoInvalid || promoUnconfirmed}
            aria-busy={saving || undefined} data-unavailable={!onSave || undefined}>
            <Save size={17} aria-hidden /> {saving ? "Salvando…" : dirty || !needsReviewSave ? "Salvar nova versão" : "Registrar revisão sem alterações"}
          </button>
          <button type="button" className="button-secondary" disabled={!dirty || saving}
            onClick={() => { setValues(initial); setPromo(initialPromo); setFeedback(null); }}>
            <Undo2 size={17} aria-hidden /> Descartar alterações
          </button>
        </div>
      </form> : <section className="panel space-y-3">
        <h2 className="section-title">Conteúdo publicado</h2>
        <p className="muted text-sm">Conteúdo da versão {review.approvedVersion ?? review.version}. Para alterá-lo, é necessário um novo rascunho e nova aprovação.</p>
      </section>}

      <section className="panel preview-card" aria-label="Pré-visualização do conteúdo salvo">
        <p className="subsection-title mb-1 flex items-center gap-2"><Eye size={15} aria-hidden /> Pré-visualização</p>
        <p className="muted mb-4 text-sm">{dirty ? "Pré-visualização da versão salva. As alterações não salvas não aparecem aqui." : "Pré-visualização da versão salva."}</p>
        <CampaignContentPreview content={review.content} />
      </section>
    </div>

    <aside className="review-aside space-y-5">
      {editable ? <CampaignApprovalPanel title={review.content.title} kind={review.content.kind} version={review.version}
        approvedVersion={review.approvedVersion} startsAt={review.startsAt} endsAt={review.endsAt}
        pendingConfirmations={review.pendingConfirmations} blockers={review.approvalBlockers} dirty={dirty}
        reviewIncomplete={reviewIncomplete}
        reviewSummary={organic ? `${confirmedCount} de ${organicConfirmationKeys.length} confirmações marcadas`
          : savedPromoComplete ? `Condições salvas nesta versão · ${promoAnswers.noIncrementalCost === null ? "gasto incremental não respondido" : promoAnswers.noIncrementalCost ? "sem gasto incremental declarado" : "custos declarados nas condições"}` : undefined}
        onApprove={onApprove ? async () => readyConfirmations ? onApprove(review.version, readyConfirmations) : { ok: false, code: "PENDING_CONFIRMATIONS" } : undefined} onDone={() => router.refresh()}>
        {organic && <OrganicReviewChecklist version={review.version} value={confirmations} onChange={setConfirmations}
          disabledReason={dirty ? `Salve ou descarte as alterações para confirmar a versão ${review.version}.` : undefined} />}
        {!organic && review.promotionalConditions && <PromotionalApprovalChecklist version={review.version} value={promoAnswers} onChange={setPromoAnswers}
          disabledReason={dirty ? `Salve ou descarte as alterações para confirmar a versão ${review.version}.`
            : !savedPromoComplete ? "Salve as condições completas antes de confirmar esta versão." : undefined} />}
      </CampaignApprovalPanel>
        : <section className="panel approval-panel space-y-4">
          <h2 className="section-title">Publicação</h2>
          <CampaignStatusBadge status={review.status} />
          {disclosureHref && (review.status === "LIVE" || review.status === "SCHEDULED") &&
            <Link href={disclosureHref} className="button-primary button-lg button-block"><QrCode size={18} aria-hidden /> Divulgação e QR Code</Link>}
          {(review.status === "LIVE" || review.status === "SCHEDULED") &&
            <EndCampaignControl title={review.content.title} onEnd={onEnd} onDone={() => router.refresh()} />}
          {(review.status === "EXPIRED" || review.status === "ENDED") &&
            <p className="muted text-sm">Esta campanha não está mais disponível ao público. O histórico permanece registrado.</p>}
        </section>}
    </aside>
  </div>;
}
