import { CalendarClock } from "lucide-react";
import { PublicCampaignCtas } from "@/components/public-campaign-ctas";
import { ConnectedPublicCtas } from "@/components/public-campaign-ctas-connected";
import { PublicCampaignView, PublicShell } from "@/components/public-campaign-view";
import type { PublicEventInput, PublicEventOutcome } from "@/lib/campaigns/contracts";
import type { PublicCampaignView as View, RouteData } from "@/lib/campaign-ui/view-models";

/** Registro real de eventos públicos, recebido da página do servidor. */
export type PublicEvents = { slug: string; record: (input: PublicEventInput) => Promise<PublicEventOutcome> };

/**
 * Página pública. Sem a leitura pública, mostra apenas indisponibilidade neutra, sem dados de campanha.
 * Os CTAs só existem com a campanha no ar (PublicCampaignView não os exibe nos demais estados).
 */
export function PublicCampaignScreen({ result, events }: { result: RouteData<View>; events?: PublicEvents }) {
  if (result.state === "ready") return <PublicCampaignView campaign={result.data}
    ctas={events && result.data.availability === "LIVE" ? <ConnectedPublicCtas slug={events.slug} record={events.record} /> : <PublicCampaignCtas />} />;
  return <PublicUnavailable />;
}

export function PublicUnavailable() {
  return <PublicShell>
    <section className="public-card space-y-3 text-center" aria-labelledby="public-state">
      <CalendarClock size={32} aria-hidden className="accent mx-auto" />
      <h1 id="public-state" className="text-2xl font-semibold">Campanha indisponível</h1>
      <p className="muted">Esta campanha não está disponível no momento.</p>
    </section>
  </PublicShell>;
}
