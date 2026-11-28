// Props de apresentação PROVISÓRIAS das TASKs 005–007.
// Descrevem o que as telas precisam receber; não refletem o banco nem contratos já existentes.
// Ver contratos da interface. Na integração, um adaptador server-side converte a resposta real.

/** Estado de exibição derivado no servidor a partir de `state` e da vigência (C2/C3). */
export type CampaignDisplayStatus = "DRAFT" | "SCHEDULED" | "LIVE" | "EXPIRED" | "ENDED";
export type CampaignKind = "ORGANIC" | "PROMOTIONAL_PROPOSAL";
export type CallToAction = "COMER_FORA_INTEREST" | "RETURN_INTENT";
export type PublicCtaType = CallToAction;
export type EventOrigin = "LIVE_DEMO" | "SYNTHETIC";
/** Disponibilidade pública calculada no servidor (C7). */
export type PublicAvailability = "LIVE" | "NOT_STARTED" | "EXPIRED" | "ENDED";

/** Resultado de uma ação do backend. `code` vem do backend; a UI só traduz. */
export type ActionOutcome = { ok: true } | { ok: false; code: string };

export type CampaignListItem = {
  id: string; title: string; kind: CampaignKind; status: CampaignDisplayStatus;
  version: number; startsAt: string; endsAt: string; href: string;
  /** Data de criação do rascunho, para distinguir campanhas geradas em análises diferentes. */
  createdAt?: string;
  /** Ação pendente calculada no servidor; ausente nas prévias sintéticas. */
  attention?: "REVIEW_PENDING" | "PUBLIC_UNAVAILABLE" | null;
};

export type CampaignContentView = {
  title: string; message: string; targetAudience: string; callToAction: CallToAction;
  placement: string; staffGuidance: string; kind: CampaignKind;
  promotionProposal: { description: string; proposedConditions: string[] } | null;
};

export type CampaignEditableFields = {
  title: string; message: string; placement: string; staffGuidance: string;
  /** ISO 8601 com offset. */
  startsAt: string; endsAt: string;
  /** Condições promocionais revisadas e confirmadas. Ausente em campanhas orgânicas ou quando não houve confirmação. */
  promotionalConditions?: PromotionalConditionsInput;
};

// ---- Confirmações de revisão (PROVISÓRIO) ----

/** Confirmações do proprietário para a versão exibida de uma campanha orgânica. Não equivalem à aprovação. */
export type OrganicConfirmations = {
  resourcesConfirmed: boolean; noIncrementalCost: boolean; contentReviewed: boolean; windowReviewed: boolean;
};
export const organicConfirmationKeys = ["resourcesConfirmed", "noIncrementalCost", "contentReviewed", "windowReviewed"] as const;

/**
 * Respostas da proposta promocional para a versão exibida. `noIncrementalCost` é uma resposta explícita
 * (null = ainda não respondida); nunca é preenchida automaticamente.
 */
export type PromotionalApprovalAnswers = {
  resourcesConfirmed: boolean; contentReviewed: boolean; windowReviewed: boolean; noIncrementalCost: boolean | null;
};
export const promotionalConfirmationKeys = ["resourcesConfirmed", "contentReviewed", "windowReviewed"] as const;

/** Confirmações enviadas com a aprovação (contrato `CampaignConfirmations` do backend). */
export type ApprovalConfirmations = {
  contentReviewed: true; resourcesConfirmed: true; windowReviewed: true; noIncrementalCost: boolean;
};

// ---- Condições promocionais (PROVISÓRIO) ----

export type PromotionalMechanic = "DISCOUNT" | "COURTESY" | "TWO_FOR_ONE" | "COMBO" | "TASTING";
export type PromotionalAudience = "GENERAL" | "COMPANION" | "RETURNING";
export type Weekday = "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN";

/** Sugestão da IA registrada no rascunho privado. Nunca é tratada como condição confirmada. */
export type PromotionalSuggestion = {
  mechanic: PromotionalMechanic | null; audience: PromotionalAudience | null;
  description: string; conditions: string[];
};

/** Condições confirmadas pelo proprietário e persistidas pelo backend. `null` = ainda não informado. */
export type PromotionalConditionsConfirmed = {
  mechanic: PromotionalMechanic | null; audience: PromotionalAudience | null;
  benefitDescription: string | null; conditions: string[]; applicableDays: Weekday[];
  unitCostCents: number | null; maxQuantity: number | null;
  /** `null` = não informado; 0 só quando o proprietário declarou explicitamente que não há custos adicionais. */
  additionalCostsCents: number | null; budgetCapCents: number | null;
  /** Percentual em pontos-base (100 = 1%), somente em DISCOUNT. */
  discountBps?: number;
  /** Preço final do combo em centavos, somente em COMBO. */
  comboPriceCents?: number;
};

export type PromotionalConditionsView = {
  suggestion: PromotionalSuggestion;
  confirmed: PromotionalConditionsConfirmed | null;
};

/** Valores enviados ao salvar. Campos não preenchidos seguem como null; nada é completado automaticamente. */
export type PromotionalConditionsInput = PromotionalConditionsConfirmed & {
  /** O proprietário confirmou mecânica, público, benefício e condições (sugeridos ou editados). */
  suggestionConfirmed: boolean;
  /** Declaração explícita de ausência de custos adicionais. */
  noAdditionalCosts: boolean;
};

export type CampaignReviewView = {
  status: CampaignDisplayStatus; version: number; approvedVersion: number | null;
  startsAt: string; endsAt: string; content: CampaignContentView;
  /** Pendências textuais registradas no rascunho (pendingConfirmations + missingConfirmations). */
  pendingConfirmations: string[];
  /** Motivos de bloqueio calculados pelo backend (códigos ou textos). Lista vazia não autoriza nada por si só. */
  approvalBlockers: string[];
  /** Condições estruturadas de proposta promocional; null em campanhas orgânicas. */
  promotionalConditions: PromotionalConditionsView | null;
  /** Exposição máxima calculada pelo servidor; null quando custos ou quantidade não estão confirmados. */
  financialExposureCents?: number | null;
};

export type PublicCampaignView = {
  restaurantName: string; title: string; message: string;
  benefit: { description: string; conditions: string[] } | null;
  startsAt: string; endsAt: string; availability: PublicAvailability;
};

export type IndicatorsByOrigin = {
  origin: EventOrigin; views: number; comerForaInterest: number; returnIntent: number;
  /** Fração 0–1 calculada no backend; null quando o denominador é zero. */
  interestRate: number | null; returnRate: number | null;
};

export type CampaignIndicatorsView = {
  campaignsActivated: number; firstActivatedAt: string | null;
  secondsToFirstActivation: number | null; disclosureConfirmedAt: string | null;
  byOrigin: IndicatorsByOrigin[];
};

// ---- Rotas reais (PROVISÓRIO até a integração com feat/backend-mvp) ----

/**
 * Dados de uma rota real. Enquanto as leituras do backend não existem nesta branch, as páginas usam
 * `pending-integration`: nada é exibido como real e nenhuma ação fica disponível.
 */
export type RouteData<T> = { state: "pending-integration" } | { state: "ready"; data: T };

/** Divulgação de uma campanha: URL pública absoluta (campaignPublicUrl) e confirmação no salão. */
export type CampaignDisclosureView = {
  title: string; status: CampaignDisplayStatus;
  /** URL absoluta gerada no servidor; null quando APP_URL não está configurada ou a campanha não está no ar. */
  publicUrl: string | null;
  confirmedAt: string | null;
  /** Calculado no backend (getCampaign.canConfirm). */
  canConfirm: boolean;
  /** Motivo derivado dos bloqueios do servidor quando a campanha no ar não pode ser divulgada. */
  unavailableReason?: string;
};
