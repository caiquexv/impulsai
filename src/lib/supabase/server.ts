import "server-only";

import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { getSupabaseEnv } from "@/lib/env/public";

export function createSupabaseServerClient(cookies: CookieMethodsServer) {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } = getSupabaseEnv();

  return createServerClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies,
    cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === "production" },
  });
}
