// DADOS SINTÉTICOS de pré-visualização e testes. Não representam restaurantes, campanhas ou eventos reais.
// Usados apenas por /previa (404 em produção) e pelos testes de componentes. Não importar nas rotas integradas.
import type { CampaignIndicatorsView, CampaignListItem, CampaignReviewView, PublicCampaignView } from "@/lib/campaign-ui/view-models";

export const SYNTHETIC_PUBLIC_URL = "https://exemplo.invalid/c/campanha-sintetica";

const startsAt = "2026-11-28T11:00:00.000Z";
const endsAt = "2026-12-12T11:00:00.000Z";

export const syntheticCampaigns: CampaignListItem[] = [
  { id: "sintetico-1", title: "Almoço no salão com sobremesa de cortesia", kind: "PROMOTIONAL_PROPOSAL", status: "DRAFT", version: 2, startsAt, endsAt, href: "#revisao" },
  { id: "sintetico-2", title: "Conheça o Comer Fora no nosso salão", kind: "ORGANIC", status: "LIVE", version: 1, startsAt: "2026-11-20T11:00:00.000Z", endsAt: "2026-12-04T11:00:00.000Z", href: "#publicada" },
  { id: "sintetico-3", title: "Sextas de degustação", kind: "ORGANIC", status: "ENDED", version: 3, startsAt: "2026-10-01T11:00:00.000Z", endsAt: "2026-10-31T11:00:00.000Z", href: "#publicada" },
];

export const syntheticDraftReview: CampaignReviewView = {
  status: "DRAFT", version: 2, approvedVersion: 1, startsAt, endsAt,
  content: {
    kind: "PROMOTIONAL_PROPOSAL",
    title: "Almoço no salão com sobremesa de cortesia",
    message: "Venha almoçar no Bistrô da Vila e conheça o Comer Fora. Clientes que vierem acompanhados recebem uma sobremesa da casa.",
    targetAudience: "Clientes do delivery que moram perto do restaurante",
    callToAction: "COMER_FORA_INTEREST",
    placement: "Display no caixa e cartão nas mesas",
    staffGuidance: "Apresente o QR Code ao entregar o cardápio e explique que a cortesia vale para mesas com acompanhante.",
    promotionProposal: {
      description: "Sobremesa da casa como cortesia para mesas com acompanhante",
      proposedConditions: ["Uma sobremesa por mesa", "Válida no almoço de terça a sexta"],
    },
  },
  pendingConfirmations: ["Confirmar a quantidade máxima de cortesias por dia", "Confirmar o custo unitário da sobremesa"],
  approvalBlockers: [],
  promotionalConditions: {
    suggestion: {
      mechanic: "COURTESY", audience: "COMPANION",
      description: "Sobremesa da casa como cortesia para mesas com acompanhante",
      conditions: ["Uma sobremesa por mesa", "Válida no almoço"],
    },
    confirmed: null,
  },
};

/** Mesma proposta com todas as condições confirmadas e salvas (versão 3). */
export const syntheticConfirmedPromoReview: CampaignReviewView = {
  ...syntheticDraftReview,
  version: 3, approvedVersion: null,
  promotionalConditions: {
    suggestion: syntheticDraftReview.promotionalConditions!.suggestion,
    confirmed: {
      mechanic: "COURTESY", audience: "COMPANION",
      benefitDescription: "Sobremesa da casa para mesas com acompanhante",
      conditions: ["Uma sobremesa por mesa", "Válida no almoço"],
      applicableDays: ["TUE", "WED", "THU", "FRI"],
      unitCostCents: 1250, maxQuantity: 80, additionalCostsCents: 0, budgetCapCents: 100000,
    },
  },
};

export const syntheticOrganicDraftReview: CampaignReviewView = {
  status: "DRAFT", version: 1, approvedVersion: null, startsAt, endsAt,
  content: {
    kind: "ORGANIC", promotionProposal: null,
    title: "O Comer Fora chegou ao nosso salão",
    message: "Agora você também encontra o Raiz Natural no Comer Fora. Aponte a câmera para saber mais.",
    targetAudience: "Clientes que almoçam no salão",
    callToAction: "COMER_FORA_INTEREST",
    placement: "Cartaz no caixa",
    staffGuidance: "Ao fechar a conta, mostre o cartaz e explique o que é o Comer Fora.",
  },
  pendingConfirmations: ["Revisar o texto gerado pela IA antes de publicar"],
  approvalBlockers: [],
  promotionalConditions: null,
};

export const syntheticLiveReview: CampaignReviewView = {
  ...syntheticDraftReview,
  status: "LIVE", version: 1, approvedVersion: 1,
  startsAt: "2026-11-20T11:00:00.000Z", endsAt: "2026-12-04T11:00:00.000Z",
  content: {
    ...syntheticDraftReview.content, kind: "ORGANIC", promotionProposal: null,
    title: "Conheça o Comer Fora no nosso salão",
    message: "O Bistrô da Vila agora divulga o Comer Fora no salão. Aponte a câmera para saber mais.",
    staffGuidance: "Apresente o QR Code ao entregar o cardápio e explique o que é o Comer Fora.",
  },
  pendingConfirmations: [],
  promotionalConditions: null,
};

export const syntheticPublicCampaign: PublicCampaignView = {
  restaurantName: "Bistrô da Vila (sintético)",
  title: syntheticDraftReview.content.title,
  message: syntheticDraftReview.content.message,
  benefit: { description: "Sobremesa da casa para mesas com acompanhante", conditions: ["Uma sobremesa por mesa", "Válida no almoço de terça a sexta"] },
  startsAt, endsAt, availability: "LIVE",
};

export const syntheticIndicators: CampaignIndicatorsView = {
  campaignsActivated: 1, firstActivatedAt: "2026-11-20T11:05:00.000Z", secondsToFirstActivation: 5_400,
  disclosureConfirmedAt: "2026-11-20T13:30:00.000Z",
  byOrigin: [
    { origin: "LIVE_DEMO", views: 12, comerForaInterest: 4, returnIntent: 3, interestRate: 4 / 12, returnRate: 3 / 12 },
    { origin: "SYNTHETIC", views: 0, comerForaInterest: 0, returnIntent: 0, interestRate: null, returnRate: null },
  ],
};
