"use server";

import { z } from "zod";
import { getRequestSession } from "@/lib/supabase/session";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { logAgent } from "@/lib/agent/logging";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import type { RunResponse } from "@/lib/agent/status";

const request = z.strictObject({ idempotencyKey: z.uuid() });

export async function generateCommercialAnalysis(input: unknown): Promise<RunResponse> {
  const parsed = request.safeParse(input);
  if (!parsed.success) return { state: "FAILED", code: "INVALID_REQUEST" };
  try {
    const { client, user } = await getRequestSession(true);
    if (!user) return { state: "FAILED", code: "UNAUTHORIZED" };
    const context = await getCommercialContext(client, user.id);
    if (!context) return { state: "FAILED", code: "PROFILE_REQUIRED" };
    return await runCommercialAnalysis(context, parsed.data.idempotencyKey);
  } catch {
    logAgent("error", "agent.request.failed", { stage: "request", code: "PERSISTENCE_FAILED" });
    return { state: "FAILED", code: "PERSISTENCE_FAILED" };
  }
}
