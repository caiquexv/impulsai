"use client";

import { PublicShell } from "@/components/public-campaign-view";

export default function PublicCampaignError({ reset }: { reset: () => void }) {
  return <PublicShell>
    <section className="public-card space-y-3 text-center" role="alert">
      <h1 className="text-2xl font-semibold">Não foi possível carregar esta campanha</h1>
      <p className="muted">Tente novamente em instantes.</p>
      <button type="button" className="button-primary" onClick={reset}>Tentar novamente</button>
    </section>
  </PublicShell>;
}
