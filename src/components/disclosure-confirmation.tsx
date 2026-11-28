"use client";

import { useId } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Store } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { formatDateTime } from "@/lib/campaign-ui/labels";
import type { ActionOutcome } from "@/lib/campaign-ui/view-models";

type Props = {
  confirmedAt: string | null;
  /** Motivo, vindo do backend, para não permitir a confirmação agora. */
  unavailableReason?: string;
  onConfirm?: () => Promise<ActionOutcome>;
};

export function DisclosureConfirmation({ confirmedAt, unavailableReason, onConfirm }: Props) {
  const router = useRouter();
  const id = useId();
  return <section className="panel space-y-3" aria-labelledby={id}>
    <h2 id={id} className="section-title"><span className="section-icon"><Store size={18} aria-hidden /></span>Divulgação no salão</h2>
    {confirmedAt ? <p className="success-notice" role="status">
      <CheckCircle2 size={16} aria-hidden /> Divulgação confirmada por você em {formatDateTime(confirmedAt)} (horário de Brasília)
    </p> : <>
      <p className="muted text-sm">Depois de expor o QR Code no salão (mesas, caixa ou entrada), registre a divulgação. A confirmação é autodeclarada e não é verificada pelo iFood.</p>
      <ConfirmDialog
        triggerLabel="Confirmar divulgação no salão" triggerClassName="button-primary button-lg"
        triggerDisabledReason={unavailableReason}
        title="Confirmar divulgação no salão?"
        description={<p>Você declara que o material desta campanha está exposto no salão. O registro guarda a data e o responsável pela confirmação.</p>}
        acknowledgement="Confirmo que o QR Code desta campanha está exposto no salão."
        confirmLabel="Confirmar divulgação" pendingLabel="Registrando…"
        onConfirm={onConfirm} onDone={() => router.refresh()} />
    </>}
  </section>;
}
