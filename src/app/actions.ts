"use server";

import { redirect } from "next/navigation";
import { getRequestSession } from "@/lib/supabase/session";
import { getCommercialContext, saveCommercialProfile } from "@/lib/commercial/restaurants";

export async function startSession(): Promise<void> {
  let destination = "/?sessao=indisponivel";
  try {
    const { client, user } = await getRequestSession(true);
    if (user) {
      destination = await getCommercialContext(client, user.id) ? "/painel" : "/onboarding";
    } else {
      const { data, error } = await client.auth.signInAnonymously();
      if (!error && data.session) destination = "/onboarding";
      else if (error?.status === 429) destination = "/?sessao=limite";
    }
  } catch {
    // Mantém o destino de erro sanitizado.
  }
  redirect(destination);
}

export async function submitProfile(input: unknown) {
  let stage: "session" | "persistence" = "session";
  try {
    const { client, user } = await getRequestSession(true);
    if (!user) return "unauthorized" as const;
    stage = "persistence";
    return await saveCommercialProfile(client, user.id, input);
  } catch {
    console.error("commercial.profile.submit_failed", { stage });
    return "unavailable" as const;
  }
}

export async function endSession(): Promise<"signed_out" | "unavailable"> {
  try {
    const { signOutCurrentSession } = await getRequestSession(true);
    return (await signOutCurrentSession()) ? "signed_out" : "unavailable";
  } catch {
    return "unavailable";
  }
}
