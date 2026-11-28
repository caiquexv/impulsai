import { createRequire } from "node:module";
import { afterEach, expect, it, vi } from "vitest";
import { logAgent, serializeAgentEvent } from "@/lib/agent/logging";

vi.mock("server-only", () => ({}));
afterEach(() => vi.restoreAllMocks());
const correlationId = "a4400000-0000-4000-9000-000000000099";
const metadata = {correlationId, provider:"groq",stage:"commercial",attempt:1,failureClass:"commercial_safety",ruleId:"PROFILE_RESTRICTIONS",field:"profile.restrictions",httpStatus:429};
it("registra uma única string JSON que sobrevive ao formatador do Next", () => {
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
  logAgent("warn","agent.attempt.rejected",metadata);
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String));
  const line=String(warn.mock.calls[0][0]);
  expect(JSON.parse(line)).toEqual({event:"agent.attempt.rejected",...metadata});
  const {formatConsoleArgs}=createRequire(import.meta.url)("next/dist/client/lib/console");
  expect(JSON.parse(formatConsoleArgs([line]))).toEqual(JSON.parse(line));
});
it("exclui conteúdo sensível atual e futuros campos, inclusive em objetos aninhados", () => {
  const secret="private-marker-do-not-log";
  const cyclic:Record<string,unknown>={};cyclic.self=cyclic;
  const line=serializeAgentEvent("agent.attempt.rejected",{...metadata,
    prompt:secret,args:{content:secret},response:secret,profile:secret,context:secret,GROQ_API_KEY:secret,
    message:secret,error:new Error(secret),futureSensitive:cyclic,toJSON:()=>({secret}),expectedContract:secret,
    fields:[{path:"campaign.budgetCents",code:"invalid_type",receivedType:"string",valueOrigin:"model",received:secret,expectedContract:secret,future:secret}],
    providerDiagnostic:{providerCode:"tool_use_failed",providerType:"invalid_request_error",bodyFormat:"JSON",failedGenerationPresent:true,message:secret,failed_generation:secret},
    warnings:[{ruleId:"NARRATIVE_METRIC_REVIEW",field:"strategy.rationale",category:"unsupported_metric",requiresHumanReview:true,value:secret}],
  });
  expect(line).not.toContain(secret);
  const parsed=JSON.parse(line);
  expect(parsed.fields).toEqual([{path:"campaign.budgetCents",code:"invalid_type",receivedType:"string",valueOrigin:"model"}]);
  expect(parsed.providerDiagnostic).toEqual({providerCode:"tool_use_failed",providerType:"invalid_request_error",bodyFormat:"JSON",failedGenerationPresent:true});
  expect(parsed.warnings[0]).not.toHaveProperty("value");
  expect(parsed).not.toHaveProperty("futureSensitive");
});
it("fields[] aceita somente caminhos com nomes conhecidos, índices limitados ou marcadores sanitizados",()=>{
 const parsed=JSON.parse(serializeAgentEvent("agent.attempt.rejected",{fields:[
   {path:"diagnosis.opportunities.0",code:"invalid_type"},
   {path:"campaign.*",code:"unrecognized_keys"},
   {path:"Conteúdo privado do usuário",code:"invalid_type"},
   {path:"diagnosis.summary.message",code:"invalid_type"},
   {path:"plan.actions.100.action",code:"invalid_type"},
   {path:"diagnosis.summary",code:"private-marker"},
 ],field:"https://private.invalid",ruleId:"private-marker",provider:"private-marker"}));
 expect(parsed.fields).toEqual([{path:"diagnosis.opportunities.0",code:"invalid_type"},{path:"campaign.*",code:"unrecognized_keys"},{path:"diagnosis.summary"}]);
 expect(parsed).not.toHaveProperty("field");expect(parsed).not.toHaveProperty("provider");expect(parsed).not.toHaveProperty("ruleId");
});
it("preserva correlação, decisão e status do retry sem inventar status em validação local",()=>{
 const retry=JSON.parse(serializeAgentEvent("agent.provider.retry",{correlationId,provider:"groq",stage:"provider",attempt:1,httpStatus:503,decision:"scheduled"}));
 expect(retry).toMatchObject({correlationId,provider:"groq",httpStatus:503,decision:"scheduled"});
 const validation=JSON.parse(serializeAgentEvent("agent.attempt.rejected",{...metadata,httpStatus:undefined}));
 expect(validation).not.toHaveProperty("httpStatus");
 expect(JSON.parse(serializeAgentEvent("agent.run.failed",{...metadata,attempt:3,httpStatus:NaN}))).not.toHaveProperty("httpStatus");
});
it("não executa toJSON e trata metadados malformados sem expor conteúdo",()=>{
 const toJSON=vi.fn(()=>({private:"private-marker"}));
 expect(serializeAgentEvent("agent.run.failed",{toJSON,prompt:"private-marker"})).toBe('{"event":"agent.run.failed"}');
 expect(toJSON).not.toHaveBeenCalled();
 expect(serializeAgentEvent("agent.run.failed",null)).toBe('{"event":"agent.run.failed"}');
});
