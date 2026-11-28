// Leituras sintéticas no formato do backend (CampaignReviewView de src/lib/campaigns/contracts.ts).
// Usadas apenas em testes; não representam restaurantes ou campanhas reais.
import type { CampaignReviewView } from "@/lib/campaigns/contracts";

export const campaignId = "a4400000-0000-4000-9000-000000000021";
export const profileUpdatedAt = "2026-11-26T12:00:00.000Z";

const base = {
  id: campaignId, slug: "b4400000-0000-4000-9000-000000000031", status: "DRAFT", version: 1, approvedVersion: null,
  startsAt: "2026-11-28T11:00:00.000Z", endsAt: "2026-12-05T11:00:00.000Z",
  pendingConfirmations: ["Revisar o texto gerado pela IA"], approvalBlockers: ["PROFILE_CHANGED"],
  finalTerms: null, promotionalConditions: null, financialExposureCents: null,
  profileUpdatedAt, confirmedAt: null, canConfirm: false,
} as const;

export const backendOrganicReview = {
  ...base,
  content: {
    kind: "ORGANIC", title: "Conheça o Comer Fora no salão (sintético)",
    message: "Pergunte à equipe sobre o Comer Fora.", targetAudience: "Clientes do salão",
    callToAction: "COMER_FORA_INTEREST", placement: "Cartaz no caixa",
    staffGuidance: "Explique o Comer Fora ao fechar a conta.", pendingConfirmations: ["Revisar o texto gerado pela IA"],
    promotionProposal: null,
  },
} as unknown as CampaignReviewView;

export const backendPromoReview = {
  ...base,
  content: {
    kind: "PROMOTIONAL_PROPOSAL", title: "Cortesia para acompanhantes (sintético)",
    message: "Venha com alguém e conheça o Comer Fora.", targetAudience: "Clientes com acompanhante",
    callToAction: "COMER_FORA_INTEREST", placement: "Cartão nas mesas",
    staffGuidance: "Explique as condições ao entregar o cardápio.", pendingConfirmations: ["Confirmar custo"],
    promotionProposal: {
      benefit: "COURTESY", audience: "COMPANION", benefitTypes: ["COURTESY", "COMPANION"],
      description: "Sobremesa de cortesia", proposedConditions: ["Uma por mesa"], missingConfirmations: ["Custo"],
    },
  },
  approvalBlockers: ["PENDING_CONFIRMATIONS", "PROFILE_CHANGED"],
  promotionalConditions: {
    suggestion: { mechanic: "COURTESY", audience: "COMPANION", description: "Sobremesa de cortesia", conditions: ["Uma por mesa"] },
    confirmed: null,
  },
} as unknown as CampaignReviewView;
