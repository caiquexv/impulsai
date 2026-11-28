import "server-only";

import { z } from "zod";
import type { CommercialContext } from "@/lib/commercial/contracts";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/privileged";
import { guidelinesVersion } from "./guidelines";
import { diagnosisSchema, draftWindowSchema, outcome, planSchema, storedCampaignContent, strategySchema, validatedResultSchema, type ToolResult } from "./schemas";

const lease = z.iso.datetime({ offset: true });
const reservation = z.object({
  state: z.string(), runId: z.uuid().optional(), leaseUntil: lease.optional(), error: z.string().nullish(),
});
export type AgentLimits = {
  ownerRuns: number; ownerWindowSeconds: number; providerMinute: number; providerDay: number;
  attempts: number; leaseSeconds: number; maxOutputTokens: number;
};
export const AGENT_RPC_TIMEOUT_MS = 5_000;

export function createAgentRepository() {
  const client = createPrivilegedSupabaseClient();
  async function rpc<Result>(name: string, args: Record<string, unknown>, schema: z.ZodType<Result>): Promise<Result> {
    const { data, error } = await client.rpc(name, args).abortSignal(AbortSignal.timeout(AGENT_RPC_TIMEOUT_MS));
    if (error) throw new Error("AGENT_RPC_FAILED");
    return schema.parse(data);
  }
  return {
    reserve(context: CommercialContext, key: string, limits: AgentLimits) {
      return rpc("reserve_agent_run", {
        p_owner: context.ownerId, p_restaurant: context.id, p_profile_version: context.updatedAt,
        p_key: key, p_guidelines: guidelinesVersion, p_limit: limits.ownerRuns, p_window_seconds: limits.ownerWindowSeconds,
        p_lease_seconds: limits.leaseSeconds,
      }, reservation);
    },
    providerCall(ownerId: string, runId: string, limits: AgentLimits) {
      return rpc("reserve_agent_provider_call", {
        p_owner: ownerId, p_run: runId, p_minute_limit: limits.providerMinute,
        p_day_limit: limits.providerDay, p_attempt_limit: limits.attempts,
      }, z.string());
    },
    complete(ownerId: string, runId: string, result: ToolResult) {
      result = validatedResultSchema.parse(result);
      const { diagnosis, strategy, plan } = result.args;
      if (plan.actions.some(({ plannedCostCents }) => plannedCostCents !== null && plannedCostCents !== 0)) {
        throw new Error("INVALID_PLANNED_COST");
      }
      const plans = { ...plan, outcome: result.tool === "save_diagnosis" ? result.args.outcome : null };
      let campaign = null;
      if (result.tool === "create_campaign_draft") {
        const { startsAt, endsAt, budgetCents, ...content } = result.args.campaign;
        if (budgetCents !== 0) throw new Error("INVALID_COMMITMENT");
        const window = draftWindowSchema.parse({ startsAt, endsAt });
        campaign = { ...window, content };
      }
      return rpc("complete_agent_run", {
        p_owner: ownerId, p_run: runId, p_tool: result.tool, p_result: { diagnosis, strategy, plans }, p_campaign: campaign,
      }, z.string());
    },
    fail(ownerId: string, runId: string, code: string) {
      return rpc("fail_agent_run", { p_owner: ownerId, p_run: runId, p_code: code }, z.string());
    },
  };
}

export type AgentRepository = ReturnType<typeof createAgentRepository>;
const runRow = z.object({
  id: z.uuid(), status: z.enum(["RUNNING", "COMPLETED", "FAILED"]), error_code: z.string().nullable(),
  created_at: lease, lease_until: lease.nullable(), finished_at: lease.nullable(),
  guidelines_version: z.string(), provider_calls: z.number().int(),
  // Versão do perfil usada na análise; somente leitura, para indicar resultados anteriores à última edição.
  profile_updated_at: lease.nullish(),
});
const runFields = "id,status,error_code,created_at,lease_until,finished_at,guidelines_version,provider_calls,profile_updated_at";
function visibleRun(latest: z.infer<typeof runRow> | null) {
  const expired = latest?.status === "RUNNING" && (!latest.lease_until || Date.parse(latest.lease_until) <= Date.now());
  return expired ? { ...latest, status: "FAILED" as const, error_code: "PROVIDER_TIMEOUT" } : latest;
}
const completedRow = runRow.extend({
  diagnosis: diagnosisSchema, strategy: strategySchema, plans: planSchema.extend({ outcome: outcome.nullable() }),
  tool_summary: z.array(z.strictObject({
    tool: z.enum(["save_diagnosis", "create_campaign_draft"]), status: z.literal("COMPLETED"), at: lease,
  })).length(1),
});
// Read-only metadata for the Diagnostics page; incomplete/failed runs can have no terminal tool.
const diagnosisPageRunRow = runRow.extend({
  tool_summary: z.array(completedRow.shape.tool_summary.element).max(1).default([]),
});
const campaignRow = z.object({
  id: z.uuid(), slug: z.string(),
  content: storedCampaignContent, starts_at: lease, ends_at: lease, state: z.enum(["DRAFT", "ACTIVE", "ENDED"]), version: z.number().int().positive(),
});

export type RunView = Awaited<ReturnType<typeof readAgentView>>;
export async function readAgentView(client: ReturnType<typeof createSupabaseServerClient>, restaurantId: string) {
  const fields = runFields;
  const [recent, successful] = await Promise.all([
    client.from("agent_runs").select(fields).eq("restaurant_id", restaurantId).order("created_at", { ascending: false }).limit(1).abortSignal(AbortSignal.timeout(5000)).maybeSingle(),
    client.from("agent_runs").select(`${fields},diagnosis,strategy,plans,tool_summary`).eq("restaurant_id", restaurantId)
      .eq("status", "COMPLETED").order("created_at", { ascending: false }).limit(1).abortSignal(AbortSignal.timeout(5000)).maybeSingle(),
  ]);
  if (recent.error || successful.error) throw new Error("AGENT_READ_FAILED");
  const latest = recent.data ? runRow.parse(recent.data) : null;
  const completed = successful.data ? completedRow.parse(successful.data) : null;
  const trace = completed?.tool_summary[0];
  let campaign = null;
  if (completed && trace?.tool === "create_campaign_draft") {
    const draft = await client.from("campaigns").select("id,slug,content,starts_at,ends_at,state,version")
      .eq("restaurant_id", restaurantId).eq("agent_run_id", completed.id).abortSignal(AbortSignal.timeout(5000)).maybeSingle();
    if (draft.error || !draft.data) throw new Error("DRAFT_READ_FAILED");
    campaign = campaignRow.parse(draft.data);
  }
  return { latest: visibleRun(latest), completed, campaign };
}

export const DIAGNOSIS_HISTORY_LIMIT = 5;
// Folga limitada para descartar registros antigos incompatíveis sem deixar de mostrar até cinco válidos.
const HISTORY_FETCH_LIMIT = DIAGNOSIS_HISTORY_LIMIT * 2;
export const DIAGNOSIS_PAGE_LIMIT = 6;
export type DiagnosisHistoryItem = z.infer<typeof completedRow>;

/**
 * Diagnósticos (save_diagnosis) concluídos antes do resultado atual, do mais recente ao mais antigo.
 * Somente leitura, com o cliente da sessão: o RLS de agent_runs e o filtro por restaurant_id limitam ao
 * próprio restaurante. Rascunhos de campanha e registros fora do contrato atual são ignorados.
 */
export async function readDiagnosisHistory(
  client: ReturnType<typeof createSupabaseServerClient>, restaurantId: string,
  current: { id: string; created_at: string } | null,
  limit: 5 | 6 = DIAGNOSIS_HISTORY_LIMIT,
): Promise<DiagnosisHistoryItem[]> {
  let query = client.from("agent_runs")
    .select(`${runFields},diagnosis,strategy,plans,tool_summary`)
    .eq("restaurant_id", restaurantId).eq("status", "COMPLETED")
    .contains("tool_summary", JSON.stringify([{ tool: "save_diagnosis" }]));
  if (current) query = query.neq("id", current.id).lt("created_at", current.created_at);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(HISTORY_FETCH_LIMIT)
    .abortSignal(AbortSignal.timeout(5000));
  if (error) throw new Error("AGENT_HISTORY_READ_FAILED");
  const rows: unknown[] = Array.isArray(data) ? data : [];
  return rows.flatMap((row) => {
    const parsed = completedRow.safeParse(row);
    return parsed.success && parsed.data.status === "COMPLETED" && parsed.data.tool_summary[0].tool === "save_diagnosis" && parsed.data.plans.outcome !== null
      && (!current || parsed.data.id !== current.id) ? [parsed.data] : [];
  }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, Math.min(limit, DIAGNOSIS_PAGE_LIMIT));
}


/** Two bounded session reads; independent failures do not hide a diagnosis behind a campaign lookup. */
export async function readDiagnosisView(client: ReturnType<typeof createSupabaseServerClient>, restaurantId: string) {
  async function latestRun() {
    const { data, error } = await client.from("agent_runs").select(`${runFields},tool_summary`).eq("restaurant_id", restaurantId)
      .order("created_at", { ascending: false }).limit(1).abortSignal(AbortSignal.timeout(5000)).maybeSingle();
    if (error) throw new Error("AGENT_READ_FAILED");
    if (!data) return null;
    const row = diagnosisPageRunRow.parse(data);
    return { ...row, ...visibleRun(row) };
  }
  const [history, latest] = await Promise.allSettled([
    readDiagnosisHistory(client, restaurantId, null, DIAGNOSIS_PAGE_LIMIT), latestRun(),
  ]);
  return {
    diagnoses: history.status === "fulfilled" ? history.value : null,
    latest: latest.status === "fulfilled" ? latest.value : null,
    latestUnavailable: latest.status === "rejected",
  };
}
