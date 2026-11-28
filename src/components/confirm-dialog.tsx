"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { FeedbackMessage } from "@/components/feedback-message";
import { failureMessage, INTEGRATION_PENDING } from "@/lib/campaign-ui/labels";
import type { ActionOutcome } from "@/lib/campaign-ui/view-models";

type Props = {
  triggerLabel: ReactNode;
  triggerClassName?: string;
  /** Motivo para manter o gatilho desabilitado (ex.: edição não salva). */
  triggerDisabledReason?: string;
  title: string;
  description: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  /** Texto de uma caixa de confirmação obrigatória antes de habilitar a ação. */
  acknowledgement?: string;
  /** Ação real do backend. Ausente → ação indisponível, sem sucesso simulado. */
  onConfirm?: () => Promise<ActionOutcome>;
  onDone?: () => void;
};

export function ConfirmDialog(props: Props) {
  const { triggerLabel, triggerClassName = "button-primary", triggerDisabledReason, title, description, children,
    confirmLabel, pendingLabel, acknowledgement, onConfirm, onDone } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const id = useId();

  function open() {
    setError(null);
    setAcknowledged(false);
    dialog.current?.showModal();
    cancel.current?.focus();
  }

  async function confirm() {
    if (!onConfirm || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      const outcome = await onConfirm();
      if (outcome.ok) {
        dialog.current?.close();
        onDone?.();
      } else setError(failureMessage(outcome.code));
    } catch {
      setError(failureMessage("UNKNOWN"));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const blocked = !onConfirm || (acknowledgement !== undefined && !acknowledged);
  return <>
    <button type="button" className={triggerClassName} onClick={open} disabled={Boolean(triggerDisabledReason)}
      data-unavailable={triggerDisabledReason ? true : undefined}
      aria-describedby={triggerDisabledReason ? `${id}-reason` : undefined}>
      {triggerLabel}
    </button>
    {triggerDisabledReason && <p id={`${id}-reason`} className="muted text-sm">{triggerDisabledReason}</p>}

    <dialog ref={dialog} className="confirm-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
      onCancel={(event) => { if (submitting.current) event.preventDefault(); }}>
      <h2 className="text-xl font-semibold" id={`${id}-title`}>{title}</h2>
      <div className="muted mt-3 space-y-2" id={`${id}-description`}>{description}</div>
      {children && <div className="mt-4">{children}</div>}
      {acknowledgement && <label className="mt-4 flex gap-2 text-sm font-medium">
        <input type="checkbox" checked={acknowledged} disabled={pending}
          onChange={(event) => setAcknowledged(event.target.checked)} />
        <span>{acknowledgement}</span>
      </label>}
      {!onConfirm && <div className="mt-4"><FeedbackMessage tone="info">{INTEGRATION_PENDING} Nenhuma alteração será registrada.</FeedbackMessage></div>}
      {error && <div className="mt-4"><FeedbackMessage tone="error">{error}</FeedbackMessage></div>}
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button ref={cancel} type="button" className="button-secondary" disabled={pending}
          onClick={() => dialog.current?.close()}>Cancelar</button>
        <button type="button" className="button-primary" disabled={pending || blocked} onClick={confirm}
          aria-busy={pending || undefined} data-unavailable={!onConfirm || undefined}>
          {pending ? pendingLabel : confirmLabel}
        </button>
      </div>
    </dialog>
  </>;
}
