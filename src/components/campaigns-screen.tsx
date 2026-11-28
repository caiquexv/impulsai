import Link from "next/link";
import { Sparkles } from "lucide-react";
import { CampaignList } from "@/components/campaign-list";
import { PendingIntegrationPanel } from "@/components/route-states";
import type { CampaignListItem, RouteData } from "@/lib/campaign-ui/view-models";

export function CampaignsScreen({ result }: { result: RouteData<CampaignListItem[]> }) {
  return <main className="shell workspace space-y-5">
    <div className="page-heading page-heading-row">
      <div>
        <h1>Campanhas</h1>
        <p className="max-w-2xl">Rascunhos gerados pela inteligência comercial e campanhas aprovadas por você. Nada é publicado sem sua aprovação da versão exata.</p>
      </div>
      <Link href="/inteligencia-comercial" className="button-secondary"><Sparkles size={17} aria-hidden /> Nova análise comercial</Link>
    </div>
    {result.state === "ready" ? <section aria-label="Lista de campanhas"><CampaignList campaigns={result.data} /></section>
      : <PendingIntegrationPanel title="Lista de campanhas indisponível" />}
  </main>;
}
