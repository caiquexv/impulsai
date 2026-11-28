import { afterEach, expect, it, vi } from "vitest";
import { initialProfile, normalizeContext } from "@/lib/commercial/contracts";
import { demoScenarios } from "@/lib/commercial/demo-scenarios";
import { projectAgentContext } from "@/lib/agent/context";
import { availableToolNames, validateToolCalls } from "@/lib/agent/rules";
import { createAgentProvider } from "@/lib/agent/provider";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import { toolDeclarations } from "@/lib/agent/schemas";
import type { AgentRepository } from "@/lib/agent/repository";

vi.mock("server-only", () => ({}));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
const at = "2026-11-27T12:00:00Z";
const id = "a4400000-0000-4000-9000-000000000001";
function context(overrides: Parameters<typeof initialProfile>[0] = {}) {
  return normalizeContext({ ...initialProfile({name:"Restaurante manual",category:"Restaurante",comer_fora:"YES",dine_in:"YES",...overrides}),
    id,owner_id:id,source:"MANUAL",partner_id:null,imported_context:null,imported_at:null,
    onboarding_completed_at:at,updated_at:at,benefits:"" });
}
const both = ["save_diagnosis", "create_campaign_draft"];
const diagnosisOnly = ["save_diagnosis"];
const profiles: {label:string;overrides:Parameters<typeof initialProfile>[0];expected:string[]}[] = [
  {label:"Raiz",overrides:demoScenarios["raiz-natural"],expected:both},
  {label:"Sakura",overrides:{...demoScenarios["sakura-kitchen"],comer_fora:"NO" as const},expected:diagnosisOnly},
  {label:"Bistrô",overrides:demoScenarios["bistro-da-vila"],expected:diagnosisOnly},
  {label:"manual sem restrições",overrides:{},expected:both},
  {label:"manual restrição composta",overrides:{restrictions:"Sem cortesias ou descontos."},expected:diagnosisOnly},
  {label:"manual restrição simples",overrides:{restrictions:"Sem descontos aos finais de semana."},expected:both},
  {label:"manual sem benefícios",overrides:{restrictions:"Sem incentivos."},expected:both},
  {label:"manual detalhes isolados",overrides:{promotional_preferences:{status:"DEFINED" as const,allowedBenefitTypes:["DISCOUNT" as const],additionalDetails:"Máximo 10%",otherDescription:null}},expected:both},
  {label:"manual zero e NONE",overrides:{budget_cents:0,promotional_preferences:{status:"NONE" as const,allowedBenefitTypes:[],additionalDetails:null,otherDescription:null}},expected:both},
  {label:"manual sem salão",overrides:{dine_in:"NO" as const},expected:diagnosisOnly},
  {label:"manual participação desconhecida",overrides:{comer_fora:"UNKNOWN" as const},expected:diagnosisOnly},
];
const diagnosis = {name:"save_diagnosis",args:{
  diagnosis:{summary:"O contexto requer revisão pelo proprietário.",opportunities:["Organizar a equipe com recursos existentes."],gaps:["Esclarecer restrições comerciais."]},
  strategy:{primary:"S08",objective:"Esclarecer as informações comerciais",rationale:"Condições precisam de confirmação."},
  plan:{actions:[{action:"Confirmar restrições com o proprietário.",responsible:"OWNER",channel:"Gestão interna",timing:"Antes da divulgação",prerequisites:[],indicator:"Condições registradas"}],reviewCriterion:"Revisar informações.",followUpQuestions:[]},
  outcome:"NEEDS_INFORMATION",
}};
const draft = {name:"create_campaign_draft",args:{
  ...diagnosis.args,campaign:{title:"Conheça o salão",message:"Converse com a equipe.",durationDays:3,promotion:null},
}};
// Diagnosis-only field must not be injected into campaign arguments.
const campaignCall = () => { const {outcome,...args}=draft.args; void outcome; return {name:draft.name,args}; };
function reply(provider:string, call: {name:string;args:unknown}=diagnosis) {
  return Response.json(provider === "gemini" ? {candidates:[{finishReason:"STOP",content:{role:"model",parts:[{functionCall:call}]}}]}
    : {choices:[{finish_reason:"tool_calls",message:{tool_calls:[{type:"function",function:{name:call.name,arguments:JSON.stringify(call.args)}}]}}],usage:{prompt_tokens:100,completion_tokens:30,total_tokens:130}});
}
it.each(profiles)("deriva ferramentas de dados autorizados: $label", ({overrides,expected}) => {
  expect(availableToolNames(projectAgentContext(context(overrides),at))).toEqual(expected);
});
for (const provider of ["groq","gemini"]) {
  it.each(profiles)(`${provider} envia somente ferramentas elegíveis: $label`, async ({overrides,expected}) => {
    vi.stubEnv("AGENT_PROVIDER",provider);vi.stubEnv("GROQ_API_KEY","fixture");vi.stubEnv("GEMINI_API_KEY","fixture");
    const fetch=vi.fn().mockResolvedValue(reply(provider));vi.stubGlobal("fetch",fetch);
    await createAgentProvider().call(projectAgentContext(context(overrides),at),undefined,new AbortController().signal,2048,4000);
    const body=JSON.parse(fetch.mock.calls[0][1].body);
    const declarations=provider==="groq" ? body.tools.map((t:{function:{name:string}})=>t.function) : body.tools[0].functionDeclarations;
    expect(declarations.map((t:{name:string})=>t.name)).toEqual(expected);
    for(const declaration of declarations) {
      const original=toolDeclarations().find(t=>t.name===declaration.name)!;
      expect(provider==="groq" ? declaration.parameters : declaration.parametersJsonSchema).toEqual(original.parametersJsonSchema);
    }
    if(provider==="gemini")expect(body.toolConfig.functionCallingConfig.allowedFunctionNames).toEqual(expected);
    else expect(body).toMatchObject({tool_choice:expected.length === 1 ? {type:"function",function:{name:expected[0]}} : "required",parallel_tool_calls:false});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
}
it.each([profiles[1],profiles[2],profiles[4]])("ferramenta não disponibilizada continua bloqueada no backend: $label", ({overrides}) => {
  const result=validateToolCalls([campaignCall()],projectAgentContext(context(overrides),at));
  expect(result).toHaveProperty("rejection.stage","commercial");
  expect(result).not.toHaveProperty("result");
});
it("detalhes isolados mantêm orgânico e continuam bloqueando promoção", () => {
  const input=projectAgentContext(context({...profiles[7].overrides,budget_cents:20000}),at);
  expect(validateToolCalls([campaignCall()],input)).toHaveProperty("result.tool","create_campaign_draft");
  const call=campaignCall();
  expect(validateToolCalls([{...call,args:{...call.args,campaign:{...call.args.campaign,promotion:{benefit:"DISCOUNT",audience:"GENERAL"}}}}],input)).toHaveProperty("rejection.ruleId","PROMOTION_ELIGIBILITY");
});
it("resposta Groq com campanha não disponibilizada não persiste e preserva insufficient_tokens", async () => {
  vi.stubEnv("AGENT_PROVIDER","groq");vi.stubEnv("GROQ_API_KEY","fixture");
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const call=campaignCall();
  const response=Response.json({choices:[{finish_reason:"tool_calls",message:{tool_calls:[{type:"function",function:{name:call.name,arguments:JSON.stringify(call.args)}}]}}],usage:{prompt_tokens:100,completion_tokens:30,total_tokens:130}},{headers:{"x-ratelimit-remaining-tokens":"0"}});
  const fetch=vi.fn().mockResolvedValue(response);vi.stubGlobal("fetch",fetch);
  const repo={reserve:vi.fn().mockResolvedValue({state:"RESERVED",runId:id,leaseUntil:new Date(Date.now()+45000).toISOString()}),providerCall:vi.fn().mockResolvedValue("RESERVED"),complete:vi.fn(),fail:vi.fn().mockResolvedValue("FAILED")} satisfies AgentRepository;
  const limits={ownerRuns:3,ownerWindowSeconds:600,providerMinute:10,providerDay:200,attempts:2,leaseSeconds:45,maxOutputTokens:2048};
  await expect(runCommercialAnalysis(context(demoScenarios["bistro-da-vila"]),id,{repository:repo,provider:createAgentProvider(),limits})).resolves.toEqual({state:"FAILED",code:"INVALID_TOOL_OUTPUT",failureCategory:"commercial_safety"});
  expect(repo.complete).not.toHaveBeenCalled();expect(repo.providerCall).toHaveBeenCalledTimes(1);expect(fetch).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls.map(([s])=>JSON.parse(String(s)))).toEqual(expect.arrayContaining([expect.objectContaining({decision:"insufficient_tokens",ruleId:"PROFILE_RESTRICTIONS"})]));
});


for (const provider of ["groq", "gemini"]) {
  it.each(profiles.slice(0,3))(`${provider}: resultado válido dos cenários continua persistindo: $label`, async ({label,overrides}) => {
    vi.stubEnv("AGENT_PROVIDER",provider);vi.stubEnv("GROQ_API_KEY","fixture");vi.stubEnv("GEMINI_API_KEY","fixture");
    vi.spyOn(console,"info").mockImplementation(()=>{});
    const call=label==="Raiz" ? campaignCall() : {...diagnosis,args:{...diagnosis.args,outcome:label==="Sakura" ? "PREPARATION" : "NEEDS_INFORMATION"}};
    const fetch=vi.fn().mockResolvedValue(reply(provider,call));vi.stubGlobal("fetch",fetch);
    const repo={reserve:vi.fn().mockResolvedValue({state:"RESERVED",runId:id,leaseUntil:new Date(Date.now()+45000).toISOString()}),providerCall:vi.fn().mockResolvedValue("RESERVED"),complete:vi.fn().mockResolvedValue("COMPLETED"),fail:vi.fn()} satisfies AgentRepository;
    const limits={ownerRuns:3,ownerWindowSeconds:600,providerMinute:10,providerDay:200,attempts:2,leaseSeconds:45,maxOutputTokens:2048};
    await expect(runCommercialAnalysis(context(overrides),id,{repository:repo,provider:createAgentProvider(),limits})).resolves.toEqual({state:"COMPLETED"});
    expect(repo.complete.mock.calls[0][2]).toMatchObject(label==="Raiz"
      ? {tool:"create_campaign_draft",args:{campaign:{kind:"ORGANIC",budgetCents:0}}}
      : {tool:"save_diagnosis",args:{outcome:label==="Sakura" ? "PREPARATION" : "NEEDS_INFORMATION"}});
    expect(fetch).toHaveBeenCalledTimes(1);expect(repo.providerCall).toHaveBeenCalledTimes(1);expect(repo.fail).not.toHaveBeenCalled();
  });
}
