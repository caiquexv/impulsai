"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowLeft, CheckCircle2, Info, Store, Utensils } from "lucide-react";
import { FeedbackMessage } from "@/components/feedback-message";
import { callToActionLabels, failureMessage, INTEGRATION_PENDING } from "@/lib/campaign-ui/labels";
import type { PublicCtaType } from "@/lib/campaign-ui/view-models";

/** Resultado do registro público. DUPLICATE significa que a mesma visita já registrou este sinal. */
export type PublicEventOutcome = { state: "RECORDED" | "DUPLICATE" } | { state: "FAILED"; code: string };
export type CtaState = { kind: "idle" } | { kind: "sending" } | { kind: "registered" } | { kind: "error"; message: string };

const ctas: { type: PublicCtaType; icon: typeof Store; hint: string }[] = [
  { type: "COMER_FORA_INTEREST", icon: Store, hint: "Avise que você quer saber mais sobre o Comer Fora." },
  { type: "RETURN_INTENT", icon: Utensils, hint: "Avise ao restaurante que você pretende voltar." },
];

/**
 * Continuidade exibida somente depois que o backend confirmou o registro (RECORDED ou DUPLICATE).
 * Texto prudente: não descreve benefícios, condições ou elegibilidade do Comer Fora e não promete reserva.
 */
export const ctaFollowUps: Record<PublicCtaType, { title: string; paragraphs: string[]; note: string }> = {
  COMER_FORA_INTEREST: {
    title: "Interesse registrado",
    paragraphs: [
      "Obrigado por indicar interesse no Comer Fora. O sinal foi registrado de forma anônima para o restaurante.",
      "Benefícios, condições e restaurantes participantes do Comer Fora são definidos pelo iFood e podem mudar. Consulte o app do iFood para conhecer as informações oficiais.",
    ],
    note: "Esta é uma experiência demonstrativa, sem integração oficial com o iFood.",
  },
  RETURN_INTENT: {
    title: "Intenção de retorno registrada",
    paragraphs: [
      "Obrigado! O restaurante vai saber, de forma anônima, que você pretende voltar.",
      "Isso não é uma reserva, compra ou visita confirmada, e nenhum dado pessoal foi coletado.",
    ],
    note: "Esta é uma experiência demonstrativa: nenhuma reserva, cupom ou cadastro é criado.",
  },
};

/** Traduz a resposta do backend. Somente RECORDED e DUPLICATE abrem a continuidade; falhas nunca simulam sucesso. */
export function ctaStateFromOutcome(outcome: PublicEventOutcome): CtaState {
  return outcome.state === "FAILED" ? { kind: "error", message: failureMessage(outcome.code) } : { kind: "registered" };
}

/** Painel informativo da continuidade. Apenas exibição: não recebe nem chama o registro de eventos. */
export function PublicCtaFollowUp({ type, onBack, headingRef }: {
  type: PublicCtaType; onBack?: () => void; headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const { title, paragraphs, note } = ctaFollowUps[type];
  const headingId = `public-follow-up-${type}`;
  return <section className="public-cta-card space-y-3 wrap-break-word" data-follow-up={type} aria-labelledby={headingId}>
    <h3 id={headingId} ref={headingRef} tabIndex={-1} className="flex items-center gap-2 text-lg font-semibold">
      <CheckCircle2 size={20} aria-hidden className="shrink-0" />{title}
    </h3>
    {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    <p className="muted flex gap-2 text-sm"><Info size={16} aria-hidden className="mt-0.5 shrink-0" />{note}</p>
    <div>
      <button type="button" className="button-secondary" onClick={onBack} disabled={!onBack}>
        <ArrowLeft size={17} aria-hidden /> Voltar à campanha
      </button>
    </div>
  </section>;
}

/** Dois sinais distintos. Token de visita, validação e deduplicação são responsabilidade do backend. */
export function PublicCampaignCtas({ onRegister, unavailableNote = INTEGRATION_PENDING }: {
  onRegister?: (type: PublicCtaType) => Promise<PublicEventOutcome>;
  /** Texto exibido enquanto os botões não estão habilitados. */
  unavailableNote?: string;
}) {
  const [states, setStates] = useState<Record<PublicCtaType, CtaState>>({
    COMER_FORA_INTEREST: { kind: "idle" }, RETURN_INTENT: { kind: "idle" },
  });
  // Continuidade em estado local, sem rota própria: navegação direta não existe e exibir o painel não registra nada.
  const [followUp, setFollowUp] = useState<PublicCtaType | null>(null);
  const [returnFocus, setReturnFocus] = useState<PublicCtaType | null>(null);
  const inFlight = useRef(new Set<PublicCtaType>());
  const headingRef = useRef<HTMLHeadingElement>(null);
  // O botão registrado fica desabilitado; o foco volta para a confirmação do mesmo cartão.
  const noticeRefs = useRef<Partial<Record<PublicCtaType, HTMLParagraphElement | null>>>({});

  useEffect(() => {
    if (followUp) headingRef.current?.focus();
  }, [followUp]);
  useEffect(() => {
    if (!returnFocus) return;
    noticeRefs.current[returnFocus]?.focus();
  }, [returnFocus]);

  async function register(type: PublicCtaType) {
    if (!onRegister || inFlight.current.has(type) || states[type].kind === "registered") return;
    inFlight.current.add(type);
    setStates((current) => ({ ...current, [type]: { kind: "sending" } }));
    let next: CtaState;
    try {
      next = ctaStateFromOutcome(await onRegister(type));
    } catch {
      next = { kind: "error", message: failureMessage("UNKNOWN") };
    }
    inFlight.current.delete(type);
    setStates((current) => ({ ...current, [type]: next }));
    if (next.kind === "registered") { setReturnFocus(null); setFollowUp(type); }
  }

  function back() {
    setReturnFocus(followUp);
    setFollowUp(null);
  }

  if (followUp) return <PublicCtaFollowUp type={followUp} onBack={back} headingRef={headingRef} />;

  return <div className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      {ctas.map(({ type, icon: Icon, hint }) => {
        const state = states[type];
        return <div key={type} className="public-cta-card" data-cta={type}>
          <p className="public-cta-hint">{hint}</p>
          <button type="button" className={type === "COMER_FORA_INTEREST" ? "button-primary cta-button" : "button-secondary cta-button"}
            disabled={!onRegister || state.kind === "sending" || state.kind === "registered"}
            aria-busy={state.kind === "sending" || undefined} data-unavailable={!onRegister || undefined}
            onClick={() => register(type)}>
            {state.kind === "registered" ? <CheckCircle2 size={18} aria-hidden /> : <Icon size={18} aria-hidden />}
            {state.kind === "sending" ? "Registrando…" : callToActionLabels[type]}
          </button>
          <div aria-live="polite" className="text-sm">
            {state.kind === "registered" && <p className="success-notice" tabIndex={-1}
              ref={(element) => { noticeRefs.current[type] = element; }}>{ctaFollowUps[type].title}.</p>}
            {state.kind === "error" && <FeedbackMessage tone="error">{state.message}</FeedbackMessage>}
          </div>
        </div>;
      })}
    </div>
    {!onRegister && unavailableNote && <p className="muted text-sm" role="status">{unavailableNote}</p>}
  </div>;
}
