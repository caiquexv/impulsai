import { CalendarClock, CircleStop, Gift, Hourglass, Megaphone, PencilLine } from "lucide-react";
import { kindLabels, statusLabels, statusTones } from "@/lib/campaign-ui/labels";
import type { CampaignDisplayStatus, CampaignKind } from "@/lib/campaign-ui/view-models";

// Cada estado tem ícone próprio além da cor; "No ar" usa o ponto pulsante (sem animação com movimento reduzido).
const statusIcons = { DRAFT: PencilLine, SCHEDULED: CalendarClock, EXPIRED: Hourglass, ENDED: CircleStop } as const;

export function CampaignStatusBadge({ status }: { status: CampaignDisplayStatus }) {
  const Icon = status === "LIVE" ? null : statusIcons[status];
  return <span className="status-badge" data-tone={statusTones[status]} data-status={status}>
    {Icon ? <Icon size={14} aria-hidden /> : <span className="status-dot" aria-hidden />}
    {statusLabels[status]}
  </span>;
}

/** Diferencia comunicação orgânica de proposta promocional também por ícone, não só por cor. */
export function CampaignKindTag({ kind }: { kind: CampaignKind }) {
  const Icon = kind === "ORGANIC" ? Megaphone : Gift;
  return <span className="kind-tag" data-kind={kind}>
    <Icon size={14} aria-hidden /> {kindLabels[kind]}
  </span>;
}
