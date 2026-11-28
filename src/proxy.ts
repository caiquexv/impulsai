import { NextResponse, type NextRequest } from "next/server";
import type { CookieMethodsServer } from "@supabase/ssr";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type CookieWrite = Parameters<NonNullable<CookieMethodsServer["setAll"]>>[0][number];

export async function proxy(request: NextRequest) {
  const cookiesToWrite = new Map<string, CookieWrite>();
  const cacheHeaders = new Headers();

  try {
    const client = createSupabaseServerClient({
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        for (const cookie of values) {
          request.cookies.set(cookie.name, cookie.value);
          cookiesToWrite.set(cookie.name, cookie);
        }
        for (const [name, value] of Object.entries(headers)) cacheHeaders.set(name, value);
      },
    });
    await client.auth.getClaims();
  } catch {
    // As rotas tratam falha de configuração ou autenticação com respostas próprias.
  }

  const response = NextResponse.next({ request });
  for (const { name, value, options } of cookiesToWrite.values()) response.cookies.set(name, value, options);
  for (const [name, value] of cacheHeaders) response.headers.set(name, value);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/", "/campanhas/:path*","/onboarding/:path*", "/painel/:path*", "/meu-restaurante/:path*", "/inteligencia-comercial/:path*", "/diagnosticos/:path*", "/api/demo/:path*"],
};
