// Perfis predefinidos dos três restaurantes sintéticos exibidos na demonstração.
// Complementam o catálogo (nome, categoria, tíquete de delivery, participação, salão e histórico vêm de
// demo_partner_restaurants e não são alterados aqui). Usam exatamente o contrato CommercialProfile.
// Tíquete médio no salão: o catálogo não tem o valor, então o cenário declara "Não sei informar" sem criar valor.
// Dificuldades e contexto adicional são premissas sintéticas coerentes com o resumo e as lacunas do catálogo.
import { initialProfile, type CommercialProfile, type PartnerProfile } from "./contracts";

/** Ordem de exibição no catálogo. Outros cenários continuam no banco, mas não são oferecidos. */
export const demoPartnerIds = ["raiz-natural", "sakura-kitchen", "bistro-da-vila"] as const;
export type DemoPartnerId = (typeof demoPartnerIds)[number];

export function isDemoPartner(id: string): id is DemoPartnerId {
  return (demoPartnerIds as readonly string[]).includes(id);
}

const lowDemandGoal = "Aumentar a demanda em períodos de baixo movimento.";

/** Respostas comerciais do cenário; nada aqui substitui campos do catálogo. */
export const demoScenarios: Record<DemoPartnerId, Partial<CommercialProfile>> = {
  "raiz-natural": {
    goal: "Ampliar a divulgação orgânica e a descoberta presencial do restaurante.",
    dine_in_ticket_unknown_declared: true,
    difficulties: "Clientes do delivery conhecem pouco o salão, e a divulgação presencial depende apenas da equipe e do balcão.",
    notes: "Cenário sintético. A equipe pode orientar clientes no caixa e no balcão durante o atendimento. Não há verba para materiais impressos ou mídia paga.",
    budget_cents: 0,
    promotional_preferences: { status: "NONE", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null },
  },
  "sakura-kitchen": {
    goal: "Avaliar a viabilidade de adesão ao Comer Fora, os requisitos oficiais, a capacidade operacional e os custos antes de assumir compromissos.",
    dine_in_ticket_unknown_declared: true,
    difficulties: "Ainda não há clareza sobre os requisitos oficiais de adesão ao Comer Fora nem sobre a capacidade do salão nos horários de maior movimento.",
    notes: "Cenário sintético. O proprietário quer entender requisitos, custos e rotina de atendimento antes de qualquer compromisso. A capacidade presencial ainda não foi medida.",
    budget_cents: null,
    budget_undefined_declared: true,
    promotional_preferences: { status: "NONE", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null },
  },
  "bistro-da-vila": {
    goal: lowDemandGoal,
    low_demand: "Terça e quarta-feira no jantar (premissa sintética do cenário).",
    dine_in_ticket_unknown_declared: true,
    difficulties: "Movimento fraco no salão nas noites de terça e quarta-feira, com parte da equipe ociosa nesses horários.",
    notes: "Cenário sintético. O movimento do salão por dia ainda precisa ser confirmado; o histórico de delivery é sintético e não comprova o movimento presencial.",
    budget_cents: 20_000,
    promotional_preferences: { status: "DEFINED", allowedBenefitTypes: ["DISCOUNT"], additionalDetails: "Desconto máximo informado: 10%.", otherDescription: null },
    // Dados fiéis nos campos apropriados. Com as regras atuais do agente, a restrição composta e os detalhes
    // livres não são interpretados automaticamente: o resultado esperado é um diagnóstico de esclarecimento,
    // não uma campanha promocional. O teto de 10% é declarado, não validado pelo sistema.
    restrictions: "Sem brindes, cortesias ou combos promocionais.",
  },
};

/** Pré-preenchimento do onboarding: catálogo + respostas do cenário, sem inventar valores desconhecidos. */
export function demoPartnerPrefill(partner: PartnerProfile): CommercialProfile {
  const { name, category, delivery_ticket_cents, comer_fora, dine_in } = partner;
  const scenario = isDemoPartner(partner.id) ? demoScenarios[partner.id] : {};
  return initialProfile({ ...scenario, name, category, delivery_ticket_cents, comer_fora, dine_in });
}
