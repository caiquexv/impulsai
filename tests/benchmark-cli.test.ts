import { mkdtemp, writeFile, utimes, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { acquireLock, runBenchmarkCli } from "../scripts/agent-benchmark-runtime.mjs";

const directories: string[] = [];
afterEach(async () => { for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true }); });
async function directory() { const path = await mkdtemp(join(tmpdir(), "benchmark-cli-test-")); directories.push(path); return path; }
function dependencies() {
  const run = vi.fn().mockResolvedValue({ realApi: true, calls: 3, metrics: [], review: [] });
  return {
    args: ["--allow-api"], apiKey: "fixture-secret",
    load: vi.fn().mockResolvedValue({
      benchmarkFixtures: vi.fn().mockResolvedValue(["sakura-kitchen", "raiz-natural", "bistro-da-vila", "a", "b", "c"].map((id) => ({ id }))),
      runGroqBenchmark: run,
    }),
    lock: vi.fn().mockResolvedValue(vi.fn()), makeDirectory: vi.fn(), save: vi.fn(), log: vi.fn(), errorLog: vi.fn(),
    run,
  };
}
it("bloqueia chave ausente antes de carregar ou chamar o provedor", async () => {
  const deps = dependencies(); deps.apiKey = "";
  expect(await runBenchmarkCli(deps)).toBe(1);
  expect(deps.load).not.toHaveBeenCalled();
  expect(deps.errorLog.mock.calls[0][0]).toContain("MISSING_API_KEY");
});
it.each(["module", "directory", "configuration"])("expõe falha sanitizada na etapa %s", async (stage) => {
  const deps = dependencies();
  if (stage === "module") deps.load.mockRejectedValue(new Error("fixture-secret"));
  if (stage === "directory") deps.makeDirectory.mockRejectedValue(Object.assign(new Error("fixture-secret"), { code: "EACCES" }));
  if (stage === "configuration") deps.args = ["--invalid"];
  expect(await runBenchmarkCli(deps)).toBe(1);
  expect(deps.run).not.toHaveBeenCalled();
  expect(deps.errorLog.mock.calls[0][0]).toContain(stage === "module" ? "MODULE_LOAD_FAILED" : stage === "directory" ? "FILESYSTEM_ERROR" : "INVALID_CONFIGURATION");
  expect(deps.errorLog.mock.calls[0][0]).not.toContain("fixture-secret");
});
it("gera relatórios com provedor simulado e prepara diretório antes da geração", async () => {
  const deps = dependencies();
  expect(await runBenchmarkCli(deps)).toBe(0);
  expect(deps.save).toHaveBeenCalledTimes(3);
  expect(deps.makeDirectory.mock.invocationCallOrder[0]).toBeLessThan(deps.run.mock.invocationCallOrder[0]);
});
it("recusa lock ativo, recupera lock legado obsoleto e preserva lock recente sem proprietário", async () => {
  const path = join(await directory(), "lock");
  await writeFile(path, "");
  await expect(acquireLock(path)).rejects.toMatchObject({ code: "BENCHMARK_LOCKED" });
  await utimes(path, new Date(0), new Date(0));
  const release = await acquireLock(path);
  await expect(acquireLock(path)).rejects.toMatchObject({ code: "BENCHMARK_LOCKED" });
  await release();
  const next = await acquireLock(path);
  await next();
});
