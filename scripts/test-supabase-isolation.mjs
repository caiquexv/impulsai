import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert(url && key?.startsWith("sb_publishable_"), "Configure a URL e a chave publicável de um projeto de teste.");
assert.equal(process.env.CONFIRM_SUPABASE_TEST_WRITES, "yes", "O teste cria dois perfis e duas sessões. Confirme a execução em um projeto de teste.");

const create = () => createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

function denied(result, action) {
  assert(result.error?.code === "42501", `Esperava negação de privilégios para ${action} (SQLSTATE 42501).`);
}

async function check() {
  const a = create();
  const b = create();
  const visitor = create();
  const runId = randomUUID();
  const marker = `[TESTE_ISOLAMENTO:${runId}]`;
  denied(await visitor.from("restaurants").select("id"), "leitura de perfil sem sessão");
  denied(await visitor.from("demo_partner_restaurants").select("id"), "leitura do catálogo sem sessão");

  const sessions = await Promise.all([a, b].map((client, index) => client.auth.signInAnonymously({
    options: { data: { purpose: "test_supabase_isolation", run_id: runId, fixture: index === 0 ? "A" : "B" } },
  })));
  assert(sessions.every(({ data, error }) => !error && data.session && data.user?.is_anonymous),
    "Não foi possível iniciar duas sessões anônimas de teste.");
  const [ownerA, ownerB] = sessions.map(({ data }) => data.user.id);
  assert(ownerA && ownerB && ownerA !== ownerB, "A e B precisam de identidades diferentes.");

  const catalog = await a.from("demo_partner_restaurants").select("*").order("id");
  assert(!catalog.error && catalog.data?.length === 6, "O catálogo precisa conter os seis cenários.");
  const original = catalog.data.find(({ id }) => id === "bistro-da-vila");
  assert(original, "Bistrô da Vila ausente.");

  const input = { partner_id: original.id, category: original.category, comer_fora: "YES", dine_in: "YES", notes: marker };
  const owners = [{ client: a, id: ownerA, label: "A" }, { client: b, id: ownerB, label: "B" }];
  const profiles = await Promise.all(owners.map(({ client, label }) => client.from("restaurants")
    .insert({ ...input, name: `${marker} Bistrô da Vila ${label}` }).select().single()));
  assert(profiles.every(({ data, error }, index) => !error && data?.source === "SIMULATED_PARTNER"
    && data.owner_id === owners[index].id && data.partner_id === original.id),
  "A importação deve criar snapshots privados vinculados às sessões.");
  const [first, second] = profiles.map(({ data }) => data);
  assert(first.id !== second.id, "Os perfis de A e B devem ser distintos.");
  assert((await a.from("restaurants").insert({ ...input, name: `${marker} duplicado` })).error?.code === "23505",
    "Somente um perfil por proprietário deve ser permitido.");

  const editedName = `${marker} Bistrô da Vila A editado`;
  const edited = await a.from("restaurants").update({ name: editedName, budget_cents: 0 }).eq("id", first.id).select().single();
  assert(!edited.error && edited.data.name === editedName && edited.data.budget_cents === 0,
    "A edição do próprio perfil deve preservar zero.");
  const persisted = await a.from("restaurants").select().eq("id", first.id).single();
  assert(!persisted.error && persisted.data.name === editedName && persisted.data.budget_cents === 0,
    "Uma nova leitura deve recuperar a edição de A.");
  const untouched = await b.from("restaurants").select().eq("id", second.id).single();
  assert(!untouched.error && untouched.data.name === second.name && untouched.data.budget_cents === null,
    "A edição de A deve preservar o perfil de B.");
  assert.deepEqual(untouched.data.imported_context, second.imported_context);
  const hidden = await b.from("restaurants").select("id").eq("id", first.id);
  assert(!hidden.error && hidden.data.length === 0, "B não deve ler o perfil de A.");
  const blocked = await b.from("restaurants").update({ name: `${marker} tentativa cruzada` }).eq("id", first.id).select("id");
  assert(!blocked.error && blocked.data.length === 0, "B não deve editar o perfil de A.");

  for (const changes of [{ imported_context: {} }, { source: "MANUAL" }, { owner_id: ownerA }]) {
    denied(await b.from("restaurants").update(changes).eq("id", second.id), "alteração de metadados protegidos");
  }

  // A chave já existe. O ID de sondagem é impossível pela constraint do catálogo.
  denied(await b.from("demo_partner_restaurants").insert(original), "inserção no catálogo");
  const absentId = "__authorization_probe__";
  denied(await b.from("demo_partner_restaurants").update({ name: marker }).eq("id", absentId), "atualização do catálogo");
  denied(await b.from("demo_partner_restaurants").delete().eq("id", absentId), "exclusão do catálogo");
  const reread = await b.from("demo_partner_restaurants").select("*").eq("id", original.id).single();
  assert(!reread.error, "Catálogo indisponível após os testes.");
  assert.deepEqual(reread.data, original);
  console.log(`Isolamento confirmado. Identificador dos dados fictícios deste teste: ${marker}`);
}

try {
  await check();
} catch (error) {
  console.error(error instanceof assert.AssertionError ? error.message.split("\n")[0] : "Falha no teste de integração.");
  process.exitCode = 1;
}
