import { BarChart3, CloudOff } from "lucide-react";
import { CampaignIndicators } from "@/components/campaign-indicators";
import { PendingIntegrationPanel } from "@/components/route-states";
import type { IndicatorsResult } from "@/lib/campaign-ui/indicators-adapter";

export function CampaignIndicatorsSection({ result }: { result: IndicatorsResult }) {
  if (result.state === "ready") return <CampaignIndicators indicators={result.data} />;
  if (result.state === "unavailable") return <section className="panel space-y-3" aria-labelledby="indicators-unavailable" data-state="unavailable">
    <h2 id="indicators-unavailable" className="section-title"><span className="section-icon"><BarChart3 size={18} aria-hidden /></span>Indicadores das campanhas</h2>
    <p className="callout" data-tone="warning" role="status"><CloudOff size={18} aria-hidden /><span>Indicadores indisponíveis no momento. Recarregue a página para tentar novamente. Nenhum valor é exibido como zero sem leitura do servidor.</span></p>
  </section>;
  return <PendingIntegrationPanel title="Indicadores das campanhas" />;
}
