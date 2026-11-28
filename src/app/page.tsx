import Link from "next/link";
import { ArrowRight, ArrowUpRight, LineChart, Store } from "lucide-react";
import { startSession } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { getRequestSession } from "@/lib/supabase/session";

const messages: Record<string, string> = {
  necessaria: "Inicie ou recupere sua sessão para acessar a área do restaurante.",
  indisponivel: "Não foi possível abrir sua sessão. Tente novamente em instantes.",
  limite: "O limite de novas sessões foi atingido. Tente novamente mais tarde.",
};

/**
 * Nome do restaurante da sessão atual, quando o perfil já existe. Usa a mesma verificação de sessão e a
 * mesma leitura com RLS das rotas do proprietário (a renovação de cookies acontece no Proxy, que também
 * cobre "/"). Qualquer falha volta ao início padrão, sem expor detalhes.
 */
async function currentRestaurantName(): Promise<string | null> {
  try {
    const { client, user } = await getRequestSession();
    if (!user) return null;
    return (await getCommercialContext(client, user.id))?.profile.name ?? null;
  } catch {
    return null;
  }
}

export default async function HomePage({ searchParams }: { searchParams: Promise<{ sessao?: string }> }) {
  const { sessao } = await searchParams;
  const message = sessao && Object.hasOwn(messages, sessao) ? messages[sessao] : null;
  const restaurantName = message ? null : await currentRestaurantName();
  return (
    <div className="landing">
      <header className="landing-header shell">
        <span className="brand"><span className="brand-icon"><LineChart size={19} aria-hidden /></span>ImpulsAÍ</span>
      </header>
      <main className="shell landing-main">
        <div className="hero-copy">
          <h1>Inteligência que transforma <span>oportunidades em movimento.</span></h1>
          <p>Seu copiloto de inteligência comercial para restaurantes.</p>
          <p>Para restaurantes parceiros do iFood: prepare a entrada no Comer Fora, planeje a divulgação no salão e encontre estratégias para atrair clientes e incentivar o retorno.</p>
          {message && <p className="landing-status" role="status">{message}</p>}
          {restaurantName ? <div className="landing-continue">
            <p>Seu restaurante já está cadastrado nesta sessão.</p>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/painel" className="button-primary button-lg wrap-break-word">Continuar com {restaurantName} <ArrowRight size={18} aria-hidden /></Link>
              <Link href="/meu-restaurante" className="landing-secondary">Editar perfil</Link>
            </div>
          </div> : <form action={startSession}><SubmitButton label="Começar agora" pending="Abrindo sessão…" /></form>}
        </div>
        <div className="hero-art" aria-hidden>
          <div className="hero-grid" />
          <Store className="hero-store" strokeWidth={1} />
          <ArrowUpRight className="hero-arrow" strokeWidth={1.2} />
        </div>
      </main>
      <footer className="shell landing-footer">Demonstração aberta ao público. Projeto independente de inteligência comercial para restaurantes, sem afiliação ou integração oficial com o iFood.</footer>
    </div>
  );
}
