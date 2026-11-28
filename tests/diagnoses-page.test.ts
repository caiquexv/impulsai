import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import DiagnosesPage, { metadata } from "@/app/(owner)/diagnosticos/page";
import { AnalysisResult } from "@/components/analysis-result";
import { OwnerNavigation } from "@/components/owner-navigation";
import { DiagnosisHistory } from "@/components/diagnosis-history";
import { readDiagnosisView, type DiagnosisHistoryItem } from "@/lib/agent/repository";
import { requireOwner } from "@/lib/supabase/session";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { config } from "@/proxy";

vi.mock("server-only", () => ({}));
const nav = vi.hoisted(() => ({pathname:"/diagnosticos"}));
vi.mock("next/navigation", () => ({usePathname:()=>nav.pathname,redirect:(url:string)=>{throw Error("redirect:"+url);}}));
vi.mock("@/app/actions", () => ({endSession:vi.fn()}));
vi.mock("@/lib/supabase/session", () => ({requireOwner:vi.fn()}));
vi.mock("@/lib/commercial/restaurants", () => ({getCommercialContext:vi.fn()}));
vi.mock("@/lib/agent/repository", () => ({readDiagnosisView:vi.fn()}));
const time = "2026-11-27T10:00:00Z";
const currentTime = "2026-11-27T11:00:00Z";
const client = {tag:"session-client"};
function diagnosis(n:number): DiagnosisHistoryItem {
  const at = `2026-11-27T10:${String(n).padStart(2,"0")}:00Z`;
  return {id:`a4400000-0000-4000-9000-${String(n).padStart(12,"0")}`,status:"COMPLETED",error_code:null,created_at:at,lease_until:at,finished_at:at,
    guidelines_version:"playbook-1.1.0/prompt-1.2.2/tools-2.0.1",provider_calls:1,profile_updated_at:time,
    diagnosis:{summary:`Diagnóstico salvo ${n}`,opportunities:["Organizar comunicação no salão."],gaps:["Capacidade a confirmar."],evidence:[{kind:"DECLARED",ref:"profile.comer_fora",statement:"NO"}]},
    strategy:{primary:"S01",complementary:[],objective:"Preparar decisões comerciais",rationale:"A participação requer esclarecimento."},
    plans:{outcome:"PREPARATION",reviewCriterion:"Revisar com o proprietário.",followUpQuestions:["Qual é a capacidade disponível?"],actions:[{action:"Confirmar capacidade do salão.",responsible:"OWNER",channel:"Gestão interna",timing:"Antes da adesão",prerequisites:[],indicator:"Capacidade registrada",plannedCostCents:null}]},
    tool_summary:[{tool:"save_diagnosis",status:"COMPLETED",at}]};
}
const current = diagnosis(6);
beforeEach(() => {
  vi.resetAllMocks();nav.pathname="/diagnosticos";
  vi.mocked(requireOwner).mockResolvedValue({client,user:{id:"owner-session"}} as never);
  vi.mocked(getCommercialContext).mockResolvedValue({id:"restaurant-session",updatedAt:time} as never);
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[current],latest:current,latestUnavailable:false});
});
it("rota autenticada consulta apenas o restaurante da sessão e mostra detalhes completos", async () => {
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(requireOwner).toHaveBeenCalledTimes(1);
  expect(getCommercialContext).toHaveBeenCalledWith(client,"owner-session");
  expect(readDiagnosisView).toHaveBeenCalledWith(client,"restaurant-session");
  expect(metadata.title).toBe("Diagnósticos comerciais · ImpulsAÍ");
  for(const text of ["Diagnósticos comerciais","Análises e recomendações para orientar as decisões do seu restaurante.","Ele não é uma campanha e não pode ser publicado diretamente.","Diagnóstico preliminar","Oportunidades propostas","Lacunas e hipóteses a validar","Proposta de estratégia e plano de ação","Por que a IA recomendou isso?","Perguntas para avançar","Capacidade registrada"])expect(markup).toContain(text);
  expect(markup).not.toContain("Revisar rascunho");
});
it("sem sessão não consulta contexto nem histórico", async () => {
  vi.mocked(requireOwner).mockRejectedValue(Error("redirect:/?sessao=necessaria"));
  await expect(DiagnosesPage()).rejects.toThrow("redirect:/?sessao=necessaria");
  expect(getCommercialContext).not.toHaveBeenCalled();expect(readDiagnosisView).not.toHaveBeenCalled();
});
it("sem perfil redireciona para onboarding sem consultar diagnósticos", async () => {
  vi.mocked(getCommercialContext).mockResolvedValue(null);
  await expect(DiagnosesPage()).rejects.toThrow("redirect:/onboarding");expect(readDiagnosisView).not.toHaveBeenCalled();
});
it("estado vazio não promete campanha e oferece a página de geração", async () => {
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[],latest:null,latestUnavailable:false});
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup).toContain("Nenhum diagnóstico criado.");expect(markup).toContain('href="/inteligencia-comercial"');expect(markup).not.toContain("Diagnóstico mais recente disponível");
});
it("histórico limitado, recolhido, com todos os detalhes e IDs únicos", async () => {
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[current,diagnosis(5),diagnosis(4)],latest:current,latestUnavailable:false});
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup).toContain("Diagnósticos anteriores (2)");expect(markup).toContain("até seis diagnósticos");expect(markup).toContain("incompatíveis podem não aparecer");
  expect(markup).not.toMatch(/<details class="history-item"[^>]*\sopen(?:[\s=>])/);
  expect(markup.match(/<details[^>]*class="[^"]*diagnosis-history[^>]*>/)?.[0]).toContain('open=""');
  const ids=[...markup.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);expect(new Set(ids).size).toBe(ids.length);
  expect(markup.match(/Por que a IA recomendou isso\?/g)).toHaveLength(3);
  expect(markup.indexOf("Diagnóstico salvo 5")).toBeLessThan(markup.indexOf("Diagnóstico salvo 4"));
});
it("perfil alterado e tentativa falha preservam diagnóstico salvo e avisos", async () => {
  vi.mocked(getCommercialContext).mockResolvedValue({id:"restaurant-session",updatedAt:currentTime} as never);
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[current],latest:{...current,id:diagnosis(7).id,status:"FAILED",error_code:"INVALID_TOOL_OUTPUT"},latestUnavailable:false});
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup).toContain("Resultado anterior à última edição do perfil.");expect(markup).toContain("A tentativa mais recente não gerou um novo resultado.");expect(markup).toContain("Diagnóstico salvo 6");
});
it("erro de leitura do histórico não se confunde com ausência de diagnósticos", async () => {
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:null,latest:null,latestUnavailable:true});
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup).toContain('role="alert"');expect(markup).toContain("Não foi possível consultar os diagnósticos");expect(markup).not.toContain("Nenhum diagnóstico criado.");
});
it("falha apenas na consulta da tentativa preserva o diagnóstico", async () => {
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[current],latest:null,latestUnavailable:true});
  const markup=renderToStaticMarkup(await DiagnosesPage());expect(markup).toContain("Não foi possível verificar a tentativa mais recente");expect(markup).toContain("Diagnóstico salvo 6");
});
it("tentativa falha sem diagnóstico mantém aviso e estado vazio", async () => {
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[],latest:{...current,status:"FAILED"},latestUnavailable:false});
  const markup=renderToStaticMarkup(await DiagnosesPage());expect(markup).toContain("A tentativa mais recente não gerou um novo resultado.");expect(markup).toContain("Nenhum diagnóstico criado.");
});
it("resultado identifica a ferramenta persistida, sem chamar diagnóstico de campanha", () => {
  const render=(completed:DiagnosisHistoryItem)=>renderToStaticMarkup(createElement(AnalysisResult,{view:{latest:completed,completed,campaign:null},showResultNavigation:true}));
  const diagnosisMarkup=render(current);expect(diagnosisMarkup).toContain('href="/diagnosticos"');expect(diagnosisMarkup).not.toContain("Esta análise gerou um rascunho de campanha.");
  const campaign={...current,plans:{...current.plans,outcome:null},tool_summary:[{...current.tool_summary[0],tool:"create_campaign_draft" as const}]};
  const campaignMarkup=render(campaign);expect(campaignMarkup).toContain("Esta análise gerou um rascunho de campanha.");expect(campaignMarkup).toContain('href="/campanhas"');expect(campaignMarkup).not.toContain("Esta análise gerou um diagnóstico comercial");
});
it("navegação inclui Diagnósticos, destaca só a rota atual e mantém renovação no Proxy", () => {
  const markup=renderToStaticMarkup(createElement(OwnerNavigation,{complete:true}));
  expect(markup.match(/<a[^>]*href="\/diagnosticos"[^>]*>/)?.[0]).toContain('aria-current="page"');
  expect(markup.match(/aria-current="page"/g)).toHaveLength(1);
  expect(markup.indexOf('href="/diagnosticos"')).toBeGreaterThan(markup.indexOf('href="/inteligencia-comercial"'));
  expect(config.matcher).toContain("/diagnosticos/:path*");
});
it("histórico escapa texto arbitrário e não publica diagnósticos", () => {
  const malicious={...current,diagnosis:{...current.diagnosis,summary:'<script>alert("synthetic")</script>'}};
  const markup=renderToStaticMarkup(createElement(DiagnosisHistory,{items:[malicious]}));
  expect(markup).not.toContain("<script>");expect(markup).toContain("&lt;script&gt;");expect(markup).not.toContain("Aprovar e publicar");
});


it("último diagnóstico concluído não recebe aviso de outra execução", async () => {
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup).not.toContain("A análise mais recente gerou um rascunho de campanha.");
  expect(markup).not.toContain("Último resultado concluído.");
  expect(markup).not.toContain("A tentativa mais recente não gerou");
});
it("campanha posterior não apresenta diagnóstico antigo como último resultado concluído", async () => {
  const newer={...diagnosis(7),tool_summary:[{...diagnosis(7).tool_summary[0],tool:"create_campaign_draft" as const}]};
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[current],latest:newer,latestUnavailable:false});
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup).toContain('href="/campanhas"');expect(markup).toContain("A análise mais recente gerou um rascunho de campanha.");
  expect(markup).toContain("Diagnóstico salvo 6");expect(markup).not.toContain("Último resultado concluído.");
  expect(markup).not.toContain("Você está vendo o último resultado concluído.");
});
it("falha após campanha fala do diagnóstico disponível, sem afirmar que foi o último resultado", async () => {
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[current],latest:{...diagnosis(8),status:"FAILED",tool_summary:[]},latestUnavailable:false});
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup).toContain("A tentativa mais recente não gerou um novo resultado. Este é o diagnóstico mais recente disponível.");
  expect(markup).not.toContain("Você está vendo o último resultado concluído.");expect(markup).not.toContain("A análise mais recente gerou um rascunho de campanha.");
});
it("execução RUNNING possui aviso próprio e preserva o diagnóstico anterior", async () => {
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[current],latest:{...diagnosis(7),status:"RUNNING",tool_summary:[]},latestUnavailable:false});
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup).toContain("Uma nova análise está em andamento.");expect(markup).not.toContain("Último resultado concluído.");expect(markup).toContain("Diagnóstico salvo 6");
});
it("perfil alterado gera aviso só no diagnóstico principal, não nos históricos", async () => {
  vi.mocked(getCommercialContext).mockResolvedValue({id:"restaurant-session",updatedAt:currentTime} as never);
  vi.mocked(readDiagnosisView).mockResolvedValue({diagnoses:[current,diagnosis(5),diagnosis(4)],latest:current,latestUnavailable:false});
  const markup=renderToStaticMarkup(await DiagnosesPage());
  expect(markup.match(/Resultado anterior à última edição do perfil\./g)).toHaveLength(1);
  expect(markup.match(/data-result-notice/g)).toHaveLength(1);
  expect(markup).toContain("Diagnósticos anteriores (2)");expect(markup).toContain("Diagnóstico salvo 5");
});
