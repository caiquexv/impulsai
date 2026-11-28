import Link from "next/link";
import { ArrowRight, CircleAlert, Megaphone } from "lucide-react";
import { CampaignKindTag, CampaignStatusBadge } from "@/components/campaign-status-badge";
import { attentionLabels, formatDateTime, formatPeriod } from "@/lib/campaign-ui/labels";
import type { CampaignListItem } from "@/lib/campaign-ui/view-models";

export function CampaignList({ campaigns }: { campaigns: CampaignListItem[] }) {
  if (!campaigns.length) return <section className="panel empty-state py-10!">
    <span className="section-icon size-12!"><Megaphone size={24} aria-hidden /></span>
    <h2 className="text-xl font-semibold">Nenhuma campanha ainda</h2>
    <p className="muted">Gere uma análise comercial. Quando o perfil permitir, o agente cria um rascunho privado para você revisar aqui.</p>
    <Link href="/inteligencia-comercial" className="button-primary">Ir para Inteligência comercial <ArrowRight size={17} aria-hidden /></Link>
  </section>;

  return <ul className="grid gap-3" aria-label="Campanhas do restaurante">
    {campaigns.map((campaign) => <li key={campaign.id}>
      <Link href={campaign.href} className="campaign-row" data-status={campaign.status}>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CampaignStatusBadge status={campaign.status} />
            <CampaignKindTag kind={campaign.kind} />
            <span className="muted text-xs">Versão {campaign.version}</span>
            {campaign.createdAt && <span className="muted text-xs">Criada em {formatDateTime(campaign.createdAt)}</span>}
          </div>
          <p className="text-lg font-semibold leading-snug wrap-break-word">{campaign.title}</p>
          <p className="muted text-sm">{formatPeriod(campaign.startsAt, campaign.endsAt)} · Horário de Brasília</p>
          {campaign.attention && <p className="campaign-attention text-sm" data-attention={campaign.attention}>
            <CircleAlert size={15} aria-hidden className="shrink-0" />{attentionLabels[campaign.attention]}</p>}
        </div>
        <ArrowRight size={20} aria-hidden className="row-arrow muted shrink-0" />
      </Link>
    </li>)}
  </ul>;
}
