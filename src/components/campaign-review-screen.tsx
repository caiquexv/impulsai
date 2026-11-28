import { ConnectedCampaignReview, type CampaignReviewActions } from "@/components/campaign-review-connected";
import { CampaignReviewWorkspace } from "@/components/campaign-review-workspace";
import { BackLink, PendingIntegrationPanel } from "@/components/route-states";
import { campaignsHref, disclosureHref } from "@/lib/campaign-ui/routes";
import type { ReviewContext } from "@/lib/campaign-ui/review-adapter";
import type { CampaignReviewView, RouteData } from "@/lib/campaign-ui/view-models";

/**
 * Revisão da campanha. Com `connection`, salvar, aprovar e encerrar usam as Server Actions reais;
 * sem ela, os controles ficam desabilitados com aviso e nenhuma operação é simulada.
 */
export function CampaignReviewScreen({ campaignId, result, connection }: {
  campaignId: string; result: RouteData<CampaignReviewView>;
  connection?: { context: ReviewContext; actions: CampaignReviewActions };
}) {
  return <main className="shell workspace space-y-5">
    <BackLink href={campaignsHref}>Campanhas</BackLink>
    {result.state === "ready"
      ? connection
        ? <ConnectedCampaignReview review={result.data} context={connection.context} actions={connection.actions} disclosureHref={disclosureHref(campaignId)} />
        : <CampaignReviewWorkspace review={result.data} disclosureHref={disclosureHref(campaignId)} />
      : <PendingIntegrationPanel title="Revisão da campanha indisponível" headingLevel={1}>
        <p className="muted text-sm">Salvar versão, confirmar condições e aprovar só serão possíveis quando esta tela estiver conectada ao servidor.</p>
      </PendingIntegrationPanel>}
  </main>;
}
