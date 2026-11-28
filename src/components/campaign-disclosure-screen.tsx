import { Printer } from "lucide-react";
import { CampaignQr } from "@/components/campaign-qr";
import { DisclosureConfirmation } from "@/components/disclosure-confirmation";
import { ConnectedDisclosureConfirmation } from "@/components/disclosure-confirmation-connected";
import { FeedbackMessage } from "@/components/feedback-message";
import { BackLink, PendingIntegrationPanel } from "@/components/route-states";
import { CampaignStatusBadge } from "@/components/campaign-status-badge";
import type { CampaignOutcome, CampaignVersionInput } from "@/lib/campaigns/contracts";
import { safePublicUrl } from "@/lib/campaign-ui/labels";
import { campaignHref } from "@/lib/campaign-ui/routes";
import type { CampaignDisclosureView, RouteData } from "@/lib/campaign-ui/view-models";

const notLiveReason = "A divulgação só pode ser confirmada com a campanha no ar.";

/** Ação real de confirmação, recebida da página do servidor. */
export type DisclosureConnection = { input: CampaignVersionInput; action: (input: unknown) => Promise<CampaignOutcome> };

export function CampaignDisclosureScreen({ campaignId, result, connection }: {
  campaignId: string; result: RouteData<CampaignDisclosureView>; connection?: DisclosureConnection;
}) {
  return <main className="shell workspace space-y-5">
    <BackLink href={campaignHref(campaignId)}>Voltar à campanha</BackLink>
    {result.state === "ready" ? <DisclosureContent view={result.data} connection={connection} />
      : <PendingIntegrationPanel title="Divulgação indisponível" headingLevel={1}>
        <p className="muted text-sm">O QR Code só é gerado a partir do endereço público real da campanha aprovada.</p>
      </PendingIntegrationPanel>}
  </main>;
}

function DisclosureContent({ view, connection }: { view: CampaignDisclosureView; connection?: DisclosureConnection }) {
  const url = view.status === "LIVE" && view.publicUrl ? safePublicUrl(view.publicUrl) : null;
  const unavailableReason = view.status !== "LIVE" ? notLiveReason
    : view.unavailableReason ?? (view.canConfirm ? undefined : "A divulgação não pode ser confirmada agora.");
  return <>
    <div className="page-heading">
      <p className="eyebrow">Divulgação no salão</p>
      <h1 className="wrap-break-word">{view.title}</h1>
      <div className="mt-3"><CampaignStatusBadge status={view.status} /></div>
    </div>
    <div className="disclosure-layout">
      {url ? <section className="panel" aria-label="QR Code da campanha">
        <CampaignQr url={url} title={view.title} />
      </section> : <FeedbackMessage tone="info">
        {view.status !== "LIVE" ? "O QR Code fica disponível quando a campanha estiver no ar."
          : view.unavailableReason ?? "O endereço público não está configurado neste ambiente. O QR Code não é gerado sem um endereço real."}
      </FeedbackMessage>}
      <div className="min-w-0 space-y-5">
        {url && <section className="panel space-y-4" aria-labelledby="disclosure-steps">
          <h2 id="disclosure-steps" className="section-title"><span className="section-icon"><Printer size={18} aria-hidden /></span>Como divulgar</h2>
          <ol className="disclosure-steps">
            <li><span>Imprima o QR Code ou baixe o SVG para usar no material do salão.</span></li>
            <li><span>Posicione o material onde os clientes o vejam, conforme a orientação da campanha.</span></li>
            <li><span>Confirme abaixo quando a divulgação estiver no salão.</span></li>
          </ol>
        </section>}
        {connection
          ? <ConnectedDisclosureConfirmation confirmedAt={view.confirmedAt} unavailableReason={unavailableReason} input={connection.input} action={connection.action} />
          : <DisclosureConfirmation confirmedAt={view.confirmedAt} unavailableReason={unavailableReason} />}
      </div>
    </div>
  </>;
}
