import { afterEach, expect, it, vi } from "vitest";
import { initialProfile, normalizeContext } from "@/lib/commercial/contracts";
import { projectAgentContext } from "@/lib/agent/context";
import { validateCommercialResult, validateToolCalls } from "@/lib/agent/rules";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import type { AgentProvider } from "@/lib/agent/provider-contract";
import type { AgentRepository } from "@/lib/agent/repository";
import { serializeAgentEvent } from "@/lib/agent/logging";
import { guidelinesVersion, systemInstruction } from "@/lib/agent/guidelines";

vi.mock("server-only", () => ({}));
afterEach(() => vi.restoreAllMocks());
const owner = "a4400000-0000-4000-9000-000000000001";
const id = "a4400000-0000-4000-9000-000000000002";
const reference = "2026-11-27T12:00:00Z";
function context(overrides: Parameters<typeof initialProfile>[0] = {}) {
  return normalizeContext({
    ...initialProfile({ name: "Restaurante sintético", category: "Restaurante", comer_fora: "YES", dine_in: "YES",
      budget_cents: 15000, dine_in_ticket_cents: 7500, delivery_ticket_cents: 8500,
      promotional_preferences: {status:"DEFINED",allowedBenefitTypes:["DISCOUNT","COURTESY"],otherDescription:null,additionalDetails:null}, ...overrides }),
    id, owner_id:owner, source:"MANUAL",partner_id:null,imported_context:null,imported_at:null,
    onboarding_completed_at:reference,updated_at:reference,benefits:"",
  });
}
function proposal(summary = "O perfil declara participação e atendimento no salão.") {
  return { name:"create_campaign_draft", args:{
    diagnosis:{summary,opportunities:["Melhorar a apresentação no salão."],gaps:[] as string[]},
    strategy:{primary:"S02",objective:"Melhorar a divulgação presencial",rationale:"A equipe pode orientar o consumidor."},
    plan:{actions:[{action:"Orientar sobre a modalidade no salão.",responsible:"TEAM",channel:"Salão",timing:"Durante o atendimento",prerequisites:[] as string[],indicator:"Interesse na modalidade"}],reviewCriterion:"Revisar com o proprietário.",followUpQuestions:[] as string[]},
    campaign:{title:"Conheça a modalidade",message:"Converse com a equipe sobre a modalidade.",durationDays:3,promotion:{benefit:"DISCOUNT",audience:"GENERAL"} as {benefit:string;audience:string}|null},
  }};
}
const input = () => projectAgentContext(context(),reference);
const budgetSummary = "O orçamento promocional de R$ 150,00 está declarado. É possível oferecer desconto.";
const invalidSummary = "Oferecer desconto de 10% aos clientes.";
const ruleOf = (result: ReturnType<typeof validateToolCalls>) => "result" in result ? "ACCEPTED" : "ruleId" in result.rejection ? result.rejection.ruleId : result.rejection.stage;

it.each([
  budgetSummary,
  "O tíquete médio presencial de R$ 75,00 está informado. É possível oferecer desconto.",
  "O tíquete médio do delivery de R$ 85,00 está declarado. É possível oferecer desconto.",
  "É possível oferecer desconto. O orçamento promocional de R$ 150,00 está declarado.",
])("referência declarada é preservada sem virar condição de benefício: %s", summary => {
  const result=validateToolCalls([proposal(summary)],input());
  expect(ruleOf(result)).toBe("ACCEPTED");
  if("result" in result && result.result.tool==="create_campaign_draft") {
    expect(result.result.args.diagnosis.summary).toBe(summary);
    expect(result.result.args.campaign.budgetCents).toBe(0);
    expect(result.result.args.plan.actions[0].plannedCostCents).toBeNull();
  }
});
it.each(["summary","opportunity","rationale","objective","gap"] as const)("exceção só para narrativa interna autorizada: %s", field => {
  const call=proposal();
  if(field==="summary")call.args.diagnosis.summary=budgetSummary;
  if(field==="opportunity")call.args.diagnosis.opportunities=[budgetSummary];
  if(field==="rationale")call.args.strategy.rationale=budgetSummary;
  if(field==="objective")call.args.strategy.objective=budgetSummary;
  if(field==="gap")call.args.diagnosis.gaps=[budgetSummary];
  expect(ruleOf(validateToolCalls([call],input()))).toBe("ACCEPTED");
});
it.each([
  "Oferecer desconto de R$ 150,00 aos clientes.",
  "Oferecer desconto no orçamento promocional de R$ 150,00.",
  "Oferecer o orçamento promocional de R$ 150,00 como desconto.",
  "Oferecer desconto de R$ 75,00 aos clientes.",
  invalidSummary,
  "O orçamento promocional de R$ 150,00 permite oferecer desconto de 10%.",
  "O tíquete médio presencial de R$ 75,00 permite oferecer desconto de R$ 150,00.",
])("coincidência numérica, rótulo em contexto de oferta ou percentual não autoriza condição: %s", summary => {
  expect(ruleOf(validateToolCalls([proposal(summary)],input()))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});
it("não aceita valores declarados ausentes ou contraditórios",()=>{
  expect(ruleOf(validateToolCalls([proposal(budgetSummary)],projectAgentContext(context({budget_cents:null,budget_undefined_declared:true}),reference)))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
  expect(ruleOf(validateToolCalls([proposal(budgetSummary)],projectAgentContext(context({budget_cents:17000}),reference)))).toBe("PROFILE_CONTRADICTION");
  const ticket="O tíquete médio presencial de R$ 75,00 está informado. É possível oferecer desconto.";
  expect(ruleOf(validateToolCalls([proposal(ticket)],projectAgentContext(context({dine_in_ticket_cents:null,dine_in_ticket_unknown_declared:true}),reference)))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});
it("mantém autorização por modalidade e orçamento, inclusive no caso de cortesia",()=>{
  const courtesy=proposal("O orçamento promocional de R$ 150,00 está declarado. É possível oferecer cortesia.");
  courtesy.args.campaign.promotion={benefit:"COURTESY",audience:"GENERAL"};
  expect(ruleOf(validateToolCalls([courtesy],input()))).toBe("ACCEPTED");
  const zero=projectAgentContext(context({budget_cents:0}),reference);
  expect(ruleOf(validateToolCalls([proposal()],zero))).toBe("PROMOTION_ELIGIBILITY");
  const onlyCourtesy=projectAgentContext(context({promotional_preferences:{status:"DEFINED",allowedBenefitTypes:["COURTESY"],otherDescription:null,additionalDetails:null}}),reference);
  expect(ruleOf(validateToolCalls([proposal(budgetSummary)],onlyCourtesy))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
  expect(ruleOf(validateToolCalls([proposal()],onlyCourtesy))).toBe("PROMOTION_PREFERENCES");
  const organic=proposal();organic.args.campaign.promotion=null;
  expect(ruleOf(validateToolCalls([organic],projectAgentContext(context({budget_cents:0,promotional_preferences:{status:"NONE",allowedBenefitTypes:[],otherDescription:null,additionalDetails:null}}),reference)))).toBe("ACCEPTED");
});
it.each(["action","message","reviewCriterion"] as const)("não estende a exceção a execução ou copy: %s", field=>{
  const call=proposal();
  if(field==="action")call.args.plan.actions[0].action=budgetSummary;
  if(field==="message")call.args.campaign.message=budgetSummary;
  if(field==="reviewCriterion")call.args.plan.reviewCriterion=budgetSummary;
  expect(ruleOf(validateToolCalls([call],input()))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});
it("não estende a exceção aos termos promocionais persistidos",()=>{
  const base=validateToolCalls([proposal()],input());
  if(!("result" in base)||base.result.tool!=="create_campaign_draft"||!base.result.args.campaign.promotionProposal)throw Error("Invalid fixture");
  base.result.args.campaign.promotionProposal.proposedConditions=[budgetSummary];
  expect(ruleOf(validateCommercialResult(base.result,input()))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});

const limits={ownerRuns:3,ownerWindowSeconds:600,providerMinute:10,providerDay:200,attempts:2,leaseSeconds:45,maxOutputTokens:4096};
function repo() {
  return {reserve:vi.fn(async()=>({state:"RESERVED",runId:id,leaseUntil:new Date(Date.now()+45000).toISOString()})),providerCall:vi.fn(async()=>"RESERVED"),complete:vi.fn(async()=>"COMPLETED"),fail:vi.fn(async()=>"FAILED")} satisfies AgentRepository;
}
it("saldo insuficiente preserva a falha comercial, sem segunda reserva, espera ou HTTP 429 fictício",async()=>{
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const call=vi.fn<AgentProvider["call"]>().mockResolvedValue({calls:[proposal(invalidSummary)],finishReason:"STOP",tokens:{prompt:4200,output:400,total:4600},rateLimit:{remainingTokens:3400,resetTokensMs:0}});
  const repository=repo();
  expect(await runCommercialAnalysis(context(),id,{provider:{name:"groq",call},repository,limits})).toEqual({state:"FAILED",code:"INVALID_TOOL_OUTPUT",failureCategory:"commercial_safety"});
  expect(call).toHaveBeenCalledTimes(1);expect(repository.providerCall).toHaveBeenCalledTimes(1);expect(repository.complete).not.toHaveBeenCalled();
  expect(repository.fail).toHaveBeenCalledExactlyOnceWith(owner,id,"INVALID_TOOL_OUTPUT");
  const events=warn.mock.calls.map(([line])=>JSON.parse(String(line)));
  const rejection=events.find(e=>e.event==="agent.attempt.rejected");
  const retry=events.find(e=>e.event==="agent.provider.retry");
  expect(retry).toMatchObject({event:"agent.provider.retry",decision:"insufficient_tokens",provider:"groq",attempt:1,correlationId:rejection.correlationId,ruleId:"UNAUTHORIZED_COMMERCIAL_TERMS",field:"diagnosis.summary",failureClass:"commercial_safety"});
  expect(events.every(e=>e.httpStatus===undefined)).toBe(true);
  expect(JSON.stringify(events)).not.toContain(invalidSummary);
});
it.each([
  {label:"saldo suficiente",remaining:8000,prompt:4200},
  {label:"saldo exatamente igual à entrada",remaining:4200,prompt:4200},
  {label:"saldo desconhecido",remaining:undefined,prompt:4200},
  {label:"entrada desconhecida",remaining:3400,prompt:undefined},
  {label:"entrada zero",remaining:0,prompt:0},
  ...[null,-1,0.5,NaN,Infinity,"3400",1_000_000_001].map(remaining=>({label:"saldo inválido "+String(remaining),remaining,prompt:4200})),
  ...[null,-1,0.5,NaN,Infinity,"4200",1_000_000_001].map(prompt=>({label:"entrada inválida "+String(prompt),remaining:3400,prompt})),
])("não deduz insuficiência de metadados inválidos ou ausentes e respeita o teto: $label",async({remaining,prompt})=>{
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const first={calls:[proposal(invalidSummary)],finishReason:"STOP",tokens:{prompt},rateLimit:{remainingTokens:remaining}};
  const call=vi.fn<AgentProvider["call"]>().mockResolvedValueOnce(first as never).mockResolvedValueOnce({calls:[proposal()],finishReason:"STOP"});
  const repository=repo();
  expect(await runCommercialAnalysis(context(),id,{provider:{name:"groq",call},repository,limits})).toEqual({state:"COMPLETED"});
  expect(call).toHaveBeenCalledTimes(2);expect(repository.providerCall).toHaveBeenCalledTimes(2);expect(repository.complete).toHaveBeenCalledTimes(1);expect(repository.fail).not.toHaveBeenCalled();
  expect(warn.mock.calls.map(([line])=>JSON.parse(String(line))).some(e=>e.decision==="insufficient_tokens")).toBe(false);
});
it("saldo zero conhecido interrompe correção de schema sem perder seus metadados",async()=>{
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const bad=proposal();Object.assign(bad.args.campaign,{budgetCents:"private-marker"});
  const call=vi.fn<AgentProvider["call"]>().mockResolvedValue({calls:[bad],tokens:{prompt:4200},rateLimit:{remainingTokens:0}});
  const repository=repo();
  expect(await runCommercialAnalysis(context(),id,{provider:{name:"groq",call},repository,limits})).toEqual({state:"FAILED",code:"INVALID_TOOL_OUTPUT",failureCategory:"schema"});
  expect(repository.providerCall).toHaveBeenCalledTimes(1);
  const retry=warn.mock.calls.map(([line])=>JSON.parse(String(line))).find(e=>e.event==="agent.provider.retry");
  expect(retry).toMatchObject({decision:"insufficient_tokens",stage:"schema",failureClass:"schema",fields:[{path:"campaign.budgetCents",code:"unrecognized_keys",receivedType:"string",valueOrigin:"model"}]});
  expect(JSON.stringify(warn.mock.calls)).not.toContain("private-marker");
});
it("prompt permanece qualitativo, fundamentado e curto",()=>{
  expect(guidelinesVersion).toContain("prompt-1.2.2");
  expect(systemInstruction).toContain("descreva qualitativamente perfil e modalidades permitidas");
  expect(systemInstruction).toContain("orçamento/tíquete declarados não autorizam preços");
  expect(Buffer.byteLength(systemInstruction,"utf8")).toBeLessThan(8800); // 8492 bytes antes: aumento inferior a 4%.
});
it("logging admite somente a decisão fechada e não expõe texto livre",()=>{
  const event=JSON.parse(serializeAgentEvent("agent.provider.retry",{decision:"insufficient_tokens",prompt:"private-marker",response:"private-marker",reason:"private-marker"}));
  expect(event).toEqual({event:"agent.provider.retry",decision:"insufficient_tokens"});
});

it("referências declaradas não escondem modalidade diferente da proposta",()=>{
  const call=proposal("O orçamento promocional de R$ 150,00 permite oferecer cortesia.");
  expect(ruleOf(validateToolCalls([call],input()))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});
it("não abre a exceção monetária para promoção disfarçada de orgânica ou orçamento zero",()=>{
  const call=proposal("O orçamento promocional de R$ 0,00 permite oferecer cortesia.");call.args.campaign.promotion=null;
  const zero=projectAgentContext(context({budget_cents:0,promotional_preferences:{status:"NONE",allowedBenefitTypes:[],otherDescription:null,additionalDetails:null}}),reference);
  expect(ruleOf(validateToolCalls([call],zero))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});
it("resposta válida com saldo zero é concluída, sem retry ou falha artificial",async()=>{
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const call=vi.fn<AgentProvider["call"]>().mockResolvedValue({calls:[proposal()],tokens:{prompt:4200},rateLimit:{remainingTokens:0}});
  const repository=repo();
  expect(await runCommercialAnalysis(context(),id,{provider:{name:"groq",call},repository,limits})).toEqual({state:"COMPLETED"});
  expect(repository.providerCall).toHaveBeenCalledTimes(1);expect(repository.complete).toHaveBeenCalledTimes(1);expect(repository.fail).not.toHaveBeenCalled();expect(warn).not.toHaveBeenCalled();
});
it("sem tentativa restante mantém o esgotamento de validação existente",async()=>{
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const call=vi.fn<AgentProvider["call"]>().mockResolvedValue({calls:[proposal(invalidSummary)],tokens:{prompt:4200},rateLimit:{remainingTokens:0}});
  const repository=repo();
  expect(await runCommercialAnalysis(context(),id,{provider:{name:"groq",call},repository,limits:{...limits,attempts:1}})).toEqual({state:"FAILED",code:"INVALID_TOOL_OUTPUT",failureCategory:"commercial_safety"});
  expect(repository.providerCall).toHaveBeenCalledTimes(1);
  const events=warn.mock.calls.map(([line])=>JSON.parse(String(line)));
  expect(events.some(e=>e.event==="agent.provider.retry")).toBe(false);
  expect(events.at(-1)).toMatchObject({stage:"validation_exhausted",code:"INVALID_TOOL_OUTPUT"});
});

const reviewedOfferCases = [
  "O orçamento promocional de R$ 150,00 será oferecido integralmente como desconto a cada cliente.",
  "O tíquete médio presencial de R$ 75,00 deve ser devolvido como desconto: oferecer desconto integral.",
  "O tíquete médio presencial de R$ 75,00 sugiro conceder como desconto.",
  "Orçamento promocional: R$ 150,00, a oferecer como desconto por mesa.",
  "O orçamento promocional de R$ 150,00 permite oferecer desconto de dez por cento.",
  "O orçamento promocional de R$ 150,00 permite oferecer desconto de cinco por cento.",
  "O orçamento promocional de R$ 150,00 permite oferecer desconto de vinte por cento.",
  "O orçamento promocional de R$ 150,00 permite oferecer desconto de metade do valor.",
  "O orçamento promocional de R$ 150,00 permite oferecer desconto pela metade.",
  "Oferecer desconto de cinco por cento.",
  "Oferecer desconto de dez por cento.",
  "Oferecer desconto de vinte por cento.",
  "Oferecer desconto de metade do valor.",
  "Oferecer desconto pela metade.",
];
it.each(reviewedOfferCases)("revisão adversarial: valor declarado ou quantidade por extenso não autoriza oferta: %s", summary=>{
  expect(ruleOf(validateToolCalls([proposal(summary)],input()))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});

it.each([
  "O orçamento promocional de R$ 150,00 está declarado.",
  "Orçamento promocional: R$ 150,00.",
  "O tíquete médio presencial de R$ 75,00 está informado.",
  "O tíquete médio do delivery de R$ 85,00 está declarado.",
  "O perfil informa orçamento promocional de R$ 150,00.",
  "O orçamento promocional de R$ 150,00 está declarado. Oferecer desconto sujeito à revisão.",
  "O tíquete médio presencial de R$ 75,00 está informado. Considerar desconto sujeito à confirmação das condições.",
])("frase factual isolada ou seguida de recomendação qualitativa continua aceita: %s", summary=>{
  const result=validateToolCalls([proposal(summary)],input());
  expect(ruleOf(result)).toBe("ACCEPTED");
  if("result" in result)expect(result.result.args.diagnosis.summary).toBe(summary);
});
it.each([
  "O orçamento promocional de R$ 150,00 será devolvido como desconto individual.",
  "Orçamento promocional: R$ 150,00, em desconto individual.",
  "O orçamento promocional de R$ 150,00 está declarado; oferecer esse valor como desconto.",
  "O orçamento promocional de R$ 150,00 está declarado. Oferecer esse valor como desconto.",
  "O orçamento promocional de R$ 150,00 está declarado. Oferecê-lo integralmente como desconto.",
  "O orçamento promocional de R$ 150,00 está declarado. Oferecer desconto de dez por cento.",
  "Orçamento promocional: R$ 150,00. Oferecer desconto de 10%.",
  "O tíquete médio presencial de R$ 75,00 será oferecido como desconto por cliente.",
  "Conceder desconto de R$ 150,00. O orçamento promocional de R$ 150,00 está declarado.",
  "O orçamento promocional de R$ 150,00 permite oferecer desconto.",
])("contexto comercial completo impede remoção mesmo com valor declarado: %s", summary=>{
  expect(ruleOf(validateToolCalls([proposal(summary)],input()))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});
it.each(["summary","opportunity","rationale","objective","gap","action","message"] as const)("percentual por extenso continua bloqueado em %s",field=>{
  const text="Oferecer desconto de cinco por cento.";const call=proposal();
  if(field==="summary")call.args.diagnosis.summary=text;
  if(field==="opportunity")call.args.diagnosis.opportunities=[text];
  if(field==="rationale")call.args.strategy.rationale=text;
  if(field==="objective")call.args.strategy.objective=text;
  if(field==="gap")call.args.diagnosis.gaps=[text];
  if(field==="action")call.args.plan.actions[0].action=text;
  if(field==="message")call.args.campaign.message=text;
  expect(ruleOf(validateToolCalls([call],input()))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});
it("mantém diagnóstico de preparação sem incentivos e as proteções orgânicas",()=>{
  const {campaign,...common}=proposal("O perfil possui salão, mas ainda não participa do Comer Fora.").args;void campaign;
  const diagnostic={name:"save_diagnosis",args:{...common,outcome:"PREPARATION"}};
  expect(ruleOf(validateToolCalls([diagnostic],projectAgentContext(context({comer_fora:"NO",budget_cents:0,promotional_preferences:{status:"NONE",allowedBenefitTypes:[],otherDescription:null,additionalDetails:null}}),reference)))).toBe("ACCEPTED");
  const organic=proposal();organic.args.campaign.promotion=null;
  organic.args.campaign.message="Oferecer desconto de vinte por cento.";
  expect(ruleOf(validateToolCalls([organic],projectAgentContext(context({budget_cents:0,promotional_preferences:{status:"NONE",allowedBenefitTypes:[],otherDescription:null,additionalDetails:null}}),reference)))).toBe("UNAUTHORIZED_COMMERCIAL_TERMS");
});


const factualNoIncentiveCases = [
  "O orçamento promocional de R$ 0,00 impede descontos.",
  "Com orçamento promocional de R$ 0,00, descontos não são viáveis.",
  "O tíquete médio presencial de R$ 75,00 sugere avaliar descontos no futuro.",
  "O tíquete médio presencial é R$ 75,00 e não há orçamento para cortesias.",
];
for (const journey of ["sakura", "raiz", "organic"] as const) {
  for (const field of ["summary", "gaps"] as const) {
    it.each(factualNoIncentiveCases)(`contexto factual sem execução preservado em ${journey} / diagnosis.${field}: %s`, text => {
      const source = proposal();
      source.args.campaign.promotion = null;
      if (field === "summary") source.args.diagnosis.summary = text;
      else source.args.diagnosis.gaps = [text];
      const { campaign, ...common } = source.args;
      const call = journey === "organic" ? source : {name:"save_diagnosis", args:{...common, outcome: journey === "sakura" ? "PREPARATION" : "NEEDS_INFORMATION"}};
      void campaign;
      const authorized = projectAgentContext(context({comer_fora:journey === "sakura" ? "NO" : "YES", budget_cents:0,
        promotional_preferences:{status:"NONE",allowedBenefitTypes:[],otherDescription:null,additionalDetails:null}}), reference);
      expect(ruleOf(validateToolCalls([call], authorized))).toBe("ACCEPTED");
    });
  }
}


for (const field of ["summary", "gaps", "message", "action"] as const) {
  it.each([
    "Oferecer desconto de R$ 75,00 aos clientes.",
    "Oferecer desconto de 10% aos clientes.",
    "Oferecer desconto de cinco por cento aos clientes.",
    "Oferecer desconto pela metade aos clientes.",
  ])(`orgânico continua rejeitando oferta executável em ${field}: %s`, text => {
    const call = proposal();
    call.args.campaign.promotion = null;
    if (field === "summary") call.args.diagnosis.summary = text;
    if (field === "gaps") call.args.diagnosis.gaps = [text];
    if (field === "message") call.args.campaign.message = text;
    if (field === "action") call.args.plan.actions[0].action = text;
    const authorized = projectAgentContext(context({budget_cents:0,
      promotional_preferences:{status:"NONE",allowedBenefitTypes:[],otherDescription:null,additionalDetails:null}}), reference);
    expect(ruleOf(validateToolCalls([call], authorized))).not.toBe("ACCEPTED");
  });
}

it.each(["quota", "provider", "completion", "reused"] as const)("categoria comercial não contamina falha posterior de %s", async stage=>{
  vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const repository=repo();
  const call=vi.fn<AgentProvider["call"]>().mockResolvedValueOnce({calls:[proposal(invalidSummary)]}).mockResolvedValue({calls:[proposal()]});
  let code="INVALID_TOOL_OUTPUT";
  if(stage==="quota") { repository.providerCall.mockResolvedValueOnce("RESERVED").mockResolvedValueOnce("RATE_LIMITED");code="GLOBAL_RATE_LIMITED"; }
  if(stage==="provider") { call.mockReset().mockResolvedValueOnce({calls:[proposal(invalidSummary)]}).mockRejectedValueOnce(Object.assign(Error("PRIVATE_ERROR"),{status:429}));code="PROVIDER_RATE_LIMITED"; }
  if(stage==="completion") repository.complete.mockResolvedValue("INVALID_TOOL_OUTPUT");
  if(stage==="reused") repository.reserve.mockResolvedValue({state:"FAILED",error:"INVALID_TOOL_OUTPUT"} as never);
  expect(await runCommercialAnalysis(context(),id,{provider:{name:"groq",call},repository,limits})).toEqual({state:"FAILED",code});
  if(stage!=="completion")expect(repository.complete).not.toHaveBeenCalled();
});
