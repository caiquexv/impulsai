import "server-only";

import { cache } from "react";
import { normalizeContext, profileSubmission, restaurantRow } from "./contracts";
import { MockPartnerDataProvider, type PartnerDataProvider } from "./partners";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

type Client = ReturnType<typeof createSupabaseServerClient>;

function logWriteFailure(operation: "insert" | "update", code: string | undefined, status: number) {
  const databaseCode = code && /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? code : "UNKNOWN";
  console.error("commercial.profile.write_failed", { operation, code: databaseCode, status });
}

export const getCommercialContext = cache(async (client: Client, ownerId: string) => {
  const { data, error } = await client.from("restaurants").select("*").eq("owner_id", ownerId).maybeSingle();
  if (error) throw new Error("Perfil comercial indisponível.");
  return data ? normalizeContext(restaurantRow.parse(data)) : null;
});

export async function saveCommercialProfile(
  client: Client, ownerId: string, input: unknown,
  partners: PartnerDataProvider = new MockPartnerDataProvider(client),
): Promise<"saved" | "invalid" | "partner_changed" | "conflict" | "unavailable"> {
  const parsed = profileSubmission.safeParse(input);
  if (!parsed.success) return "invalid";
  const submission = parsed.data;

  if (submission.mode === "edit") {
    const { data, error, status } = await client.from("restaurants").update(submission.profile)
      .eq("owner_id", ownerId).eq("updated_at", submission.updatedAt).select("id").maybeSingle();
    if (error) {
      logWriteFailure("update", error.code, status);
      return "unavailable";
    }
    return data ? "saved" : "conflict";
  }

  let sourceId: string | null = null;
  if (submission.mode === "partner") {
    const partner = await partners.getPartnerProfile(submission.partnerId);
    if (!partner || partner.scenario_version !== submission.scenarioVersion) return "partner_changed";
    sourceId = partner.id;
  }

  // O banco deriva o proprietário e captura o catálogo em um snapshot na mesma operação.
  const { error, status } = await client.from("restaurants").insert({ ...submission.profile, partner_id: sourceId });
  if (error?.code === "23505") return "conflict";
  if (error) {
    logWriteFailure("insert", error.code, status);
    return "unavailable";
  }
  return "saved";
}
