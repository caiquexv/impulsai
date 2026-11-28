import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getSupabaseSecretKey } from "@/lib/env/server";
import { getSupabaseEnv } from "@/lib/env/public";

export function createPrivilegedSupabaseClient() {
  const { NEXT_PUBLIC_SUPABASE_URL } = getSupabaseEnv();
  return createClient(NEXT_PUBLIC_SUPABASE_URL, getSupabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
