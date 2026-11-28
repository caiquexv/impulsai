import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AnalysisResult, resultFreshness } from "@/components/analysis-result";
import { CampaignList } from "@/components/campaign-list";
import { readAgentView, type RunView } from "@/lib/agent/repository";
import { campaignAttention } from "@/lib/campaigns/contracts";
import { listCampaigns } from "@/lib/campaigns/service";
import { initialProfile, normalizeContext } from "@/lib/commercial/contracts";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { getRequestSession } from "@/lib/supabase/session";
import { syntheticCampaigns } from "@/app/previa/_fixtures";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), redirect: vi.fn() }));
vi.mock("@/lib/supabase/session", () => ({ getRequestSession: vi.fn() }));
vi.mock("@/lib/commercial/restaurants", () => ({ getCommercialContext: vi.fn() }));
vi.mock("@/lib/supabase/privileged", () => ({ createPrivilegedSupabaseClient: vi.fn() }));

const before = "2026-11-27T10:00:00+00:00";
const after = "2026-11-27T12:00:00+00:00";
const ids = { old: "a0000000-0000-4000-8000-000000000001", failed: "a0000000-0000-4000-8000-000000000002", draft: "c0000000-0000-4000-8000-000000000001" };

const completed: NonNullable<RunView["completed"]> = {
  id: ids.old, status: "COMPLETED", error_code: null, created_at: before, finished_at: before, lease_until: null,
  guidelines_version: "g", provider_calls: 1, profile_updated_at: before,
  diagnosis: { summary: "Resumo do resultado", opportunities: ["Oportunidade"], gaps: [], evidence: [{ kind: "PLAYBOOK", ref: "S02", statement: "x" }] },
  strategy: { primary: "S02", complementary: [], objective: "Divulgar", rationale: "Motivo" },
  plans: { outcome: null, reviewCriterion: "Critério", followUpQuestions: [],
    actions: [{ action: "Divulgar no salão", responsible: "OWNER", channel: "salão", timing: "por 3 dias", prerequisites: [], indicator: "Indicador", plannedCostCents: 0 }] },
  tool_summary: [{ tool: "create_campaign_draft", status: "COMPLETED", at: before }],
};
const campaign: NonNullable<RunView["campaign"]> = {
  id: ids.draft, slug: ids.draft, state: "DRAFT", version: 1, starts_at: before, ends_at: after,
  content: { kind: "ORGANIC", title: "Campanha anterior", message: "Mensagem", targetAudience: "Público", callToAction: "RETURN_INTENT",
    placement: "Mesa", staffGuidance: "Orientação", pendingConfirmations: [], promotionProposal: null },
};
const failed = { ...completed, id: ids.failed, status: "FAILED" as const, error_code: "INVALID_TOOL_OUTPUT", created_at: after, finished_at: after, profile_updated_at: after };
const running = { ...failed, status: "RUNNING" as const, error_code: null, finished_at: null };
const view = (latest: RunView["latest"], withCampaign = true): RunView => ({ latest, completed, campaign: withCampaign ? campaign : null });
const html = (value: RunView, profile?: string) => renderToStaticMarkup(createElement(AnalysisResult, { view: value, profileUpdatedAt: profile }));

describe("Inteligência: resultado anterior ao perfil ou a uma tentativa", () => {
  it("classifica a situação sem afirmar nada quando falta a data do perfil usado", () => {
    expect(resultFreshness(view(completed), before)).toEqual({ staleProfile: false, laterFailed: false, laterPending: false });
    expect(resultFreshness(view(completed), after).staleProfile).toBe(true);
    // Mesmo instante em formatos diferentes não é tratado como edição.
    expect(resultFreshness(view(completed), "2026-11-27T10:00:00.000Z").staleProfile).toBe(false);
    expect(resultFreshness({ ...view(completed), completed: { ...completed, profile_updated_at: null } }, after).staleProfile).toBe(false);
    expect(resultFreshness({ ...view(completed), completed: { ...completed, profile_updated_at: undefined } }, after).staleProfile).toBe(false);
    expect(resultFreshness(view(completed)).staleProfile).toBe(false);
    expect(resultFreshness(view(failed), before)).toMatchObject({ laterFailed: true, laterPending: false });
    expect(resultFreshness(view(running), before)).toMatchObject({ laterFailed: false, laterPending: true });
    expect(resultFreshness({ latest: null, completed: null, campaign: null }, after)).toEqual({ staleProfile: false, laterFailed: false, laterPending: false });
  });

  it("resultado atual não mostra aviso", () => {
    const markup = html(view(completed), before);
    expect(markup).not.toContain("data-result-notice");
    expect(markup).not.toContain("data-draft-notice");
    expect(markup).not.toContain("Último resultado concluído.");
  });

  it("perfil editado depois da análise: aviso no resultado e no rascunho, sem esconder o conteúdo", () => {
    const markup = html(view(completed), after);
    expect(markup).toContain("data-result-notice");
    expect(markup).toContain("Resultado anterior à última edição do perfil.");
    expect(markup).toContain("Gere uma nova análise para atualizá-la.");
    expect(markup).toContain("Rascunho gerado com o perfil anterior.");
    expect(markup).toContain("Campanha anterior");
    expect(markup).toContain("Resumo do resultado");
  });

  it("tentativa mais recente falhou: informa que não houve novo resultado", () => {
    const markup = html(view(failed), before);
    expect(markup).toContain("A tentativa mais recente não gerou um novo resultado.");
    expect(markup).not.toContain("Resultado anterior à última edição do perfil.");
    const both = html(view(failed), after);
    expect(both).toContain("Resultado anterior à última edição do perfil.");
    expect(both).toContain("A tentativa mais recente não gerou um novo resultado.");
  });

  it("análise em andamento mantém a indicação discreta existente", () => {
    const markup = html(view(running), before);
    expect(markup).toContain("Último resultado concluído.");
    expect(markup).not.toContain("data-result-notice");
  });

  it("rascunho já publicado não recebe o aviso de revisão do rascunho", () => {
    const markup = html({ ...view(completed), campaign: { ...campaign, state: "ACTIVE" } }, after);
    expect(markup).toContain("data-result-notice");
    expect(markup).not.toContain("data-draft-notice");
  });

  it("readAgentView lê a versão do perfil usada, apenas como leitura", async () => {
    const selects: string[] = [];
    const rows: Record<string, unknown> = { recent: failed, completed, campaign };
    const client = { from: (table: string) => {
      let completedOnly = false;
      const q: Record<string, unknown> = {
        select: (fields: string) => { selects.push(`${table}:${fields}`); return q; },
        eq: (key: string, value: unknown) => { if (key === "status" && value === "COMPLETED") completedOnly = true; return q; },
        order: () => q, limit: () => q, abortSignal: () => q,
        maybeSingle: async () => ({ data: table === "campaigns" ? rows.campaign : completedOnly ? rows.completed : rows.recent, error: null }),
      };
      return q;
    } };
    const result = await readAgentView(client as never, "r");
    expect(selects.filter((s) => s.startsWith("agent_runs:")).every((s) => s.includes("profile_updated_at"))).toBe(true);
    expect(result.completed?.profile_updated_at).toBe(before);
    expect(result.latest?.status).toBe("FAILED");
    expect(result.campaign?.id).toBe(ids.draft);
  });
});

describe("Campanhas: data de criação e ação pendente", () => {
  const profileUpdatedAt = after;
  const base = { reviewedProfileUpdatedAt: after, profileUpdatedAt, eligible: true };

  it("rascunho aguarda revisão; publicada fica indisponível se o perfil mudou ou deixou de ser elegível", () => {
    expect(campaignAttention({ ...base, state: "DRAFT", status: "DRAFT", reviewedProfileUpdatedAt: null })).toBe("REVIEW_PENDING");
    expect(campaignAttention({ ...base, state: "ACTIVE", status: "LIVE" })).toBeNull();
    expect(campaignAttention({ ...base, state: "ACTIVE", status: "LIVE", reviewedProfileUpdatedAt: "2026-11-27T12:00:00.000Z" })).toBeNull();
    expect(campaignAttention({ ...base, state: "ACTIVE", status: "LIVE", reviewedProfileUpdatedAt: before })).toBe("PUBLIC_UNAVAILABLE");
    expect(campaignAttention({ ...base, state: "ACTIVE", status: "SCHEDULED", reviewedProfileUpdatedAt: before })).toBe("PUBLIC_UNAVAILABLE");
    expect(campaignAttention({ ...base, state: "ACTIVE", status: "LIVE", eligible: false })).toBe("PUBLIC_UNAVAILABLE");
    expect(campaignAttention({ ...base, state: "ACTIVE", status: "LIVE", reviewedProfileUpdatedAt: null })).toBe("PUBLIC_UNAVAILABLE");
    expect(campaignAttention({ ...base, state: "ACTIVE", status: "EXPIRED", reviewedProfileUpdatedAt: before })).toBeNull();
    expect(campaignAttention({ ...base, state: "ENDED", status: "ENDED", reviewedProfileUpdatedAt: before })).toBeNull();
  });

  it("lista mostra criação e selo de ação; prévias sem esses campos continuam iguais", () => {
    const markup = renderToStaticMarkup(createElement(CampaignList, { campaigns: [
      { ...syntheticCampaigns[0], createdAt: before, attention: "REVIEW_PENDING" },
      { ...syntheticCampaigns[1], createdAt: after, attention: "PUBLIC_UNAVAILABLE" },
      { ...syntheticCampaigns[2], createdAt: before, attention: null },
    ] }));
    expect(markup).toContain("Criada em");
    expect(markup).toContain("Aguarda sua revisão e aprovação");
    expect(markup).toContain("Página pública indisponível: o perfil mudou depois da aprovação");
    expect(markup.match(/data-attention=/g)).toHaveLength(2);
    const legacy = renderToStaticMarkup(createElement(CampaignList, { campaigns: syntheticCampaigns }));
    expect(legacy).not.toContain("Criada em");
    expect(legacy).not.toContain("data-attention");
  });

  describe("listCampaigns", () => {
    const owner = "b0000000-0000-4000-8000-000000000002";
    const context = normalizeContext({ ...initialProfile({ name: "Restaurante sintético", category: "Café", comer_fora: "YES", dine_in: "YES", budget_cents: 0,
      promotional_preferences: { status: "NONE", allowedBenefitTypes: [], otherDescription: null, additionalDetails: null } }),
      id: "b0000000-0000-4000-8000-000000000001", benefits: "", owner_id: owner, source: "MANUAL", partner_id: null, imported_context: null,
      imported_at: null, onboarding_completed_at: before, updated_at: after });
    let fields = "";
    const data = [
      { id: "d1", slug: "d1", content: { title: "Rascunho", kind: "ORGANIC" }, state: "DRAFT", version: 1, starts_at: before, ends_at: "2027-01-01T00:00:00+00:00", created_at: after, reviewed_profile_updated_at: null },
      { id: "d2", slug: "d2", content: { title: "No ar", kind: "ORGANIC" }, state: "ACTIVE", version: 2, starts_at: before, ends_at: "2027-01-01T00:00:00+00:00", created_at: before, reviewed_profile_updated_at: before },
    ];
    beforeEach(() => {
      const q: Record<string, unknown> = { select: (value: string) => { fields = value; return q; }, eq: () => q, order: () => q, limit: async () => ({ data, error: null }) };
      vi.mocked(getRequestSession).mockResolvedValue({ user: { id: "u" }, client: { from: () => q } } as never);
      vi.mocked(getCommercialContext).mockResolvedValue(context);
    });

    it("lê criação e revisão e calcula a ação pendente no servidor", async () => {
      const list = await listCampaigns();
      expect(fields).toContain("created_at");
      expect(fields).toContain("reviewed_profile_updated_at");
      expect(list.map(({ id, createdAt, attention }) => ({ id, createdAt, attention }))).toEqual([
        { id: "d1", createdAt: after, attention: "REVIEW_PENDING" },
        { id: "d2", createdAt: before, attention: "PUBLIC_UNAVAILABLE" },
      ]);
    });
  });
});
