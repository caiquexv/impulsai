import "server-only";

import { BlockedReason, FinishReason, FunctionCallingConfigMode, ThinkingLevel } from "@google/genai";
import { createGeminiClient } from "@/lib/gemini/server";
import type { AgentInput } from "./context";
import { createGroqProvider } from "./groq-provider";
import { ProviderUnavailable, parseRetryAfter, type AgentProvider } from "./provider-contract";
export { ProviderUnavailable, type AgentProvider } from "./provider-contract";
import { systemInstruction } from "./guidelines";
import { toolDeclarations } from "./schemas";
import { availableToolNames } from "./rules";

export const agentThinkingLevel = ThinkingLevel.MINIMAL;

export function createAgentProvider(): AgentProvider {
  const selection = process.env.AGENT_PROVIDER ?? "gemini";
  if (selection === "groq") return createGroqProvider();
  if (selection !== "gemini") throw new Error("AGENT_CONFIGURATION_REQUIRED");
  return createGeminiProvider();
}

export function createGeminiProvider() {
  const { client, model } = createGeminiClient();
  return {
    name: "gemini" as const,
    async call(input: AgentInput, correction: string | undefined, signal: AbortSignal, maxOutputTokens: number, timeoutMs: number) {
      const declarations = toolDeclarations().filter(({ name }) => availableToolNames(input).includes(name));
      const payload = { context: input };
      const content = JSON.stringify(payload);
      if (Buffer.byteLength(content, "utf8") > 28_000) throw new Error("INPUT_LIMIT");
      const reply = await client.models.generateContent({
        model, contents: content,
        config: {
          abortSignal: signal,
          httpOptions: {
            timeout: timeoutMs,
            retryOptions: { attempts: 1 },
            async fetch(url, init) {
              const response = await fetch(url, { ...init, redirect: "error" });
              if (response.status === 503) {
                // O ApiError do SDK preserva o status, mas descarta os cabeçalhos.
                const unavailable = new ProviderUnavailable(parseRetryAfter(response.headers.get("retry-after")));
                void response.body?.cancel().catch(() => undefined);
                throw unavailable;
              }
              return response;
            },
          },
          systemInstruction: correction ? `${systemInstruction}\nCorreção do backend: ${correction}` : systemInstruction,
          automaticFunctionCalling: { disable: true },
          candidateCount: 1,
          maxOutputTokens,
          thinkingConfig: { thinkingLevel: agentThinkingLevel },
          toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: declarations.map(({ name }) => name) } },
          tools: [{ functionDeclarations: declarations }],
        },
      });
      const finishReason = reply.candidates?.[0]?.finishReason;
      const blockReason = reply.promptFeedback?.blockReason;
      const usage = reply.usageMetadata;
      return {
        calls: reply.functionCalls ?? [],
        finishReason: finishReason && Object.values(FinishReason).includes(finishReason) ? finishReason : undefined,
        blockReason: blockReason && Object.values(BlockedReason).includes(blockReason) ? blockReason : undefined,
        tokens: usage && {
          prompt: tokenCount(usage.promptTokenCount), output: tokenCount(usage.candidatesTokenCount),
          thinking: tokenCount(usage.thoughtsTokenCount), total: tokenCount(usage.totalTokenCount),
        },
      };
    },
  };
}

function tokenCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
