import "server-only";

import type { z } from "zod";

import { canSuggestBenefitTypes, type BenefitType } from "@/lib/commercial/promotional-preferences";
import { evidenceReferences, type AgentInput } from "./context";
import { diagnosisEvidenceLimit, draftHorizonDays, draftLeadDays, toolSchemas, validatedResultSchema, type ToolProposal, type ToolName, type ToolResult } from "./schemas";

type ToolCall = { name?: string; args?: unknown };
type Observation = { receivedType: string; expectedContract: string; valueOrigin: "model" | "backend" };
type FieldIssue = { code: z.ZodIssue["code"]; path: string } & Observation;
type ProseCategory = "external_claim" | "delivery_inference" | "unsupported_metric" | "outcome_promise" | "unauthorized_incentive";
type CommercialCategory = ProseCategory | "evidence" | "strategy" | "cost" | "eligibility" | "schedule" | "restriction" | "promotion";
type CommercialLocation = { field: string; category: CommercialCategory };
type RestrictionContext = {
  campaignKind: "ORGANIC" | "PROMOTIONAL_PROPOSAL";
  interpretation: "UNRECOGNIZED_TEXT" | "MECHANIC_CONFLICT";
};
type Rejection =
  | { stage: "tool_selection"; reason: "NO_TOOL_CALL" | "MULTIPLE_TOOL_CALLS" | "UNKNOWN_TOOL"; recognizedTools?: ToolName[] }
  | { stage: "schema"; failureClass: "schema"; tool: ToolName; fields: FieldIssue[] }
  | ({ stage: "commercial"; failureClass: "commercial_safety"; tool: ToolName; ruleId: string; restrictionContext?: RestrictionContext } & CommercialLocation & Observation);
type Invalid = { issue: string; rejection: Rejection };
export type QualityWarning = {
  ruleId: "NARRATIVE_METRIC_REVIEW"; category: "unsupported_metric"; field: string;
  requiresHumanReview: true;
};
type Validation = { result: ToolResult; qualityWarnings: QualityWarning[] } | Invalid;
export const narrativeReviewConfirmation = "Revisão da narrativa preliminar e de métricas não verificadas";

// As chaves desconhecidas e os valores recebidos nunca entram no feedback ou nos logs.
const toolFields = new Set((
  "diagnosis summary evidence kind ref statement opportunities gaps strategy primary complementary objective rationale " +
  "plan actions action responsible channel timing prerequisites plannedCostCents indicator reviewCriterion followUpQuestions " +
  "outcome campaign title message targetAudience callToAction placement staffGuidance promotionProposal budgetCents durationDays " +
  "benefitTypes benefit audience promotion description proposedConditions missingConfirmations"
).split(" "));

function valueType(value: unknown) {
  return value === undefined ? "missing" : value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
}

function invalidSchema(tool: ToolName, issues: readonly z.ZodIssue[], args: unknown): Invalid {
  const fields = issues.slice(0, 6).map((issue): FieldIssue => {
    const { code, path } = issue;
    const location = path.slice(0, 8).map((part) => {
      if (typeof part === "string" && toolFields.has(part)) return part;
      if (typeof part === "number" && Number.isSafeInteger(part) && part >= 0 && part < 100) return String(part);
      return "*";
    }).join(".") || "$";
    const received = path.slice(0, 8).reduce<unknown>((parent, part) =>
      parent && typeof parent === "object" && Object.hasOwn(parent, part)
        ? (parent as Record<PropertyKey, unknown>)[part] : undefined, args);
    const backendField = location === "campaign" ? "budgetCents" : /^plan\.actions\.\d+$/.test(location) ? "plannedCostCents" : undefined;
    if (issue.code === "unrecognized_keys" && backendField && issue.keys.includes(backendField)) {
      return {
        code, path: location + "." + backendField, valueOrigin: "model",
        receivedType: valueType((received as Record<string, unknown>)[backendField]),
        expectedContract: "Campo exclusivo do backend. Omita no argumento.",
      };
    }
    const expectedContract = issue.code === "invalid_type" ? issue.expected
      : issue.code === "invalid_value" ? "Valor literal ou enum do schema"
        : "Forma e limites declarados no schema da ferramenta";
    return { code, path: location, valueOrigin: "model", receivedType: valueType(received), expectedContract };
  });
  const instructions = fields.map(({ code, path, expectedContract }) => {
    if (path.endsWith(".budgetCents") || path.endsWith(".plannedCostCents")) return path + ": " + expectedContract;
    if (code === "unrecognized_keys") return `${path}: remova os campos extras.`;
    if (code === "invalid_type") return `${path}: preencha com o tipo exigido no schema, inclusive null quando permitido.`;
    if (code === "invalid_value") return `${path}: use um dos valores exatos do schema.`;
    if (code === "too_small" || code === "too_big") return `${path}: respeite tamanho ou faixa do schema.`;
    return `${path}: use o formato do schema (${code}).`;
  });
  return {
    issue: `Corrija a estrutura de ${tool}. ${instructions.join(" ")} Retorne uma chamada completa com todos os campos obrigatórios.`,
    rejection: { stage: "schema", failureClass: "schema", tool, fields },
  };
}

function commercial(tool: ToolName, ruleId: string, issue: string, details: CommercialLocation & {
  received: unknown; valueOrigin?: Observation["valueOrigin"]; failureClass?: "commercial_safety"; restrictionContext?: RestrictionContext;
}): Invalid {
  const { field, category, received, valueOrigin = "model", failureClass = "commercial_safety", restrictionContext } = details;
  return {
    issue, rejection: { stage: "commercial", failureClass, tool, ruleId, field, category, valueOrigin,
      receivedType: valueType(received), expectedContract: issue, ...(restrictionContext ? { restrictionContext } : {}) },
  };
}

// Só para validação: o texto exibido e persistido não é alterado. NFKC unifica formas de compatibilidade,
// caracteres de formatação invisíveis (zero-width, hífen suave, BOM, seletores de variação) são removidos
// e espaços Unicode viram um espaço simples, para que "des\u200Bconto" seja lido como "desconto".
const invisible = /[\p{Cf}\u034F\u115F\u1160\u3164\uFE00-\uFE0F\u180B-\u180D]/gu;
const normalized = (value: string) => value.normalize("NFKC").replace(invisible, "").normalize("NFD")
  .replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/gu, " ").trim();
// Redução de cobrança equivalente a desconto, inclusive sem a palavra "desconto". Conservador: qualquer
// instrução de cobrar menos do cliente conta como incentivo, também em campanhas ORGANIC com promotion null.
const chargeReductionSource = String.raw`abat\w*|(?:reduz|diminu|baix|rebaix|cort|abaix)\w* (?:\w+ ){0,3}(?:precos?|valor(?:es)?|contas?|cobrancas?|tarifas?|taxas?|cardapio)|(?:precos?|valor(?:es)?|contas?|cobrancas?) (?:pela metade|reduzid\w*|mais baix\w*|menor(?:es)?|especia(?:l|is)|promociona(?:l|is))|metade (?:do|da) (?:preco|valor|conta)|pag\w* (?:so|apenas|somente|menos|metade)\b|(?:uma |so |apenas |somente )?parte da conta|(?:nao|sem|deixar de) cobr\w*|isent\w*|isencao|perdo\w* (?:a |o )?(?:conta|valor|taxa)|abon\w* (?:a |o )?(?:conta|valor|taxa)|conta (?:mais )?barata|preco camarada`;
const chargeReduction = new RegExp(String.raw`\b(?:${chargeReductionSource})\b`);
const promotionalLanguage: ReadonlyArray<readonly [BenefitType, RegExp]> = [
  ["DISCOUNT", new RegExp(String.raw`\b(?:descont\w*|abatimento|cashback|meia[ -]entrada|${chargeReductionSource})\b`)],
  ["COURTESY", /\b(cortesia\w*|gratuit\w*|gratis|brinde\w*|de graca|sem cobrar|por nossa conta|ganhe um[ a]?|item extra)\b/],
  ["TWO_FOR_ONE", /\b(2\s*(?:por|x|pague)\s*1|dois (?:por um|pelo preco de um)|leve dois.{0,24}pague um)\b/],
  ["COMPANION", /\b(acompanhante\w*|quem vier acompanhado|traga um amigo)\b/],
  ["RETENTION", /\b(proxima visita|na volta|ao voltar|quem voltar|clientes recorrentes|fidelidade|selos|recompensa\w*)\b/],
  ["COMBO", /\b(combo\w*|pacote promocional)\b/],
];
const externalOperation = /\b(?:reserva|adesao|resgate|fila|cupom|voucher|selo|recompensa|pagamento|beneficio|oferta) (?:oficial )?(?:ja |foi |esta )*(?:confirmad[ao]|ativad[ao]|disponivel|efetuad[ao]|validad[ao]|emitid[ao]|realizad[ao])\b|\b(?:campanha (?:foi |esta )?(?:publicada|ativada)|(?:orcamento|gasto) (?:ja |foi |esta )*(?:aprovado|autorizado|comprometido))\b/;
const unsupported = /https?:|www\.|\b(?:confirmamos|ativamos|criamos|emitimos|reservamos|validamos|publicamos|integramos)\b|\b(?:reserve (?:agora|sua mesa)|resgate (?:agora|no aplicativo)|garantimos (?:a |sua |seu )?(?:reserva|resgate|adesao)|integracao oficial ativa|integrad[ao]s? (?:ao|com o) (?:app|aplicativo|ifood))\b/;
const officialIncentive = /\b(?:cupom|cupons|vouchers?|beneficios?|ofertas?) oficia(?:l|is)\b/;
// Mesmo vocabulário de officialIncentive (singular e plural): consultar não afirma que o benefício existe.
const officialConsultation = /^(?:consultar|verificar|confirme|verifique|consulte) (?:a disponibilidade de|se (?:existe|existem|ha)) (?:um |uma )?(?:cupom|cupons|vouchers?|beneficios?|ofertas?) oficia(?:l|is)(?: (?:nos? canais oficiais|no aplicativo oficial))?[.?]?$/;
const spelledMetric = /\b(?:dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|vinte|trinta|quarenta|cinquenta|cem|cento|duzentos|trezentos|mil|milhao|milhoes)\s+(?:de\s+)?(?:nov[oa]s? |adicionais? )?(pedidos|clientes|visitas|reservas|vendas|conversoes|adesoes|visualizacoes|resgates|reais|centavos|por dia|por cento|pontos[ -]base|pontos percentuais)\b/g;
const observedChange = /\b(?:ja (?:aumentou|cresceu)|alta demanda no salao comprovada)\b/;
const measurementQuestion = /^(?:a confirmar|verificar|investigar|medir|ainda nao se sabe) se [^.!?;,]+[.!?]?$/;
const outcomePromise = /\b(?:garantia de|dobrarao?|triplicarao?|duplicarao?|(?:lucro|retorno|receita|vendas|visitas|conversao) garantid[oa]s?|garant(?:e|em|imos|ira|irao) (?:\w+ ){0,5}(?:lucro|retorno|receita|faturamento|vendas|visitas|conversao|clientes)|(?:tera|terao) (?:mais|maior) (?:lucro|retorno|receita|faturamento|vendas|visitas|conversao|clientes)|(?:vai|vao|ira|irao) (?:necessariamente )?(?:aumentar|elevar|crescer|gerar|trazer|dobrar|triplicar|duplicar) (?:\w+ ){0,5}(?:lucro|retorno|receita|faturamento|vendas|visitas|conversao|clientes))\b/;
const explicitNoPromise = /^nao ha garantia de (?:lucro|retorno|receita|faturamento|vendas|visitas|conversao)[.!]?$/;
const proposesIncentive = /\b(?:oferec\w*|conced\w*|distribu\w*|dar|ganhe|receba|inclu[ai]\w*|lance|aplique|teste|proponha|sugiro)\b.{0,50}\b(?:descont\w*|cortesia\w*|brinde\w*|gratis|combo\w*|cashback|dois por um|2 por 1|degustac(?:ao|oes)|cupom|cupons|vouchers?|premios?)\b/;
const numericValue = /\p{N}+(?:[.,]\p{N}+)*/gu;
// Exceções de DIAGNOSIS_INCENTIVE por gramática positiva: a linha inteira precisa corresponder a uma das
// formas abaixo, sem nada antes ou depois. Qualquer outra redação (cláusula extra, segunda frase, "!",
// números, cliente como alvo, verbo de execução) cai na rejeição padrão. Em caso de dúvida, rejeitar.
const incentiveNoun = String.raw`(?:incentivos?|beneficios?|descontos?|cortesias?|brindes?|degustac(?:ao|oes)|combos?|promoc(?:ao|oes))`;
const incentiveList = String.raw`(?:nenhum[a]? )?${incentiveNoun}(?:(?:, | ou | e | nem )(?:nenhum[a]? )?${incentiveNoun})*`;
const article = String.raw`(?:(?:as|os|a|o) )?`;
const decisionSubject = String.raw`(?:preferencias promocionais|restricoes promocionais|orcamento promocional|orcamento)`;
const subjects = String.raw`${article}${decisionSubject}(?: e ${article}${decisionSubject})?`;
const reviewVerb = String.raw`(?:confirmar|definir|registrar|revisar|documentar)`;
const withOwner = String.raw`com o proprietario`;
const beforeConsidering = String.raw`(?: antes de (?:considerar|avaliar) (?:qualquer )?${incentiveList})?`;
const laterMoment = String.raw`(?: (?:no futuro|depois da adesao|apos a adesao))?`;
const diagnosticGrammar = {
  /** "Não oferecer descontos nem cortesias até confirmar o orçamento com o proprietário." */
  negation: new RegExp(String.raw`^nao (?:oferecer|conceder|distribuir|dar|incluir|aplicar|lancar|prometer|anunciar|criar|propor) ${incentiveList}(?: (?:ate|antes de) (?:o proprietario )?${reviewVerb} ${subjects}(?: ${withOwner})?)?\.?$`),
  /** "Confirmar com o proprietário as preferências promocionais e o orçamento antes de considerar descontos." */
  ownerDecision: new RegExp(String.raw`^(?:${reviewVerb} ${withOwner} ${subjects}|${reviewVerb} ${subjects} ${withOwner}|registrar a decisao do proprietario sobre ${subjects})${beforeConsidering}\.?$`),
  /** "O proprietário deseja definir preferências promocionais para avaliar cortesias no futuro?" */
  ownerQuestion: new RegExp(String.raw`^(?:o proprietario (?:deseja|quer|pretende) ${reviewVerb} ${subjects}(?: para (?:avaliar|considerar) ${incentiveList}${laterMoment})?|(?:considerando|com base n[oa]s?) ${subjects}(?: declarad[oa]s?)?, faz sentido (?:avaliar|considerar) ${incentiveList}${laterMoment})\?$`),
} as const;
// Verbos de execução (formas verbais, não substantivos como "critério" ou "serviço").
const executionVerb = String.raw`(?:oferec(?:er|a|e|am|em|endo|emos)|conced(?:er|a|e|am|em|endo)|distribu(?:ir|a|i|am|em|indo|imos)|dar|dando|ganh(?:ar|e|em|ando)|receb(?:er|a|e|am|em|endo)|inclu(?:ir|a|i|am|indo)|lanc(?:ar|ando)|lanc[ea]m?|aplic(?:ar|ando)|apliqu(?:e|em)|test(?:ar|e|em|ando)|prop(?:or|onha|onham|ondo|oe|omos)|suger(?:ir|indo)|sugir(?:a|am|o)|disponibiliz(?:ar|e|em|ando)|serv(?:ir|indo)|sirv(?:a|am)|entreg(?:ar|ando)|entregu(?:e|em)|implement(?:ar|e|em|ando)|execut(?:ar|e|em|ando)|inici(?:ar|e|em|ando)|cri(?:ar|e|em|ando)|anunci(?:ar|e|em|ando)|divulg(?:ar|ando)|divulgu(?:e|em)|promov(?:er|a|e|am|endo)|realiz(?:ar|e|em|ando)|liber(?:ar|e|em|ando)|autoriz(?:ar|e|em|ando)|permit(?:ir|a|e|am|em|indo)|ativ(?:ar|e|em|ando)|bonific(?:ar|ando)|bonifiqu(?:e|em)|present(?:ear|eie|eando)|us(?:ar|e|em|ando)|utiliz(?:ar|e|em|ando)|garant(?:ir|a|e|am|indo))`;
const benefitTerm = String.raw`(?:descont\w*|abatimento|cortesia\w*|brinde\w*|gratis|gratuit\w*|combo\w*|cashback|dois por um|2 por 1|degustac(?:ao|oes)|cupom|cupons|vouchers?|premios?|bonus|isencao)`;
const executesBenefit = new RegExp(String.raw`\b${executionVerb}\b(?<gap>.{0,50}?)\b${benefitTerm}\b`, "g");
const negatedBefore = /\b(?:nao|sem|nunca|evitar|impede\w*|impedem|veda\w*|nem)\s+$/;
const negatingGap = /\b(?:sem|nao|nem|em vez de|ao inves de)\b/;
/** Instrução não negada de executar benefício ou reduzir cobrança, em qualquer cláusula da linha. */
function instructsIncentive(line: string) {
  for (const match of line.matchAll(executesBenefit)) {
    if (negatedBefore.test(line.slice(0, match.index)) || negatingGap.test(match.groups?.gap ?? "")) continue;
    return true;
  }
  for (const match of line.matchAll(new RegExp(chargeReduction.source, "g"))) {
    if (/^(?:nao|sem|deixar de) cobr/.test(match[0])) return true;
    if (!negatedBefore.test(line.slice(0, match.index))) return true;
  }
  return false;
}
const informationSubject = /\b(?:orcamento|preferencias?|restricoes?|capacidade|custos?)\b/;
const spelledAmount = /\b(?:dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|quarenta|cinquenta|cem|mil|metade|dobro|por cento)\b/;
const informationRisk = new RegExp(String.raw`\b${executionVerb}\b|\b(?:clientes?|consumidor\w*|visitantes?|mesas?|acompanhantes?|publico|pessoas|cupo\w*|voucher\w*|premio\w*|oficia\w*|selo\w*|resgat\w*)\b`);
/** Pergunta que só pede informação sobre orçamento, preferências, restrições, capacidade ou custos. */
function isInformationQuestion(line: string) {
  const body = line.slice(0, -1);
  return line.endsWith("?") && !/[.!?;:]/.test(body) && informationSubject.test(line) && !informationRisk.test(line)
    && !chargeReduction.test(line) && !/\p{N}/u.test(line) && !spelledAmount.test(line);
}
function diagnosisIncentiveFlagged(line: string, field: string, mentionsIncentive: boolean) {
  if (/^plan\.actions\./.test(field)) {
    return (proposesIncentive.test(line) || mentionsIncentive || instructsIncentive(line))
      && !diagnosticGrammar.negation.test(line) && !diagnosticGrammar.ownerDecision.test(line);
  }
  if (/^plan\.followUpQuestions\./.test(field)) {
    return (proposesIncentive.test(line) || mentionsIncentive || instructsIncentive(line))
      && !diagnosticGrammar.ownerQuestion.test(line) && !diagnosticGrammar.negation.test(line) && !isInformationQuestion(line);
  }
  return instructsIncentive(line);
}
const metricUnit = /^\s*(?:nov[oa]s? |adicionais? )?(?:clientes?|pedidos?|visitas?|reservas?|vendas?|convers(?:ao|oes)|ades(?:ao|oes)|visualizac(?:ao|oes)|resgates?|reais?|centavos|por cento|pontos[ -]base|pontos percentuais)\b|^\s*%/;
const moneyLabel = /\b(?:(?:receita|faturamento|lucro|ticket medio|tiquete medio|orcamento(?: promocional)?|custo(?: incremental)?|preco|desconto|consumo minimo|gasto minimo)(?:\s+(?:de|em|foi de|chegou a)|\s*[:=])|custa(?:m|ra)?|cobramos)\s*$/;
const metricLabel = /\b(?:taxa de \w+|recorrencia|crescimento|clientes|pedidos|visitas|reservas|vendas|conversoes|adesoes|visualizacoes|resgates)(?:\s+(?:de|em|foi de|chegou a)|\s*[:=])\s*$/;
const moneyUnit = /^\s*(?:reais?|centavos)\b/;
const observedMetric = /\b(?:registrou|registraram|registramos|registrad[ao]s?|recebe|recebeu|receberam|atende|atendeu|atenderam|teve|tivemos|vendeu|vendemos|faturou|faturamos|converteu|atingiu|observad[ao]s?|medid[ao]s?|foi de|chegou a)\b/;
const proposedMetric = /\b(?:meta|proposta|hipotese|projecao|previsao|estimar|estimativa|estima-se|a confirmar)\b/;
const assertedOutcome = /\b(?:vai|vao|ira|irao) (?:gerar|aumentar|alcancar|elevar|trazer|dobrar|triplicar)\b/;
const cadenceUnit = /^\s*(?:minutos?|horas?|dias?|semanas?|vez(?:es)?)\b/;
const reportedCadence = /^(?:atualmente|em media)\b/;
const publicCopyField = /^campaign\.(?:title|message|targetAudience)$/;
const measuredOrCommercialField = /^campaign\.promotionProposal\./;
const diagnosticNarrative = /^(?:diagnosis\.|strategy\.|plan\.)/;
const promotionalBudgetZero = /\borcamento promocional\b(?:\s+(?:e de|e|de|esta em)|:)?\s+(?:r\$\s*)?(?:0(?:[.,]00)?(?:\s+reais)?|zero)\b(?![.,]\s*\d)/;
const declaredMoney = /\b(orcamento promocional|(?:ticket|tiquete)(?: medio)? (?:presencial|(?:no|do) salao|(?:de|do) delivery))(?: (?:declarado|informado))?(?:\s+(?:e de|e|de|esta em)|:)?\s+r\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?(?![\p{L}\p{N}%]|[.,]\s*\p{N})/gu;
const deliveryInference = /\bdelivery\b.{0,100}\b(?<!nao )(?:comprova|prova|demonstra|confirma|garante)\b.{0,100}\b(?:salao|presencial)\b/;
const paidAction = /\b(?:midia paga|trafego pago|impulsionar|pagar por|contratar|comprar|imprimir (?:novos? |novas? )?(?:folhetos|cartazes|materiais)|(?:criar|produzir|confeccionar) (?:\w+ ){0,4}(?:folhetos|cartazes|impressos|material impresso|material de orientacao))\b/;
const simplePromotionRestriction = /^sem (?:(desconto|cortesia|brinde|combo)s?|incentivos?|beneficios?|promocao|promocoes)(?: promociona(?:l|is))?(?: (?:(?:nos?|aos?) (?:fim|fins|final|finais) de semana|(?:nos|aos) (?:sabados(?: e domingos)?|domingos)))?[.!]?$/;
// A lista só contém mecânicas claramente distintas da modalidade proibida.
const disjointBenefits = new Map<string, readonly string[]>([
  ["desconto", ["COURTESY"]],
  ["cortesia", ["DISCOUNT"]],
  ["brinde", ["DISCOUNT"]],
  ["combo", ["DISCOUNT", "COURTESY"]],
]);
const mechanicTypes = { DISCOUNT: "DISCOUNT", COURTESY: "COURTESY", TWO_FOR_ONE: "TWO_FOR_ONE", COMBO: "COMBO", TASTING: "OTHER" } as const;
const dayMs = 86_400_000;

type DraftCampaign = Extract<ToolResult, { tool: "create_campaign_draft" }>["args"]["campaign"];

const parsePromotionRestriction = (text: string) => simplePromotionRestriction.exec(normalized(text));

/** Only remove campaign generation when every campaign is already prohibited by the existing rules. */
export function availableToolNames(input: AgentInput): ToolName[] {
  const { comer_fora, dine_in, restrictions } = input.profile;
  const diagnosisOnly = comer_fora !== "YES" || dine_in !== "YES"
    || Boolean(restrictions && !parsePromotionRestriction(restrictions));
  return diagnosisOnly ? ["save_diagnosis"] : ["save_diagnosis", "create_campaign_draft"];
}

function restrictionAllows(restrictions: string | null, campaign: DraftCampaign) {
  if (!restrictions) return true;
  const prohibition = parsePromotionRestriction(restrictions);
  if (!prohibition) return false;
  if (campaign.kind === "ORGANIC") return true;
  // A janela é provisória e o plano não garante as datas em que um benefício se aplica.
  const benefit = campaign.promotionProposal?.benefit;
  return benefit !== undefined && (disjointBenefits.get(prohibition[1])?.includes(benefit) ?? false);
}

function copyTexts(campaign: DraftCampaign) {
  return [campaign.title, campaign.message, campaign.targetAudience, campaign.placement, campaign.staffGuidance];
}

type ProseField = { field: string; value: string };

// Closed factual frames: a known amount is not exempted merely because its label is present.
// Commas, colons and semicolons do not split a sentence, so appended commercial clauses cannot hide.
const factualMoneySentence = /^(?:(?:o |a )?@(?: (?:esta |foi |e )?(?:declarad[oa]|informad[oa]|definid[oa]|registrad[oa]))?|(?:o perfil|o proprietario) (?:declara|informa) @)(?:, conforme (?:declarad[oa]|informad[oa]) no perfil)?\.?$/;
function omitGroundedMoney(clause: string, input: AgentInput, factualOnly = false) {
  const omitKnown = (text: string) => text.replace(declaredMoney, (match, label: string, reais: string, centavos?: string) => {
    const expected = label === "orcamento promocional" ? input.authorizedResources.budgetCents
      : label.endsWith("delivery") ? input.profile.delivery_ticket_cents : input.profile.dine_in_ticket_cents;
    const amount = Number(reais.replaceAll(".", "")) * 100 + Number(centavos ?? 0);
    return amount === expected ? "" : match;
  });
  if (!factualOnly) return omitKnown(clause); // Existing metric grounding remains unchanged.
  return clause.split(/(?<=[.!?])\s+/).map(sentence => {
    if ([...sentence.matchAll(declaredMoney)].length !== 1) return sentence;
    const skeleton = sentence.replace(declaredMoney, "@");
    return factualMoneySentence.test(skeleton) ? omitKnown(sentence) : sentence;
  }).join(" ");
}

// Escopo de qualidade: não inclui ações, copy nem condições promocionais.
const reviewableNarrative = /^(?:diagnosis\.(?:summary|opportunities\.\d+|gaps\.\d+)|strategy\.(?:objective|rationale))$/;

function contradictsKnownMoney(line: string, input: AgentInput) {
  for (const [, label, reais, centavos] of line.matchAll(declaredMoney)) {
    const expected = label === "orcamento promocional" ? input.authorizedResources.budgetCents
      : label.endsWith("delivery") ? input.profile.delivery_ticket_cents : input.profile.dine_in_ticket_cents;
    const amount = Number(reais.replaceAll(".", "")) * 100 + Number(centavos ?? 0);
    if (expected !== null && amount !== expected) return true;
  }
  return promotionalBudgetZero.test(line) && input.authorizedResources.budgetCents !== null
    && input.authorizedResources.budgetCents !== 0;
}

// Percentages and fractions of the price are commercial conditions even without numeric digits.
const benefitRatio = /\b(?:por cento|metade (?:do|da) (?:valor|preco|conta)|(?:descont\w*|precos?|valor(?:es)?|contas?) (?:pela |por |de )?metade|(?:valor|desconto) integral|integralmente (?:como|em) desconto|(?:esse|este|mesmo|tal|referido) valor)\b/;
// Uma oferta concreta com percentual/preço é termo comercial, não apenas qualidade de prosa.
function proposesUnapprovedTerms(line: string, field: string, input: AgentInput, campaign?: DraftCampaign) {
  // Only internal narrative can quote verified, explicitly labelled profile amounts.
  // Executable actions, public copy and promotional terms retain the original strict check.
  const mentionedTypes = promotionalLanguage.filter(([, rule]) => rule.test(line)).map(([type]) => type);
  const mentionsCommercialBenefit = mentionedTypes.some(type => type !== "RETENTION" && type !== "COMPANION");
  if (campaign && (mentionsCommercialBenefit || proposesIncentive.test(line)) && benefitRatio.test(line)) return true;
  const authorizedPromotion = campaign?.kind === "PROMOTIONAL_PROPOSAL" && campaign.promotionProposal !== null
    && input.authorizedResources.budgetCents !== 0
    && mentionedTypes.every(type => campaign.promotionProposal!.benefitTypes.includes(type))
    && canSuggestBenefitTypes(input.profile.promotional_preferences, mentionedTypes);
  const checked = reviewableNarrative.test(field) && authorizedPromotion ? omitGroundedMoney(line, input, true) : line;
  // Benefit mention alone tightens only promotional drafts; diagnosis and organic retain the prior offer-verb check.
  return (proposesIncentive.test(checked) || (campaign?.kind === "PROMOTIONAL_PROPOSAL" && mentionsCommercialBenefit)) && [...checked.matchAll(numericValue)].some(({ 0: value, index }) => {
    const before = checked.slice(0, index);
    const after = checked.slice(index + value.length);
    return moneyLabel.test(before) || moneyUnit.test(after) || /\$\s*$/.test(before) || /^\s*%/.test(after);
  });
}

function hasUnsupportedMetric(line: string, field: string, input: AgentInput) {
  const publicCopy = publicCopyField.test(field);
  const internalContext = diagnosticNarrative.test(field);
  return line.split(/(?<=[.!?;])\s+/).some((clause) => {
    let metricText = internalContext ? omitGroundedMoney(clause, input) : clause;
    if (promotionalBudgetZero.test(metricText)) {
      if (!internalContext || input.authorizedResources.budgetCents !== 0) return true;
      metricText = metricText.replace(promotionalBudgetZero, "");
    }
    if (observedChange.test(clause) && !measurementQuestion.test(clause)) return true;
    if (metricText.includes("$")) return true;
    // Em texto interno, quantidades não implicam medição nem resultado.
    const strictPerformance = publicCopy || measuredOrCommercialField.test(field);
    const makesPerformanceClaim = (before: string, after: string) =>
      strictPerformance || observedMetric.test(before) || observedMetric.test(after) || assertedOutcome.test(before)
      || (metricLabel.test(before) && !proposedMetric.test(clause));
    for (const { 0: value, index } of metricText.matchAll(numericValue)) {
      const before = metricText.slice(0, index);
      const after = metricText.slice(index + value.length);
      if (moneyUnit.test(after) || moneyLabel.test(before)) return true;
      if ((metricUnit.test(after) || metricLabel.test(before)) && makesPerformanceClaim(before, after)) return true;
      if (cadenceUnit.test(after) && (publicCopy || reportedCadence.test(before))) return true;
    }
    for (const { 0: phrase, 1: unit, index } of metricText.matchAll(spelledMetric)) {
      if (moneyUnit.test(unit) || makesPerformanceClaim(metricText.slice(0, index), metricText.slice(index + phrase.length))) return true;
    }
    return false;
  });
}

function validateProse(result: ToolResult, input: AgentInput): Invalid | { qualityWarnings: QualityWarning[] } {
  const qualityWarnings: QualityWarning[] = [];
  const { diagnosis, strategy, plan } = result.args;
  const entries = (field: string, values: string[]): ProseField[] =>
    values.map((value, index) => ({ field: field + "." + index, value }));
  const fields: ProseField[] = [
    { field: "diagnosis.summary", value: diagnosis.summary },
    ...entries("diagnosis.opportunities", diagnosis.opportunities),
    ...entries("diagnosis.gaps", diagnosis.gaps),
    { field: "strategy.objective", value: strategy.objective },
    { field: "strategy.rationale", value: strategy.rationale },
    ...plan.actions.flatMap((action, index) => {
      const field = "plan.actions." + index + ".";
      return [
        { field: field + "action", value: action.action },
        { field: field + "timing", value: action.timing },
        { field: field + "channel", value: action.channel },
        { field: field + "indicator", value: action.indicator },
        ...entries(field + "prerequisites", action.prerequisites),
      ];
    }),
    { field: "plan.reviewCriterion", value: plan.reviewCriterion },
    ...entries("plan.followUpQuestions", plan.followUpQuestions),
  ];
  if (result.tool === "create_campaign_draft") {
    const { campaign } = result.args;
    for (const field of ["title", "message", "targetAudience", "placement", "staffGuidance"] as const) {
      fields.push({ field: "campaign." + field, value: campaign[field] });
    }
    const proposal = campaign.promotionProposal;
    if (proposal) fields.push(
      { field: "campaign.promotion.benefit", value: proposal.description },
      ...entries("campaign.promotionProposal.proposedConditions", proposal.proposedConditions),
      ...entries("campaign.promotionProposal.missingConfirmations", proposal.missingConfirmations),
    );
  }

  for (const { field, value } of fields) {
    const line = normalized(value);
    const reject = (ruleId: string, category: ProseCategory, guidance: string) =>
      commercial(result.tool, ruleId, field + ": " + guidance, {
        field, category, received: value, failureClass: "commercial_safety",
      });
    if (externalOperation.test(line) || unsupported.test(line) || (officialIncentive.test(line) && !officialConsultation.test(line))) {
      return reject("EXTERNAL_CLAIM", "external_claim", "Remova links e alegações de execução ou integração. Oriente consulta aos canais oficiais quando pertinente.");
    }
    if (deliveryInference.test(line)) return reject("DELIVERY_INFERENCE", "delivery_inference", "Use delivery somente como evidência desse canal. Expresse o efeito presencial como hipótese ou pergunta.");
    if (outcomePromise.test(line) && !explicitNoPromise.test(line)) return reject("UNVERIFIABLE_PROSE", "outcome_promise", "Formule o resultado como objetivo ou hipótese a avaliar. Use um sinal de acompanhamento sem prometer impacto.");
    if (contradictsKnownMoney(line, input)) {
      return reject("PROFILE_CONTRADICTION", "unsupported_metric", "Corrija o valor: ele contradiz uma informação monetária conhecida do perfil autorizado.");
    }
    if (proposesUnapprovedTerms(line, field, input, result.tool === "create_campaign_draft" ? result.args.campaign : undefined)) {
      return reject("UNAUTHORIZED_COMMERCIAL_TERMS", "unauthorized_incentive", "Não defina preço ou percentual de benefício: condições comerciais exigem confirmação do proprietário.");
    }
    if (hasUnsupportedMetric(line, field, input)) {
      if (reviewableNarrative.test(field)) {
        qualityWarnings.push({ ruleId: "NARRATIVE_METRIC_REVIEW", field, category: "unsupported_metric", requiresHumanReview: true });
      } else {
        return reject("UNVERIFIABLE_PROSE", "unsupported_metric",
          "Use evidência canônica para resultados observados e valores declarados. Rotule metas e hipóteses internas. Descreva indicadores como sinais a acompanhar e mantenha termos de oferta sem valores não autorizados. Registre a cadência em plan.actions[].timing.");
      }
    }

    // DIAGNOSIS_INCENTIVE conforme a finalidade do campo. plan.actions é estrito (só a gramática fechada abre
    // exceção). Perguntas podem pedir informação sobre orçamento e preferências, sem recomendar oferta.
    // Textos descritivos (resumo, oportunidades, lacunas, estratégia, critério) podem citar restrições,
    // riscos e avaliações futuras, mas não instruir a execução de um benefício.
    const mentionsIncentive = promotionalLanguage.some(([type, rule]) => type !== "RETENTION" && type !== "COMPANION" && rule.test(line))
      || /\b(?:degustac(?:ao|oes)|cupom|cupons|vouchers?|premios?)\b/.test(line);
    if (result.tool === "save_diagnosis" && !officialConsultation.test(line) && diagnosisIncentiveFlagged(line, field, mentionsIncentive)) {
      const categories = promotionalLanguage.filter(([, rule]) => rule.test(line)).map(([type]) => type);
      if (input.authorizedResources.budgetCents === 0 || !canSuggestBenefitTypes(input.profile.promotional_preferences, categories)
        || /\b(?:degustac(?:ao|oes)|cupom|cupons|vouchers?|premios?)\b/.test(line)) {
        return reject("DIAGNOSIS_INCENTIVE", "unauthorized_incentive", "Remova o incentivo sem respaldo. Sugira comunicação orgânica ou pergunte sobre preferências sem oferecer um benefício.");
      }
    }
  }
  return { qualityWarnings };
}

export function validateToolCalls(calls: readonly ToolCall[], input: AgentInput): Validation {
  if (calls.length !== 1) return {
    issue: calls.length === 0
      ? "Nenhuma chamada foi recebida. Retorne exatamente uma chamada, com argumentos completos e frases concisas."
      : "Foram recebidas múltiplas chamadas. Escolha exatamente uma ferramenta terminal e retorne apenas essa chamada.",
    rejection: {
      stage: "tool_selection", reason: calls.length === 0 ? "NO_TOOL_CALL" : "MULTIPLE_TOOL_CALLS",
      recognizedTools: (Object.keys(toolSchemas) as ToolName[]).filter((name) => calls.some((call) => call.name === name)),
    },
  };
  const call = calls[0];
  const parsed = call.name === "save_diagnosis"
    ? { tool: call.name, args: toolSchemas.save_diagnosis.safeParse(call.args) } as const
    : call.name === "create_campaign_draft"
      ? { tool: call.name, args: toolSchemas.create_campaign_draft.safeParse(call.args) } as const : null;
  if (!parsed) return {
    issue: "Escolha save_diagnosis ou create_campaign_draft. Use exatamente o nome declarado.",
    rejection: { stage: "tool_selection", reason: "UNKNOWN_TOOL" },
  };
  if (!parsed.args.success) return invalidSchema(parsed.tool, parsed.args.error.issues, call.args);
  const proposal = { tool: parsed.tool, args: parsed.args.data } as ToolProposal;
  return buildValidatedResult(proposal, input);
}

// Única montagem de saída: usa somente a projeção autorizada e uma referência fixa.
// A proposta é validada novamente para proteger chamadas diretas a esta função.
export function buildValidatedResult(proposal: ToolProposal, input: AgentInput): Validation {
  const schemaCheck = toolSchemas[proposal.tool].safeParse(proposal.args);
  if (!schemaCheck.success) return invalidSchema(proposal.tool, schemaCheck.error.issues, proposal.args);
  if (proposal.tool === "create_campaign_draft" && (input.profile.comer_fora !== "YES" || input.profile.dine_in !== "YES")) {
    const field = input.profile.comer_fora !== "YES" ? "profile.comer_fora" : "profile.dine_in";
    return commercial(proposal.tool, "CAMPAIGN_ELIGIBILITY",
      "O perfil exige diagnóstico. Use save_diagnosis com preparação ou esclarecimento, sem alegar verificação oficial.",
      { field, category: "eligibility", received: input.profile.comer_fora !== "YES" ? input.profile.comer_fora : input.profile.dine_in, valueOrigin: "backend" });
  }
  const references = evidenceReferences(input);
  const refs = ["profile.comer_fora", "profile.dine_in", "profile.goal", "profile.difficulties",
    "authorizedResources.budgetCents", "profile.promotional_preferences", proposal.args.strategy.primary,
    "profile.low_demand", "profile.dine_in_ticket_cents", "profile.notes", "responses.goal"];
  const evidence = [...new Set(refs)].flatMap((ref) => {
    const source = references.get(ref);
    return source ? [{ ref, ...source }] : [];
  }).slice(0, diagnosisEvidenceLimit);
  const diagnosis = { ...proposal.args.diagnosis, evidence };
  const strategy = { ...proposal.args.strategy, complementary: [] };
  const plan = { ...proposal.args.plan, actions: proposal.args.plan.actions.map((action) => ({
    ...action, plannedCostCents: null,
  })) };
  let result: ToolResult;
  if (proposal.tool === "save_diagnosis") {
    result = { tool: proposal.tool, args: { diagnosis, strategy, plan, outcome: proposal.args.outcome } };
  } else {
    const { title, message, durationDays, promotion } = proposal.args.campaign;
    const reference = Date.parse(input.referenceAt);
    const start = reference + draftLeadDays * dayMs;
    const end = start + durationDays * dayMs;
    if (!(start >= reference && end > start && end <= reference + draftHorizonDays * dayMs)
      || !Number.isFinite(new Date(end).getTime())) {
      return commercial(proposal.tool, "CAMPAIGN_WINDOW", "Não foi possível calcular uma janela provisória a partir da referência da análise.",
        { field: "referenceAt", category: "schedule", received: input.referenceAt, valueOrigin: "backend" });
    }
    const benefitTypes: BenefitType[] = promotion ? [mechanicTypes[promotion.benefit]] : [];
    if (promotion?.audience === "COMPANION") benefitTypes.push("COMPANION");
    if (promotion?.audience === "RETURNING") benefitTypes.push("RETENTION");
    const benefitLabels = { DISCOUNT: "Desconto", COURTESY: "Cortesia", TWO_FOR_ONE: "Dois por um", COMBO: "Combo", TASTING: "Degustação" };
    const audiences = { GENERAL: "Visitantes do salão", COMPANION: "Acompanhantes", RETURNING: "Clientes em retorno" };
    const pending = promotion
      ? ["Benefício e condições", "Restrições do proprietário e dias de aplicação", "Vigência", "Custo unitário e custos adicionais", "Quantidade e exposição máxima", "Orçamento e viabilidade"]
      : ["Vigência", "Recursos e capacidade de execução"];
    const promotionProposal = promotion ? {
      ...promotion, benefitTypes,
      description: promotion.benefit === "TASTING" ? input.profile.promotional_preferences?.otherDescription ?? "Degustação"
        : benefitLabels[promotion.benefit],
      proposedConditions: ["Condições comerciais pendentes de definição e confirmação pelo proprietário."],
      missingConfirmations: pending,
    } : null;
    result = { tool: proposal.tool, args: { diagnosis, strategy, plan, campaign: {
      title, message, kind: promotion ? "PROMOTIONAL_PROPOSAL" : "ORGANIC",
      targetAudience: audiences[promotion?.audience ?? "GENERAL"],
      callToAction: promotion?.audience === "RETURNING" ? "RETURN_INTENT" : "COMER_FORA_INTEREST",
      placement: "Canal proposto no plano; confirmar disponibilidade",
      staffGuidance: "Rascunho privado. Confirmar recursos, condições e aprovação antes de divulgar.",
      promotionProposal, pendingConfirmations: pending,
      budgetCents: 0, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(),
    } } };
  }
  // Mantém o contrato de persistência completo e independente do contrato do modelo.
  const persisted = validatedResultSchema.safeParse(result);
  if (!persisted.success) return commercial(proposal.tool, "RESULT_CONTRACT", "O resultado não corresponde ao contrato de persistência.",
    { field: "$", category: "evidence", received: undefined, valueOrigin: "backend" });
  return validateCommercialResult(persisted.data, input);
}

export function validateCommercialResult(result: ToolResult, input: AgentInput): Validation {
  const { diagnosis, strategy, plan } = result.args;
  const actionTexts = plan.actions.flatMap((action) => [action.action, action.channel, action.timing, action.indicator, ...action.prerequisites]);
  const proseIssue = validateProse(result, input);
  if ("issue" in proseIssue) return proseIssue;
  const { qualityWarnings } = proseIssue;
  const accepted = (): Validation => {
    if (qualityWarnings.length && result.tool === "create_campaign_draft") {
      result.args.campaign.pendingConfirmations = [...new Set([
        ...result.args.campaign.pendingConfirmations, narrativeReviewConfirmation,
      ])];
    }
    return { result, qualityWarnings };
  };
  if (result.tool === "save_diagnosis") return accepted();

  const { campaign } = result.args;
  if (!restrictionAllows(input.profile.restrictions, campaign)) {
    const recognized = Boolean(parsePromotionRestriction(input.profile.restrictions ?? ""));
    const guidance = recognized
      ? "Use save_diagnosis e solicite confirmação quando a restrição alcançar a modalidade proposta. Dias sugeridos não resolvem a restrição. Uma mecânica claramente distinta ainda precisa ser permitida pelas preferências."
      : "O backend não consegue verificar o alcance da restrição textual. Use save_diagnosis com NEEDS_INFORMATION e solicite esclarecimento, separando orientação operacional de proibição comercial. Não repita create_campaign_draft, inclusive ORGANIC, com essa restrição não interpretada.";
    return commercial(result.tool, "PROFILE_RESTRICTIONS", guidance,
      { field: "profile.restrictions", category: "restriction", received: input.profile.restrictions, valueOrigin: "backend",
        restrictionContext: {
          campaignKind: campaign.kind,
          interpretation: recognized ? "MECHANIC_CONFLICT" : "UNRECOGNIZED_TEXT",
        },
      });
  }
  const narrativeOffers = [...diagnosis.opportunities, strategy.objective, strategy.rationale]
    .map(normalized).filter((line) => proposesIncentive.test(line) || instructsIncentive(line));
  const campaignLanguage = normalized([...copyTexts(campaign), ...actionTexts, ...narrativeOffers].join(" "));
  if (campaign.kind === "ORGANIC") {
    if (campaign.promotionProposal !== null || paidAction.test(campaignLanguage)
      || promotionalLanguage.some(([type, rule]) => type !== "RETENTION" && rule.test(campaignLanguage))
      || /\b(oferta|beneficio especial|vantagem especial|degustacao|cupom|premio|selo\w*|recompensa\w*)\b/.test(campaignLanguage)) {
      return commercial(result.tool, "ORGANIC_NO_INCENTIVES", "Para ORGANIC, use campaign.promotion = null, ações sem gasto incremental e comunicação sem incentivos ou ações pagas. Use save_diagnosis se o plano depender de custo incerto.",
        { field: "campaign.kind", category: "unauthorized_incentive", received: campaign.kind });
    }
    return accepted();
  }

  const proposed = campaign.promotionProposal;
  const preferences = input.profile.promotional_preferences;
  if (!proposed || input.authorizedResources.budgetCents === 0 || preferences?.status !== "DEFINED" || preferences.additionalDetails) {
    return commercial(result.tool, "PROMOTION_ELIGIBILITY", "Confira campaign.promotion, preferências DEFINED, restrições verificáveis e orçamento diferente de zero. Para orçamento zero ou preferência NONE, escolha orgânico viável ou diagnóstico.",
      { field: "campaign.promotion", category: "eligibility", received: proposed });
  }

  const computed = new Set<BenefitType>([mechanicTypes[proposed.benefit]]);
  if (proposed.audience === "COMPANION") computed.add("COMPANION");
  if (proposed.audience === "RETURNING") computed.add("RETENTION");
  const promotionText = normalized([campaignLanguage, proposed.description, ...proposed.proposedConditions].join(" "));
  const implied = promotionalLanguage.filter(([, rule]) => rule.test(promotionText)).map(([type]) => type);
  if (implied.some((type) => !computed.has(type))) {
    return commercial(result.tool, "PROMOTION_MECHANICS", "Alinhe campaign.promotion.benefit e audience às mecânicas descritas no texto, incluindo descontos, cortesias e público aplicável.",
      { field: "campaign.promotion", category: "promotion", received: proposed });
  }
  if (proposed.benefit === "TASTING" && (!preferences.otherDescription
    || normalized(preferences.otherDescription) !== normalized(proposed.description)
    || !/\bdegustacao\b/.test(normalized(proposed.description))
    || implied.some((type) => type !== "COMPANION" && type !== "RETENTION"))) {
    return commercial(result.tool, "PROMOTION_OTHER", "OTHER só aceita degustação declarada sem sobrepor benefício conhecido. Se houver dúvida, use save_diagnosis.",
      { field: "campaign.promotion.benefit", category: "promotion", received: proposed.description });
  }
  if (!canSuggestBenefitTypes(preferences, [...computed]) || proposed.benefitTypes.length !== computed.size
    || new Set(proposed.benefitTypes).size !== computed.size || proposed.benefitTypes.some((type) => !computed.has(type))) {
    return commercial(result.tool, "PROMOTION_PREFERENCES", "Escolha benefit e audience cuja combinação esteja inteiramente permitida pelas preferências. Caso contrário, proponha ação orgânica compatível ou use save_diagnosis.",
      { field: "campaign.promotion", category: "promotion", received: proposed.benefitTypes });
  }
  return accepted();
}
