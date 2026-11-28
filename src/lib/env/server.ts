import "server-only";

import { z } from "zod";

const geminiEnvSchema = z.object({
  GEMINI_API_KEY: z.string().trim().min(1),
  GEMINI_MODEL: z.string().trim().min(1).default("gemini-3.1-flash-lite"),
});

export function getGeminiEnv() {
  const result = geminiEnvSchema.safeParse({
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
  });

  if (!result.success) {
    throw new Error("Configure a chave e o modelo do Gemini nas variáveis de ambiente.");
  }

  return result.data;
}

export function getSupabaseSecretKey() {
  const parsed = z.string().regex(/^sb_secret_[\w-]+$/).safeParse(process.env.SUPABASE_SECRET_KEY);
  if (!parsed.success) throw new Error("Configure a chave privada do Supabase no servidor.");
  return parsed.data;
}
