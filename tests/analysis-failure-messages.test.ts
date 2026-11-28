import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { analysisFailureMessage, type RunResponse } from "@/lib/agent/status";
import { AnalysisControl } from "@/components/analysis-control";
import { generateCommercialAnalysis } from "@/app/(owner)/inteligencia-comercial/actions";

const hooks = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0, refresh: vi.fn() }));
vi.mock("react", async importOriginal => ({...await importOriginal<typeof import("react")>(),
  useEffect: () => {}, useRef: (value: unknown) => ({current:value}),
  useState: (initial: unknown) => { const i=hooks.cursor++; if(!(i in hooks.values))hooks.values[i]=initial;
    return [hooks.values[i], (value: unknown) => {hooks.values[i]=value;}]; },
}));
vi.mock("next/navigation", () => ({useRouter:()=>({refresh:hooks.refresh})}));
vi.mock("@/app/(owner)/inteligencia-comercial/actions", () => ({generateCommercialAnalysis:vi.fn()}));
afterEach(()=>{hooks.values=[];hooks.cursor=0;vi.resetAllMocks();});
const messages = [
  ["provider_tool_use", "O serviço de IA não conseguiu concluir a análise estruturada."],
  ["schema", "A IA retornou uma resposta incompatível com o formato esperado."],
  ["commercial_safety", "A proposta não passou pelas verificações comerciais. O sistema identificou informações que não puderam ser validadas com segurança. Nenhum novo resultado foi salvo."],
  [undefined, "Não foi possível concluir a análise. Tente novamente mais tarde."],
] as const;
function render() { hooks.cursor=0; return AnalysisControl({running:false,lastError:"INVALID_TOOL_OUTPUT"}); }
it.each(messages)("interface usa categoria imediata %s e descarta detalhes internos",async(category, expected)=>{
  const response={state:"FAILED",code:"INVALID_TOOL_OUTPUT",...(category?{failureCategory:category}:{}),
    ruleId:"PRIVATE_RULE",field:"private.field",prompt:"PRIVATE_PROMPT",profile:"PRIVATE_PROFILE",correlationId:"PRIVATE_ID"};
  vi.mocked(generateCommercialAnalysis).mockResolvedValue(response as RunResponse);
  const tree=render();
  const button=tree.props.children[0] as ReactElement<{onClick:()=>Promise<void>}>;
  await button.props.onClick();
  const markup=renderToStaticMarkup(render());
  expect(markup).toContain(expected);expect(markup).toContain('role="alert"');expect(markup).not.toContain("PRIVATE_");
  expect(hooks.refresh).toHaveBeenCalledOnce();
});
it("recarregamento sem categoria persistida usa apenas mensagem genérica",()=>{
  const markup=renderToStaticMarkup(createElement(AnalysisControl,{running:false,lastError:"INVALID_TOOL_OUTPUT"}));
  expect(markup).toContain(analysisFailureMessage("INVALID_TOOL_OUTPUT"));
  expect(markup).not.toContain("verificações comerciais");
});
it.each(["PRIVATE_SECRET",null,{}, {failureClass:"schema"}])("metadado desconhecido nunca vira texto público: %s",category=>{
  expect(analysisFailureMessage("INVALID_TOOL_OUTPUT",category)).toBe(analysisFailureMessage("INVALID_TOOL_OUTPUT"));
});
it("categoria não muda mensagem de outra causa",()=>{
  expect(analysisFailureMessage("PERSISTENCE_FAILED","commercial_safety")).not.toContain("verificações comerciais");
});
