import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DiagnosisHistory } from "@/components/diagnosis-history";
import { readDiagnosisHistory, readDiagnosisView, type DiagnosisHistoryItem } from "@/lib/agent/repository";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/privileged", () => ({ createPrivilegedSupabaseClient: vi.fn() }));

const restaurantA = "a1b2c3d4-0000-4000-9000-0000000000aa";
const restaurantB = "a1b2c3d4-0000-4000-9000-0000000000bb";
const uuid = (n: number) => `a1b2c3d4-0000-4000-9000-${String(n).padStart(12, "0")}`;
type Row = Record<string, unknown> & { id: string; restaurant_id: string; created_at: string; status: string; tool_summary: { tool: string; status?: string; at?: string }[] };

function row(n: number, overrides: Partial<Row> = {}): Row {
  const at = new Date(Date.UTC(2026, 10, 20, 12, n)).toISOString();
  const tool = (overrides.tool_summary?.[0]?.tool ?? "save_diagnosis") as string;
  return {
    id: uuid(n), restaurant_id: restaurantA, status: "COMPLETED", error_code: null, created_at: at, lease_until: at, finished_at: at,
    guidelines_version: "playbook-1.1.0/prompt-1.2.0/tools-2.0.1", provider_calls: 1,
    diagnosis: { summary: `Resumo ${n}`, opportunities: [`Oportunidade ${n}`], gaps: [], evidence: [{ kind: "PLAYBOOK", ref: "S01", statement: "Preparação." }] },
    strategy: { primary: "S01", complementary: [], objective: `Objetivo ${n}`, rationale: "Justificativa." },
    plans: { outcome: tool === "save_diagnosis" ? "PREPARATION" : null, reviewCriterion: "Revisar.", followUpQuestions: [],
      actions: [{ action: `Ação ${n}`, responsible: "OWNER", channel: "Canais oficiais", timing: "por 3 dias", prerequisites: [], indicator: "Registro", plannedCostCents: null }] },
    tool_summary: [{ tool, status: "COMPLETED", at }],
    ...overrides,
  };
}

/** Cliente falso que aplica os filtros pedidos, como o PostgREST faria, e registra as operações. */
function fakeClient(table: Row[], options: { rlsRestaurant?: string; error?: boolean; historyError?: boolean; latestError?: boolean } = {}) {
  const calls: string[] = [];
  function builder(rows: Row[]) {
    let historyQuery = false;
    const api = {
      select(fields: string) { calls.push(`select:${fields.includes("diagnosis")}`); calls.push(`selectFields:${fields}`); return api; },
      eq(column: string, value: string) { calls.push(`eq:${column}`); rows = rows.filter((r) => r[column] === value); return api; },
      neq(column: string, value: string) { calls.push(`neq:${column}`); rows = rows.filter((r) => r[column] !== value); return api; },
      lt(column: string, value: string) { calls.push(`lt:${column}`); rows = rows.filter((r) => String(r[column]) < value); return api; },
      contains(column: string, value: string) {
        calls.push(`contains:${column}`);
        historyQuery = true;
        const wanted = JSON.parse(value) as { tool: string }[];
        rows = rows.filter((r) => wanted.every((w) => ((r[column] as { tool: string }[]) ?? []).some((item) => item.tool === w.tool)));
        return api;
      },
      order(column: string, { ascending }: { ascending: boolean }) { calls.push(`order:${column}`); rows = [...rows].sort((a, b) => (ascending ? 1 : -1) * String(a[column]).localeCompare(String(b[column]))); return api; },
      limit(count: number) { calls.push(`limit:${count}`); rows = rows.slice(0, count); return api; },
      abortSignal() {
        const failed = options.error || (historyQuery ? options.historyError : options.latestError);
        const result = failed ? { data: null, error: { message: "x" } } : { data: rows, error: null };
        return Object.assign(Promise.resolve(result), { maybeSingle: async () => ({ ...result, data: failed ? null : rows[0] ?? null }) });
      },
      update() { throw new Error("escrita não permitida"); }, insert() { throw new Error("escrita não permitida"); },
      delete() { throw new Error("escrita não permitida"); }, upsert() { throw new Error("escrita não permitida"); },
    };
    return api;
  }
  const client = {
    // RLS simulado: o cliente da sessão só enxerga linhas do restaurante do proprietário.
    from(name: string) { calls.push(`from:${name}`); return builder(table.filter((r) => !options.rlsRestaurant || r.restaurant_id === options.rlsRestaurant)); },
    rpc() { throw new Error("RPC não permitida"); },
  };
  return { client: client as never, calls };
}

let table: Row[];
beforeEach(() => { table = Array.from({ length: 9 }, (_, i) => row(i + 1)); });

describe("leitura do histórico", () => {
  it("ordena do mais recente ao mais antigo, limita a cinco e exclui o resultado atual", async () => {
    const current = table[8];
    const { client, calls } = fakeClient(table);
    const items = await readDiagnosisHistory(client, restaurantA, current);
    expect(items.map((item) => item.id)).toEqual([8, 7, 6, 5, 4].map(uuid));
    expect(items.some((item) => item.id === current.id)).toBe(false);
    expect(calls).toEqual(expect.arrayContaining(["from:agent_runs", "eq:restaurant_id", "eq:status", "contains:tool_summary", "neq:id", "lt:created_at", "order:created_at"]));
    expect(calls.some((call) => call.startsWith("update") || call.startsWith("insert"))).toBe(false);
  });

  it("sem resultado atual, lista os diagnósticos concluídos mais recentes", async () => {
    const items = await readDiagnosisHistory(fakeClient(table).client, restaurantA, null);
    expect(items).toHaveLength(5);
    expect(items[0].id).toBe(uuid(9));
  });

  it("mantém campanhas, execuções em andamento e falhas fora da lista", async () => {
    table = [row(1), row(2, { tool_summary: [{ tool: "create_campaign_draft" }] }), row(3, { status: "FAILED" }), row(4, { status: "RUNNING" }), row(5)];
    const items = await readDiagnosisHistory(fakeClient(table).client, restaurantA, null);
    expect(items.map((item) => item.id)).toEqual([uuid(5), uuid(1)]);
    expect(items.every((item) => item.tool_summary[0].tool === "save_diagnosis")).toBe(true);
  });

  it("isola por restaurante: filtro explícito e RLS da sessão", async () => {
    table = [row(1), row(2, { restaurant_id: restaurantB }), row(3, { restaurant_id: restaurantB }), row(4)];
    const explicit = await readDiagnosisHistory(fakeClient(table).client, restaurantA, null);
    expect(explicit.map((item) => item.id)).toEqual([uuid(4), uuid(1)]);
    const underRls = await readDiagnosisHistory(fakeClient(table, { rlsRestaurant: restaurantA }).client, restaurantB, null);
    expect(underRls).toEqual([]);
  });

  it("ignora registros antigos incompatíveis sem falhar e ainda mostra até cinco válidos", async () => {
    table = [
      row(1), row(2), row(3),
      row(4, { diagnosis: { summary: "sem evidências" } }), row(5, { plans: null }), row(6, { strategy: { primary: "S99" } }),
      row(7, { tool_summary: [] as never }), row(8), row(9), row(10),
    ];
    const items = await readDiagnosisHistory(fakeClient(table).client, restaurantA, null);
    expect(items.map((item) => item.id)).toEqual([10, 9, 8, 3, 2].map(uuid));
  });

  it("erro de leitura é sinalizado para a página tratar, sem escrita", async () => {
    await expect(readDiagnosisHistory(fakeClient(table, { error: true }).client, restaurantA, null)).rejects.toThrow("AGENT_HISTORY_READ_FAILED");
  });
});

describe("seção Diagnósticos anteriores", () => {
  const items = async () => readDiagnosisHistory(fakeClient(table).client, restaurantA, table[8]) as Promise<DiagnosisHistoryItem[]>;

  it("recolhida por padrão, com data, estratégia e resumo, e cada item expande plano e detalhes", async () => {
    const markup = renderToStaticMarkup(createElement(DiagnosisHistory, { items: await items() }));
    expect(markup).toMatch(/^<details class="panel diagnosis-history[^"]*" data-state="ready">/);
    expect(markup).not.toMatch(/<details[^>]*\sopen/);
    expect(markup).toContain("Diagnósticos anteriores (5)");
    expect(markup).toContain("Preparação para o Comer Fora · Preparação para adesão");
    expect(markup).toContain("Resumo 8");
    expect(markup).toMatch(/<time dateTime="2026-11-20T12:08:00.000Z">/);
    expect(markup.match(/<details class="history-item">/g)).toHaveLength(5);
    expect(markup).toContain("<div><dt>Prazo</dt><dd>por 3 dias</dd></div>");
    expect(markup).toContain("Objetivo 8");
    expect(markup).not.toContain("Resumo 9");
  });

  it("estado vazio e falha de leitura", () => {
    expect(renderToStaticMarkup(createElement(DiagnosisHistory, { items: [] }))).toContain("Nenhum diagnóstico anterior.");
    const failed = renderToStaticMarkup(createElement(DiagnosisHistory, { items: null }));
    expect(failed).toContain('data-state="unavailable"');
    expect(failed).toContain("O resultado atual não foi afetado.");
  });
});


describe("consulta da página dedicada", () => {
  it("lê seis diagnósticos e a última tentativa, em duas consultas limitadas da sessão", async () => {
    const { client, calls } = fakeClient(table);
    const result = await readDiagnosisView(client, restaurantA);
    expect(result.diagnoses?.map(r => r.id)).toEqual([9,8,7,6,5,4].map(uuid));
    expect(result.latest?.id).toBe(uuid(9));
    expect(result.latestUnavailable).toBe(false);
    expect(calls.filter(c => c === "from:agent_runs")).toHaveLength(2);
    expect(calls).toContain("limit:10");
    expect(calls).toContain("limit:1");
    expect(calls.some(c => c.includes("campaigns"))).toBe(false);
  });
  it("campanha mais recente não substitui nem entra no histórico de diagnósticos", async () => {
    table.push(row(10, { tool_summary:[{tool:"create_campaign_draft",status:"COMPLETED",at:"2026-11-20T12:10:00Z"}] }));
    const result = await readDiagnosisView(fakeClient(table).client, restaurantA);
    expect(result.latest?.id).toBe(uuid(10));
    expect(result.diagnoses?.[0].id).toBe(uuid(9));
    expect(result.diagnoses?.some(r => r.id === uuid(10))).toBe(false);
  });
  it("preserva a versão do perfil no histórico e distingue falha de leitura de lista vazia", async () => {
    const at = "2026-11-20T12:00:00Z";
    table = [row(1,{profile_updated_at:at})];
    expect((await readDiagnosisView(fakeClient(table).client,restaurantA)).diagnoses?.[0].profile_updated_at).toBe(at);
    expect((await readDiagnosisView(fakeClient([], {error:true}).client,restaurantA))).toEqual({diagnoses:null,latest:null,latestUnavailable:true});
    expect((await readDiagnosisView(fakeClient([]).client,restaurantA))).toEqual({diagnoses:[],latest:null,latestUnavailable:false});
  });
  it("um proprietário não acessa diagnósticos de outro restaurante", async () => {
    const result = await readDiagnosisView(fakeClient(table,{rlsRestaurant:restaurantA}).client,restaurantB);
    expect(result).toEqual({diagnoses:[],latest:null,latestUnavailable:false});
  });
  it("RUNNING expirado preserva a recuperação de timeout sem escrever", async () => {
    table = [row(1),row(2,{status:"RUNNING",lease_until:"2020-01-01T00:00:00Z"})];
    const result = await readDiagnosisView(fakeClient(table).client,restaurantA);
    expect(result.latest).toMatchObject({status:"FAILED",error_code:"PROVIDER_TIMEOUT"});
    expect(result.diagnoses?.[0].id).toBe(uuid(1));
  });
  it("limite de dez candidatos não promete recuperar registros válidos além da janela", async () => {
    table = Array.from({length:12},(_,i)=>row(i+1,i>=2?{plans:null}:{}));
    expect(await readDiagnosisHistory(fakeClient(table).client,restaurantA,null,6)).toEqual([]);
  });
});

it("falhas independentes das duas consultas não ocultam informações recuperadas", async () => {
  const partial = await readDiagnosisView(fakeClient(table,{latestError:true}).client,restaurantA);
  expect(partial.diagnoses).toHaveLength(6);expect(partial.latest).toBeNull();expect(partial.latestUnavailable).toBe(true);
  const historyFailed = await readDiagnosisView(fakeClient(table,{historyError:true}).client,restaurantA);
  expect(historyFailed.diagnoses).toBeNull();expect(historyFailed.latest?.id).toBe(uuid(9));expect(historyFailed.latestUnavailable).toBe(false);
});


it("leitura da última execução inclui tool_summary sem aumentar duas consultas", async () => {
  table.push(row(10,{tool_summary:[{tool:"create_campaign_draft",status:"COMPLETED",at:"2026-11-20T12:10:00Z"}]}));
  const {client,calls}=fakeClient(table);
  const result=await readDiagnosisView(client,restaurantA);
  expect(result.latest?.tool_summary[0].tool).toBe("create_campaign_draft");
  expect(calls.filter(c=>c.startsWith("selectFields:"))).toHaveLength(2);
  expect(calls.filter(c=>c.startsWith("selectFields:")).every(c=>c.includes("tool_summary"))).toBe(true);
  expect(calls.filter(c=>c==="from:agent_runs")).toHaveLength(2);
  expect(result.diagnoses?.[0].id).toBe(uuid(9));
});
it("falha posterior à campanha mantém status FAILED sem atribuir ferramenta de outra execução", async () => {
  table=[row(6),row(7,{tool_summary:[{tool:"create_campaign_draft",status:"COMPLETED",at:"2026-11-20T12:07:00Z"}]}),row(8,{status:"FAILED",tool_summary:[],error_code:"INVALID_TOOL_OUTPUT"})];
  const result=await readDiagnosisView(fakeClient(table).client,restaurantA);
  expect(result.latest).toMatchObject({id:uuid(8),status:"FAILED",tool_summary:[]});expect(result.diagnoses?.[0].id).toBe(uuid(6));
});
it("legado sem tool_summary na execução mais recente não inventa ferramenta", async () => {
  table=[row(1),row(2,{status:"FAILED",tool_summary:undefined as never})];
  const result=await readDiagnosisView(fakeClient(table).client,restaurantA);
  expect(result.latest?.tool_summary).toEqual([]);expect(result.latestUnavailable).toBe(false);
});
