import { Check } from "lucide-react";

export type ReviewStep = 1 | 2 | 3 | 4;
const steps: { step: ReviewStep; label: string }[] = [
  { step: 1, label: "Rascunho" },
  { step: 2, label: "Revisar condições" },
  { step: 3, label: "Salvar versão" },
  { step: 4, label: "Confirmar e aprovar" },
];

/** Sequência da revisão. Reutiliza o indicador de etapas do onboarding (.step-list). */
export function ReviewSteps({ current, version }: { current: ReviewStep; version: number }) {
  return <nav aria-label={`Etapas da revisão da versão ${version}`}>
    <ol className="step-list">
      {steps.map(({ step, label }) => <li key={step} aria-current={step === current ? "step" : undefined}
        data-done={step < current || undefined}>
        <span className="step-index">{step < current ? <Check size={14} aria-hidden /> : step}</span>
        {label}
        {step < current && <span className="sr-only">(concluída)</span>}
      </li>)}
    </ol>
  </nav>;
}
