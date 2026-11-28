import { afterEach, expect, it, vi } from "vitest";
import { initialProfile, normalizeContext } from "@/lib/commercial/contracts";
import { demoScenarios } from "@/lib/commercial/demo-scenarios";
import { projectAgentContext } from "@/lib/agent/context";
import { createGroqProvider, groqToolChoice } from "@/lib/agent/groq-provider";
import { toolDeclarations } from "@/lib/agent/schemas";
import { systemInstruction } from "@/lib/agent/guidelines";
import * as rules from "@/lib/agent/rules";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import type { AgentRepository } from "@/lib/agent/repository";

vi.mock("server-only", () => ({}));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const id = "a4400000-0000-4000-9000-000000000001";
const at = "2026-11-27T12:00:00Z";
const limits = {ownerRuns:3,ownerWindowSeconds:600,providerMinute:10,providerDay:200,attempts:2,leaseSeconds:45,maxOutputTokens:2048};
function context(scenario: keyof typeof demoScenarios) {
  return normalizeContext({...initialProfile({name:"Restaurante sintético",category:"Restaurante",comer_fora:scenario==="sakura-kitchen"?"NO":"YES",dine_in:"YES",...demoScenarios[scenario]}),
    id,owner_id:id,source:"MANUAL",partner_id:null,imported_context:null,imported_at:null,onboarding_completed_at:at,updated_at:at,benefits:""});
}
function repository() {
  return {reserve:vi.fn().mockResolvedValue({state:"RESERVED",runId:id,leaseUntil:new Date(Date.now()+45000).toISOString()}),
    providerCall:vi.fn().mockResolvedValue("RESERVED"),complete:vi.fn(),fail:vi.fn().mockResolvedValue("FAILED")} satisfies AgentRepository;
}
const emptyReply = () => Response.json({choices:[{finish_reason:"tool_calls",message:{tool_calls:[]}}]});
const choices = [
  {scenario:"raiz-natural",choice:"required",names:["save_diagnosis","create_campaign_draft"]},
  {scenario:"sakura-kitchen",choice:{type:"function",function:{name:"save_diagnosis"}},names:["save_diagnosis"]},
  {scenario:"bistro-da-vila",choice:{type:"function",function:{name:"save_diagnosis"}},names:["save_diagnosis"]},
] as const;
it.each(choices)("request Groq com escolha exata: $scenario", async ({scenario,choice,names}) => {
  const fetch=vi.fn().mockResolvedValue(emptyReply());vi.stubGlobal("fetch",fetch);
  await createGroqProvider("fixture").call(projectAgentContext(context(scenario),at),undefined,new AbortController().signal,2048,4000);
  const body=JSON.parse(fetch.mock.calls[0][1].body);
  expect(body.tool_choice).toEqual(choice);
  expect(body.tools.map((t:{function:{name:string}})=>t.function.name)).toEqual(names);
  expect(body).toMatchObject({parallel_tool_calls:false,model:"openai/gpt-oss-120b",max_completion_tokens:2048,reasoning_effort:"low"});
  for (const declaration of body.tools) {
    const original=toolDeclarations().find(t=>t.name===declaration.function.name)!;
    expect(declaration.function).toEqual({name:original.name,description:original.description,parameters:original.parametersJsonSchema});
  }
  expect(body.messages[0].content).toContain(systemInstruction);
  expect(body.messages[0].content).toContain("para esclarecer restrições use outcome NEEDS_INFORMATION");
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("singleton futuro usa o nome recebido, sem assumir save_diagnosis", () => {
  expect(groqToolChoice([{name:"future_terminal"}])).toEqual({type:"function",function:{name:"future_terminal"}});
  expect(groqToolChoice([{name:"save_diagnosis"},{name:"create_campaign_draft"}])).toBe("required");
});
it("request também suporta uma única ferramenta diferente, sem mudar seu schema", async () => {
  vi.spyOn(rules,"availableToolNames").mockReturnValue(["create_campaign_draft"]);
  const fetch=vi.fn().mockResolvedValue(emptyReply());vi.stubGlobal("fetch",fetch);
  await createGroqProvider("fixture").call(projectAgentContext(context("raiz-natural"),at),undefined,new AbortController().signal);
  const body=JSON.parse(fetch.mock.calls[0][1].body);
  expect(body.tool_choice).toEqual({type:"function",function:{name:"create_campaign_draft"}});
  expect(body.tools).toHaveLength(1);
  expect(body.tools[0].function.parameters).toEqual(toolDeclarations().find(t=>t.name==="create_campaign_draft")!.parametersJsonSchema);
});
it("orientação suplementar permanece na correção, sem alterar o prompt compartilhado", async () => {
  const fetch=vi.fn().mockImplementation(async()=>emptyReply());vi.stubGlobal("fetch",fetch);
  const provider=createGroqProvider("fixture"), input=projectAgentContext(context("bistro-da-vila"),at);
  await provider.call(input,"Retorne somente argumentos válidos.",new AbortController().signal);
  const body=JSON.parse(fetch.mock.calls[0][1].body);
  expect(body.messages[0].content).toBe(systemInstruction+"\nAo usar save_diagnosis, gere diagnosis, strategy, plan e outcome conforme o schema; para esclarecer restrições use outcome NEEDS_INFORMATION.\nCorreção do backend: Retorne somente argumentos válidos.");
  expect(systemInstruction).not.toContain("gere diagnosis, strategy, plan e outcome conforme o schema");
});
it.each([0,8000])("HTTP 400 terminal, saldo %s: uma reserva e nenhuma persistência de diagnóstico", async remaining => {
  const repo=repository();
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const fetch=vi.fn().mockImplementation(async()=>{
    expect(repo.providerCall).toHaveBeenCalledTimes(1);
    return Response.json({error:{code:"tool_use_failed",type:"invalid_request_error",message:"private-error-marker",failed_generation:"private-output-marker"}},
      {status:400,headers:{"x-ratelimit-remaining-tokens":String(remaining)}});
  });vi.stubGlobal("fetch",fetch);
  await expect(runCommercialAnalysis(context("bistro-da-vila"),id,{repository:repo,provider:createGroqProvider("fixture"),limits})).resolves.toEqual({state:"FAILED",code:"INVALID_TOOL_OUTPUT",failureCategory:"provider_tool_use"});
  expect(fetch).toHaveBeenCalledTimes(1);expect(repo.providerCall).toHaveBeenCalledTimes(1);expect(repo.complete).not.toHaveBeenCalled();
  expect(repo.fail).toHaveBeenCalledWith(id,id,"INVALID_TOOL_OUTPUT");
  const events=warn.mock.calls.map(([s])=>JSON.parse(String(s)));
  expect(events).toEqual(expect.arrayContaining([expect.objectContaining({event:"agent.run.failed",stage:"provider",httpStatus:400,failureClass:"provider_tool_use"})]));
  expect(events.some(e=>e.event==="agent.attempt.rejected"||e.event==="agent.provider.retry")).toBe(false);
  expect(JSON.stringify(events)).not.toMatch(/private-error-marker|private-output-marker/);
});
it.each(["create_campaign_draft","unknown_terminal"])("ferramenta inesperada %s é rejeitada sem persistir e mantém proteção de tokens", async name => {
  const repo=repository();const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});vi.spyOn(console,"info").mockImplementation(()=>{});
  const args={diagnosis:{summary:"Esclarecer restrições comerciais.",opportunities:["Organizar a equipe."],gaps:[]},
    strategy:{primary:"S08",objective:"Esclarecer restrições",rationale:"As condições precisam de revisão."},
    plan:{actions:[{action:"Confirmar restrições com o proprietário.",responsible:"OWNER",channel:"Gestão",timing:"Antes da divulgação",prerequisites:[],indicator:"Condições registradas"}],reviewCriterion:"Revisar condições.",followUpQuestions:[]},
    campaign:{title:"Conheça o salão",message:"Converse com a equipe.",durationDays:3,promotion:null}};
  const fetch=vi.fn().mockResolvedValue(Response.json({choices:[{finish_reason:"tool_calls",message:{tool_calls:[{type:"function",function:{name,arguments:JSON.stringify(args)}}]}}],usage:{prompt_tokens:100,completion_tokens:30,total_tokens:130}},
    {headers:{"x-ratelimit-remaining-tokens":"0"}}));vi.stubGlobal("fetch",fetch);
  await expect(runCommercialAnalysis(context("bistro-da-vila"),id,{repository:repo,provider:createGroqProvider("fixture"),limits})).resolves.toEqual({state:"FAILED",code:"INVALID_TOOL_OUTPUT",...(name === "create_campaign_draft" ? {failureCategory:"commercial_safety"} : {})});
  expect(repo.complete).not.toHaveBeenCalled();expect(repo.providerCall).toHaveBeenCalledTimes(1);expect(fetch).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls.map(([s])=>JSON.parse(String(s)))).toEqual(expect.arrayContaining([expect.objectContaining({event:"agent.provider.retry",decision:"insufficient_tokens"})]));
});
