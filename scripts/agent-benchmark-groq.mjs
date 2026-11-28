import { runBenchmarkCli } from "./agent-benchmark-runtime.mjs";

process.exitCode = await runBenchmarkCli();
