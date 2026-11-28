import { mkdir, open, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const guidance = {
  MISSING_API_KEY: "Configure GROQ_API_KEY no ambiente do processo.",
  MODULE_LOAD_FAILED: "Use Node.js 24 e confira as dependências locais e o loader.",
  INVALID_CONFIGURATION: "Use --allow-api e, opcionalmente, --all. Confira as fixtures locais.",
  BENCHMARK_LOCKED: "Outro processo possui o lock. Aguarde sua conclusão.",
  FILESYSTEM_ERROR: "Confira acesso de escrita ao diretório temporário e à pasta .agent-benchmark.",
};
export async function acquireLock(path) {
  // Serializa inclusive a recuperação, evitando remover o lock de um novo concorrente.
  let guard;
  try { guard = await open(path + ".recovery", "wx"); }
  catch (error) {
    if (error.code === "EEXIST") throw Object.assign(new Error(), { code: "BENCHMARK_LOCKED" });
    throw error;
  }
  const token = randomUUID();
  try {
    try {
      const information = await stat(path);
      const content = await readFile(path, "utf8");
      let owner;
      try { owner = JSON.parse(content); } catch { /* Lock legado vazio ou inválido. */ }
      let stale = false;
      if (Number.isInteger(owner?.pid) && owner.pid > 0) {
        try { process.kill(owner.pid, 0); }
        catch (error) { stale = error.code === "ESRCH"; }
      } else {
        // Lock legado não prova ausência de um processo. Só recuperar após cinco minutos.
        stale = Date.now() - information.mtimeMs > 300_000;
      }
      if (!stale) throw Object.assign(new Error(), { code: "BENCHMARK_LOCKED" });
      await unlink(path);
    } catch (error) { if (error.code !== "ENOENT") throw error; }
    const handle = await open(path, "wx");
    try { await handle.writeFile(JSON.stringify({ pid: process.pid, token })); }
    finally { await handle.close(); }
  } finally {
    await guard.close();
    await unlink(path + ".recovery");
  }
  return async () => {
    const owner = JSON.parse(await readFile(path, "utf8"));
    if (owner.token === token) await unlink(path);
  };
}

export async function runBenchmarkCli({
  args = process.argv.slice(2), apiKey = process.env.GROQ_API_KEY,
  root = new URL("../", import.meta.url),
  load = async () => {
    await import("./agent-benchmark-loader.mjs");
    const fixtures = await import("../src/lib/agent/benchmark-fixtures.ts");
    const benchmark = await import("../src/lib/agent/groq-benchmark.ts");
    return { ...fixtures, ...benchmark };
  },
  lock = () => acquireLock(join(tmpdir(), "restaurant-growth-ai-groq-benchmark.lock")),
  makeDirectory = mkdir, save = writeFile, log = console.log, errorLog = console.error,
} = {}) {
  let stage = "configuration";
  let release;
  try {
    const major = Number(process.versions.node.split(".")[0]);
    if (major < 24 || !args.includes("--allow-api") || args.some((arg) => !["--all", "--allow-api"].includes(arg))) {
      throw Object.assign(new Error(), { code: "INVALID_CONFIGURATION" });
    }
    if (!apiKey?.trim()) throw Object.assign(new Error(), { code: "MISSING_API_KEY" });
    stage = "module_load";
    const { benchmarkFixtures, runGroqBenchmark } = await load();
    stage = "lock";
    release = await lock();
    stage = "fixtures";
    const fixtures = await benchmarkFixtures(fileURLToPath(new URL("supabase/migrations/20261125000200_seed_demo_partners.sql", root)));
    const all = args.includes("--all");
    const selected = all ? fixtures : ["sakura-kitchen", "raiz-natural", "bistro-da-vila"].map((id) => fixtures.find((fixture) => fixture.id === id));
    if (fixtures.length !== 6 || selected.some((fixture) => !fixture)) throw Object.assign(new Error(), { code: "INVALID_CONFIGURATION" });
    stage = "directory";
    const directory = new URL(".agent-benchmark/", root);
    await makeDirectory(directory, { recursive: true, mode: 0o700 });
    // Verifica a escrita antes de consumir a cota.
    const prefix = Date.now() + "-" + randomUUID();
    const metricsPath = new URL(prefix + "-metrics.json", directory);
    await save(metricsPath, JSON.stringify({ state: "STARTED", calls: 0 }), { mode: 0o600 });
    stage = "generation";
    const report = await runGroqBenchmark(selected, all ? 6 : 3);
    stage = "reports";
    await save(new URL(prefix + "-review.json", directory), JSON.stringify(report.review, null, 2), { mode: 0o600 });
    const metrics = { realApi: report.realApi, calls: report.calls, metrics: report.metrics };
    await save(metricsPath, JSON.stringify(metrics, null, 2), { mode: 0o600 });
    log(JSON.stringify(metrics, null, 2));
    log("Relatórios locais disponíveis em .agent-benchmark.");
    return 0;
  } catch (error) {
    const code = error.code === "BENCHMARK_LOCKED" ? error.code
      : stage === "module_load" ? "MODULE_LOAD_FAILED"
        : ["MISSING_API_KEY", "INVALID_CONFIGURATION"].includes(error.code) ? error.code
          : stage === "fixtures" || stage === "generation" ? "INVALID_CONFIGURATION" : "FILESYSTEM_ERROR";
    errorLog(JSON.stringify({ code, stage, guidance: guidance[code] }));
    return 1;
  } finally {
    if (release) {
      try { await release(); }
      catch { errorLog(JSON.stringify({ code: "FILESYSTEM_ERROR", stage: "lock_release", guidance: guidance.FILESYSTEM_ERROR })); }
    }
  }
}
