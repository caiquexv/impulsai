import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AnalysisResult } from "@/components/analysis-result";
import { formatEvidence } from "@/lib/agent/evidence-view";
import type { RunView } from "@/lib/agent/repository";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), redirect: vi.fn() }));

const time = "2026-11-27T12:00:00Z";
const declared = (ref: string, statement: string | null) => formatEvidence({ kind: "DECLARED", ref, statement });

describe("formatação de evidências", () => {
  it("converte YES/NO/UNKNOWN em frases e preserva a referência técnica", () => {
    expect(declared("profile.comer_fora", "NO")).toMatchObject({ label: "Participação no Comer Fora", value: "Não participa", ref: "profile.comer_fora", recognized: true, source: "Informado pelo restaurante" });
    expect(declared("profile.comer_fora", "YES").value).toBe("Sim, participa (declarado pelo proprietário)");
    expect(declared("profile.dine_in", "YES").value).toBe("Sim, atende no salão");
    expect(declared("profile.dine_in", "UNKNOWN").value).toBe("Não informado");
    expect(declared("responses.budget", "NONE").value).toBe("Sem orçamento para incentivos");
  });

  it("valores desconhecidos não são reinterpretados", () => {
    expect(declared("profile.comer_fora", "MAYBE")).toMatchObject({ value: "MAYBE", recognized: false });
    expect(declared("profile.delivery_ticket_cents", "abc")).toMatchObject({ value: "abc", recognized: false });
    expect(declared("profile.unknown_field", "valor livre")).toMatchObject({ label: "Informação registrada", value: "valor livre", recognized: false });
    expect(declared("profile.unknown_field", "{\"a\":1}")).toMatchObject({ recognized: false, value: expect.stringContaining("formato técnico não reconhecido") });
    expect(declared("profile.goal", null)).toMatchObject({ value: "Sem valor registrado", recognized: false });
  });

  it("interpreta preferências promocionais sem exibir JSON", () => {
    const defined = JSON.stringify({ status: "DEFINED", allowedBenefitTypes: ["COURTESY", "COMPANION", "OTHER"], additionalDetails: "Só no almoço", otherDescription: "Degustação de sobremesa" });
    expect(declared("profile.promotional_preferences", defined).value).toBe("Aceita considerar: Cortesia, Acompanhantes, Outro benefício: Degustação de sobremesa. Detalhes: Só no almoço");
    expect(declared("profile.promotional_preferences", JSON.stringify({ status: "NONE", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null })).value).toBe("Não deseja sugestões promocionais");
    expect(declared("profile.promotional_preferences", JSON.stringify({ status: "UNDEFINED", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null })).value).toBe("Ainda não definidas");
    const invalid = declared("profile.promotional_preferences", JSON.stringify({ status: "DEFINED", allowedBenefitTypes: ["FREE_BEER"] }));
    expect(invalid.recognized).toBe(false);
    expect(invalid.value).not.toContain("{");
  });

  it("valores monetários, orçamento e histórico sintético", () => {
    expect(declared("profile.delivery_ticket_cents", "11000").value).toMatch(/R\$\s?110,00/);
    expect(declared("authorizedResources.budgetCents", "0 centavos").value).toMatch(/R\$\s?0,00 \(sem orçamento para incentivos\)/);
    expect(declared("authorizedResources.budgetCents", "50000 centavos").value).toMatch(/R\$\s?500,00/);
    const history = (ref: string, statement: string) => formatEvidence({ kind: "SYNTHETIC_DELIVERY", ref, statement });
    expect(history("history.orders", "420 pedidos · DELIVERY SYNTHETIC · 2026-10-01 a 2026-10-31")).toMatchObject({ value: "420 pedidos (01/10/2026 a 31/10/2026)", source: "Histórico de delivery (dados sintéticos)" });
    expect(history("history.rating_tenths", "47 décimos · DELIVERY SYNTHETIC · 2026-10-01 a 2026-10-31").value).toBe("4,7 de 5 (01/10/2026 a 31/10/2026)");
    expect(history("history.repeat_rate_bps", "1200 pontos-base · DELIVERY SYNTHETIC · 2026-10-01 a 2026-10-31").value).toBe("12% (01/10/2026 a 31/10/2026)");
    expect(history("history.weekday_orders", "[44,48,56,72,100,132,108] pedidos · DELIVERY SYNTHETIC · 2026-10-01 a 2026-10-31").value).toContain("Seg 44 · Ter 48");
    expect(history("history.orders", "formato inesperado")).toMatchObject({ recognized: false, value: "formato inesperado" });
  });

  it("diretrizes do playbook por descrição compreensível", () => {
    const playbook = (ref: string, statement: string) => formatEvidence({ kind: "PLAYBOOK", ref, statement });
    expect(playbook("S01", "Preparação para adesão. Investigar participação.")).toMatchObject({ label: "Estratégia: Preparação para adesão", value: "Preparação para adesão. Investigar participação.", ref: "S01" });
    expect(playbook("R-B02", "Rascunho requer participação e salão declarados como YES.")).toMatchObject({ label: "Regra comercial", ref: "R-B02" });
    expect(playbook("X99", "texto")).toMatchObject({ label: "Diretriz do playbook", value: "texto", recognized: false });
  });
});

const completed: NonNullable<RunView["completed"]> = {
  id: "a1b2c3d4-0000-4000-9000-000000000002", status: "COMPLETED", error_code: null, created_at: time, finished_at: time, lease_until: time,
  guidelines_version: "playbook-1.1.0/prompt-1.2.0/tools-2.0.1", provider_calls: 1,
  diagnosis: {
    summary: "Restaurante ainda não participa do Comer Fora.", opportunities: ["Consultar os canais oficiais."], gaps: ["Capacidade do salão a confirmar."],
    evidence: [
      { kind: "DECLARED", ref: "profile.comer_fora", statement: "NO" },
      { kind: "DECLARED", ref: "profile.promotional_preferences", statement: JSON.stringify({ status: "NONE", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null }) },
      { kind: "PLAYBOOK", ref: "S01", statement: "Preparação para adesão. Investigar participação." },
    ],
  },
  strategy: { primary: "S01", complementary: [], objective: "Preparar a adesão", rationale: "Participação não declarada." },
  plans: { outcome: "PREPARATION", reviewCriterion: "Revisar com o proprietário.", followUpQuestions: [],
    actions: [{ action: "Consultar requisitos do Comer Fora", responsible: "OWNER", channel: "site oficial iFood", timing: "por 3 dias", prerequisites: ["Acesso ao portal"], indicator: "Requisitos registrados", plannedCostCents: null }] },
  tool_summary: [{ tool: "save_diagnosis", status: "COMPLETED", at: time }],
};

describe("apresentação do resultado", () => {
  const markup = renderToStaticMarkup(createElement(AnalysisResult, { view: { latest: null, completed, campaign: null } }));

  it("seção recolhida 'Por que a IA recomendou isso?' sem YES/NO, JSON ou códigos como rótulo", () => {
    expect(markup).toMatch(/<details class="panel evidence-panel[^"]*"><summary[^>]*>.*Por que a IA recomendou isso\?/);
    expect(markup).not.toMatch(/<details[^>]*\sopen/);
    expect(markup).toContain("Não participa");
    expect(markup).toContain("Não deseja sugestões promocionais");
    expect(markup).toContain("Estratégia: Preparação para adesão");
    expect(markup).not.toMatch(/>NO<|>YES<|allowedBenefitTypes|&quot;status&quot;/);
    expect(markup).toContain("<code>profile.comer_fora</code>");
  });

  it("plano separa responsável, canal, prazo, indicador, custo e pré-requisitos, preservando o texto", () => {
    expect(markup).toContain("<div><dt>Responsável</dt><dd>Proprietário</dd></div>");
    expect(markup).toContain("<div><dt>Canal</dt><dd>site oficial iFood</dd></div>");
    expect(markup).toContain("<div><dt>Prazo</dt><dd>por 3 dias</dd></div>");
    expect(markup).toContain("<div><dt>Indicador</dt><dd>Requisitos registrados</dd></div>");
    expect(markup).toContain("<div><dt>Custo</dt><dd>Custo a confirmar</dd></div>");
    expect(markup).toContain("Pré-requisitos");
    expect(markup).not.toContain("Proprietáriosite oficial iFood");
  });

  it("o resultado vem só do registro persistido: renderizar de novo a mesma leitura produz o mesmo conteúdo", () => {
    const again = renderToStaticMarkup(createElement(AnalysisResult, { view: { latest: null, completed, campaign: null } }));
    expect(again).toBe(markup);
    expect(completed.diagnosis.evidence[1].statement).toContain("\"status\":\"NONE\"");
  });
});

vi.mock("@/lib/supabase/session", () => ({ requireOwner: vi.fn(async () => ({ client: { tag: "rls-client" }, user: { id: "owner-a" } })) }));
vi.mock("@/lib/commercial/restaurants", () => ({ getCommercialContext: vi.fn(async () => ({
  id: "restaurant-a", imported: null, responses: { budget: "NONE" },
  profile: { name: "Sakura Kitchen", goal: "Preparar a adesão", comer_fora: "NO", dine_in: "YES", budget_cents: 0 },
})) }));
vi.mock("@/lib/agent/repository", () => ({ readAgentView: vi.fn(), readDiagnosisHistory: vi.fn(async () => []) }));
vi.mock("@/app/(owner)/inteligencia-comercial/actions", () => ({ generateCommercialAnalysis: vi.fn() }));

describe("recuperação após navegação ou recarga", () => {
  it("a página lê o último diagnóstico persistido do restaurante da sessão a cada acesso", async () => {
    const { readAgentView } = await import("@/lib/agent/repository");
    vi.mocked(readAgentView).mockResolvedValue({ latest: null, completed, campaign: null });
    const { default: IntelligencePage } = await import("@/app/(owner)/inteligencia-comercial/page");
    const first = renderToStaticMarkup(await IntelligencePage());
    const second = renderToStaticMarkup(await IntelligencePage());
    expect(first).toContain("Restaurante ainda não participa do Comer Fora.");
    expect(second).toBe(first);
    expect(readAgentView).toHaveBeenCalledTimes(2);
    expect(readAgentView).toHaveBeenCalledWith({ tag: "rls-client" }, "restaurant-a");
  });
});

describe("histórico dedicado", () => {
  it("Inteligência preserva o resultado e orienta ao diagnóstico sem consultar o histórico", async () => {
    const { readAgentView, readDiagnosisHistory } = await import("@/lib/agent/repository");
    vi.mocked(readAgentView).mockResolvedValue({ latest: null, completed, campaign: null });
    vi.mocked(readDiagnosisHistory).mockClear();
    const { default: IntelligencePage } = await import("@/app/(owner)/inteligencia-comercial/page");
    const markup = renderToStaticMarkup(await IntelligencePage());
    expect(readDiagnosisHistory).not.toHaveBeenCalled();
    expect(markup).toContain("Restaurante ainda não participa do Comer Fora.");
    expect(markup).toContain('href="/diagnosticos"');
    expect(markup).toContain("Esta análise gerou um diagnóstico comercial, não uma campanha.");
    expect(markup).not.toContain("Diagnósticos anteriores");
    expect(markup).not.toContain("Esta análise gerou um rascunho de campanha.");
  });
});
