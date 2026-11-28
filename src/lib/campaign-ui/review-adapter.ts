// Adaptador entre os contratos do backend (src/lib/campaigns/contracts.ts) e as props da revisão.
// Somente conversão de formato e montagem de envelopes: nenhuma regra comercial, cálculo ou autorização.
// O servidor revalida sessão, versão, perfil, condições, orçamento e vigência em todas as operações.
import type {
  ApproveCampaignInput, CampaignOutcome, CampaignReviewView as BackendReviewView, CampaignVersionInput,
  PromotionalConditionsInput as BackendPromotionalInput, SaveCampaignInput,
} from "@/lib/campaigns/contracts";
import type {
  ActionOutcome, ApprovalConfirmations, CampaignDisclosureView, CampaignEditableFields, CampaignReviewView,
} from "./view-models";

/** Dados da leitura que acompanham cada comando; nunca vêm de edição do usuário. */
export type ReviewContext = { campaignId: string; version: number; profileUpdatedAt: string };

export function toReviewView(view: BackendReviewView): CampaignReviewView {
  const { content } = view;
  return {
    status: view.status, version: view.version, approvedVersion: view.approvedVersion,
    startsAt: view.startsAt, endsAt: view.endsAt,
    content: {
      title: content.title, message: content.message, targetAudience: content.targetAudience,
      callToAction: content.callToAction, placement: content.placement, staffGuidance: content.staffGuidance,
      kind: content.kind,
      promotionProposal: content.promotionProposal
        ? { description: content.promotionProposal.description, proposedConditions: content.promotionProposal.proposedConditions }
        : null,
    },
    pendingConfirmations: view.pendingConfirmations,
    approvalBlockers: view.approvalBlockers,
    promotionalConditions: view.promotionalConditions,
    financialExposureCents: view.financialExposureCents,
  };
}

export function reviewContext(view: BackendReviewView): ReviewContext {
  return { campaignId: view.id, version: view.version, profileUpdatedAt: view.profileUpdatedAt };
}

/**
 * Envelope completo do salvamento. Condições promocionais só seguem quando o proprietário confirmou a
 * revisão (`suggestionConfirmed`); omitidas, o servidor preserva as já salvas. Nada é convertido em zero.
 */
export function buildSaveInput(context: ReviewContext, fields: CampaignEditableFields, expectedVersion: number): SaveCampaignInput {
  const { promotionalConditions, ...texts } = fields;
  const conditions = promotionalConditions?.suggestionConfirmed
    ? { ...promotionalConditions, suggestionConfirmed: true } satisfies BackendPromotionalInput
    : undefined;
  return {
    campaignId: context.campaignId, expectedVersion, expectedProfileUpdatedAt: context.profileUpdatedAt,
    edits: { ...texts, ...(conditions ? { promotionalConditions: conditions } : {}) },
  };
}

export function buildApproveInput(context: ReviewContext, version: number, confirmations: ApprovalConfirmations, idempotencyKey: string): ApproveCampaignInput {
  return {
    campaignId: context.campaignId, version, expectedProfileUpdatedAt: context.profileUpdatedAt,
    idempotencyKey, accepted: true,
    confirmations: {
      contentReviewed: confirmations.contentReviewed, resourcesConfirmed: confirmations.resourcesConfirmed,
      windowReviewed: confirmations.windowReviewed, noIncrementalCost: confirmations.noIncrementalCost,
    },
  };
}

export function buildVersionInput(context: ReviewContext): CampaignVersionInput {
  return { campaignId: context.campaignId, expectedVersion: context.version };
}

/** Resposta inesperada do servidor nunca vira sucesso. */
export function toActionOutcome(outcome: CampaignOutcome | null | undefined): ActionOutcome {
  if (outcome && outcome.ok === true) return { ok: true };
  if (outcome && outcome.ok === false && typeof outcome.code === "string") return { ok: false, code: outcome.code };
  return { ok: false, code: "PERSISTENCE_FAILED" };
}

/** Chave de idempotência de uma aprovação: uma por campanha/versão/perfil, reaproveitada em retentativas. */
export type ApprovalKey = { scope: string; key: string };
export function approvalScope(context: ReviewContext, version: number): string {
  return `${context.campaignId}:${version}:${context.profileUpdatedAt}`;
}
export function nextApprovalKey(current: ApprovalKey | null, scope: string, generate: () => string): ApprovalKey {
  return current?.scope === scope ? current : { scope, key: generate() };
}

/**
 * Campanha no ar cuja leitura pública o servidor suspende (perfil alterado depois da revisão ou perfil
 * inelegível). O QR não é oferecido nesses casos, porque a página pública ficaria indisponível.
 */
export function disclosureBlocker(view: BackendReviewView): string | null {
  if (view.status !== "LIVE") return null;
  if (view.approvalBlockers.includes("NOT_ELIGIBLE"))
    return "O perfil atual não permite divulgar campanhas. Confira participação no Comer Fora e atendimento presencial em Meu restaurante.";
  if (view.approvalBlockers.includes("PROFILE_CHANGED"))
    return "O perfil do restaurante mudou depois da aprovação, e a página pública foi suspensa. Campanhas no ar não são editáveis: encerre esta campanha e revise um novo rascunho.";
  return null;
}

/** `publicUrl` vem de `campaignPublicUrl` no servidor; null quando não configurada ou não aplicável. */
export function toDisclosureView(view: BackendReviewView, publicUrl: string | null): CampaignDisclosureView {
  const blocker = disclosureBlocker(view);
  return {
    title: view.content.title, status: view.status, publicUrl: blocker ? null : publicUrl,
    confirmedAt: view.confirmedAt, canConfirm: view.canConfirm, ...(blocker ? { unavailableReason: blocker } : {}),
  };
}
