import "server-only";

import { GoogleGenAI } from "@google/genai";
import { getGeminiEnv } from "@/lib/env/server";

export function createGeminiClient() {
  const { GEMINI_API_KEY, GEMINI_MODEL } = getGeminiEnv();

  return {
    client: new GoogleGenAI({ apiKey: GEMINI_API_KEY, vertexai: false }),
    model: GEMINI_MODEL,
  };
}
