"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { FeedbackMessage } from "@/components/feedback-message";
import { PublicCampaignCtas } from "@/components/public-campaign-ctas";
import { failureMessage } from "@/lib/campaign-ui/labels";
import { canRetryView, recordView, type RecordPublicEvent, type ViewState } from "@/lib/campaign-ui/public-events";
import type { PublicCtaType } from "@/lib/campaign-ui/view-models";

/**
 * Registra VIEW pela Server Action ao abrir a página (o servidor emite o cookie opaco da visita) e só então
 * habilita os dois CTAs. Origem, token, validade, deduplicação e limites são decididos pelo backend.
 */
export function ConnectedPublicCtas({ slug, record }: { slug: string; record: RecordPublicEvent }) {
  const [view, setView] = useState<ViewState>({ kind: "pending" });
  const started = useRef(false);

  const registerView = useCallback(async () => {
    setView({ kind: "pending" });
    setView(await recordView(record, slug));
  }, [record, slug]);

  useEffect(() => {
    // Uma única visualização por montagem, mesmo com efeitos repetidos em desenvolvimento.
    if (started.current) return;
    started.current = true;
    void registerView();
  }, [registerView]);

  const onRegister = useCallback((type: PublicCtaType) => record({ slug, type }), [record, slug]);

  return <div className="space-y-3">
    <PublicCampaignCtas onRegister={view.kind === "ready" ? onRegister : undefined}
      unavailableNote={view.kind === "pending" ? "Preparando a página…" : ""} />
    {view.kind === "failed" && <div className="space-y-2">
      <FeedbackMessage tone="error">{failureMessage(view.code)}</FeedbackMessage>
      {canRetryView(view) && <button type="button" className="button-secondary" onClick={() => void registerView()}>
        <RotateCcw size={17} aria-hidden /> Tentar novamente
      </button>}
    </div>}
  </div>;
}
