import "server-only";

import { isAuthSessionMissingError } from "@supabase/supabase-js";
import type { CookieMethodsServer } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createSupabaseServerClient } from "./server";

const invalidSessionCodes = new Set(["bad_jwt", "refresh_token_not_found", "refresh_token_already_used", "session_not_found", "user_not_found"]);
type CookieWrites = Parameters<NonNullable<CookieMethodsServer["setAll"]>>[0];

export const getRequestSession = cache(async (writable = false) => {
  const store = await cookies();
  let deferred: CookieWrites | null = null;
  function writeCookies(values: CookieWrites) {
    for (const { name, value, options } of values) store.set(name, value, options);
  }
  const client = createSupabaseServerClient({
    getAll: () => store.getAll(),
    setAll(values) {
      if (deferred) return void deferred.push(...values);
      if (writable) return writeCookies(values);
      try {
        writeCookies(values);
      } catch {
        // Server Components não escrevem cookies. O Proxy faz a renovação nessas leituras.
      }
    },
  });
  const { data, error } = await client.auth.getUser();
  if (error && !isAuthSessionMissingError(error) && error.status !== 401 && error.status !== 403
    && !invalidSessionCodes.has(error.code ?? "")) {
    throw new Error("A sessão não pôde ser verificada agora.");
  }
  async function signOutCurrentSession() {
    if (!writable) throw new Error("O encerramento exige uma resposta que possa gravar cookies.");
    // O SDK remove a sessão local antes de concluir a revogação no provedor.
    const pending: CookieWrites = [];
    deferred = pending;
    try {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) return false;
      writeCookies(pending);
      return true;
    } finally {
      deferred = null;
    }
  }

  return { client, user: error ? null : data.user, signOutCurrentSession };
});

export async function requireOwner() {
  const session = await getRequestSession();
  if (!session.user) redirect("/?sessao=necessaria");
  return { client: session.client, user: session.user };
}
