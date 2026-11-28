"use client";

import { CircleStop } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import type { ActionOutcome } from "@/lib/campaign-ui/view-models";

export function EndCampaignControl({ title, onEnd, onDone }: {
  title: string; onEnd?: () => Promise<ActionOutcome>; onDone?: () => void;
}) {
  return <ConfirmDialog
    triggerLabel={<><CircleStop size={17} aria-hidden /> Encerrar campanha</>}
    triggerClassName="button-secondary"
    title="Encerrar esta campanha?"
    description={<>
      <p>“{title}” deixa de aceitar visitas e interações na página pública.</p>
      <p>O histórico e os indicadores registrados são preservados. Para voltar a divulgar, será preciso aprovar um novo rascunho.</p>
    </>}
    confirmLabel="Encerrar campanha" pendingLabel="Encerrando…"
    onConfirm={onEnd} onDone={onDone} />;
}
