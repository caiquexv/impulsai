import { CampaignKindTag } from "@/components/campaign-status-badge";
import { callToActionLabels, kindNotes } from "@/lib/campaign-ui/labels";
import type { CampaignContentView } from "@/lib/campaign-ui/view-models";

/** Conteúdo da campanha renderizado como texto, sem HTML vindo da IA. */
export function CampaignContentPreview({ content }: { content: CampaignContentView }) {
  return <div className="space-y-3 wrap-break-word">
    <CampaignKindTag kind={content.kind} />
    <h3 className="text-xl font-semibold tracking-tight">{content.title}</h3>
    <p className="text-lg leading-relaxed">{content.message}</p>
    <dl className="grid gap-3 sm:grid-cols-2">
      <div className="metric"><dt>Público</dt><dd>{content.targetAudience}</dd></div>
      <div className="metric"><dt>Chamada principal</dt><dd>{callToActionLabels[content.callToAction]}</dd></div>
      <div className="metric"><dt>Divulgação no salão</dt><dd>{content.placement}</dd></div>
      <div className="metric"><dt>Orientação à equipe</dt><dd>{content.staffGuidance}</dd></div>
    </dl>
    {content.kind === "ORGANIC" && <p className="muted text-sm">{kindNotes.ORGANIC}</p>}
    {content.kind === "PROMOTIONAL_PROPOSAL" && !content.promotionProposal && <p className="notice text-sm">{kindNotes.PROMOTIONAL_PROPOSAL}</p>}
    {content.promotionProposal && <div className="space-y-2">
      <p className="notice text-sm">{kindNotes.PROMOTIONAL_PROPOSAL}</p>
      <p><strong>Benefício sugerido</strong> · {content.promotionProposal.description}</p>
      {content.promotionProposal.proposedConditions.length > 0 && <ul className="list-disc space-y-1 ps-5 text-sm">
        {content.promotionProposal.proposedConditions.map((condition, index) => <li key={index}>{condition}</li>)}
      </ul>}
    </div>}
  </div>;
}
