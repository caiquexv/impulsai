import type { ReactNode } from "react";
import { CalendarClock, Gift, Info, LineChart, Store } from "lucide-react";
import { PublicHeroArt } from "@/components/public-hero-art";
import { availabilityMessages, formatDate } from "@/lib/campaign-ui/labels";
import type { PublicCampaignView as View } from "@/lib/campaign-ui/view-models";

export function PublicShell({ restaurantName, hero, children }: { restaurantName?: string; hero?: ReactNode; children: ReactNode }) {
  return <div className="public-page">
    <header className="public-header">
      <div className="public-shell flex items-center justify-between gap-3 py-3">
        <p className="font-semibold wrap-break-word">{restaurantName ?? "ImpulsAÍ"}</p>
        <span className="public-tag"><LineChart size={14} aria-hidden /> Demonstração</span>
      </div>
    </header>
    {hero}
    <main className="public-shell space-y-5 py-6">{children}</main>
    <footer className="public-shell public-footer">
      <p className="flex gap-2"><Info size={16} aria-hidden className="mt-0.5 shrink-0" />
        Protótipo independente do ImpulsAÍ, criado para um case de avaliação. Sem afiliação oficial ao iFood. Não tem integração oficial com o iFood, não realiza reservas e não coleta dados de contato.</p>
    </footer>
  </div>;
}

/** Página pública com projeção mínima vinda do servidor. `ctas` só é exibido quando a campanha está no ar. */
export function PublicCampaignView({ campaign, ctas }: { campaign: View; ctas?: ReactNode }) {
  const { restaurantName, title, message, benefit, startsAt, endsAt, availability } = campaign;
  if (availability !== "LIVE") {
    const { title: stateTitle, body } = availabilityMessages[availability];
    return <PublicShell restaurantName={restaurantName}>
      <section className="public-card space-y-3 text-center" aria-labelledby="public-state">
        <CalendarClock size={32} aria-hidden className="accent mx-auto" />
        <h1 id="public-state" className="text-2xl font-semibold">{stateTitle}</h1>
        <p className="muted">{body}</p>
      </section>
    </PublicShell>;
  }

  const hero = <section className="public-hero-band" aria-labelledby="public-title">
    <div className="public-shell public-hero-grid wrap-break-word">
      <div className="space-y-4">
        <p className="public-hero-tag"><Store size={14} aria-hidden /> Comer Fora · {restaurantName}</p>
        <h1 id="public-title" className="public-title">{title}</h1>
        <p className="public-hero-message">{message}</p>
      </div>
      <PublicHeroArt />
    </div>
  </section>;

  return <PublicShell restaurantName={restaurantName} hero={hero}>
    {/* Datas só acompanham uma promoção, como condição da oferta. Campanha orgânica não mostra vigência ao visitante. */}
    {benefit && <section className="public-card space-y-4 wrap-break-word" aria-label="Condições da promoção">
      <div className="public-benefit space-y-2">
        <p className="flex items-start gap-2 text-lg font-semibold"><Gift size={20} aria-hidden className="accent mt-0.5 shrink-0" />{benefit.description}</p>
        <p className="text-sm font-semibold">Condições</p>
        <ul className="list-disc space-y-1 ps-5 text-sm">
          {benefit.conditions.map((condition, index) => <li key={index}>{condition}</li>)}
          <li>Promoção válida de {formatDate(startsAt)} a {formatDate(endsAt)} (horário de Brasília).</li>
        </ul>
      </div>
    </section>}
    <section className="public-card space-y-4" aria-labelledby="public-actions">
      <div>
        <h2 id="public-actions" className="text-xl font-semibold tracking-tight">O que você quer fazer?</h2>
        <p className="muted mt-1 text-sm">Cada botão registra um sinal anônimo para o restaurante. Nenhum dado pessoal é solicitado.</p>
      </div>
      {ctas}
    </section>
  </PublicShell>;
}
