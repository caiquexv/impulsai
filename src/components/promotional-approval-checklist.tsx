"use client";

import { useId } from "react";
import { incrementalCostOptions, promotionalConfirmationLabels } from "@/lib/campaign-ui/labels";
import { promotionalConfirmationKeys, type PromotionalApprovalAnswers } from "@/lib/campaign-ui/view-models";

type Props = {
  version: number;
  value: PromotionalApprovalAnswers;
  onChange: (value: PromotionalApprovalAnswers) => void;
  /** Motivo para impedir respostas, por exemplo alterações não salvas. */
  disabledReason?: string;
};

/**
 * Confirmações da proposta promocional para a versão exibida. A resposta sobre gasto incremental é
 * explícita e começa sem seleção. Nada aqui aprova a campanha: o servidor confere condições e orçamento.
 */
export function PromotionalApprovalChecklist({ version, value, onChange, disabledReason }: Props) {
  const id = useId();
  const done = promotionalConfirmationKeys.filter((key) => value[key]).length + (value.noIncrementalCost === null ? 0 : 1);
  const total = promotionalConfirmationKeys.length + 1;
  return <fieldset className="space-y-3" aria-describedby={`${id}-note`} disabled={Boolean(disabledReason)}>
    <legend className="font-semibold">Confirmações da versão {version}</legend>
    <p id={`${id}-note`} className="muted text-sm">
      {disabledReason ?? "Responder estes itens não aprova a campanha. Eles acompanham a solicitação de aprovação desta versão e são conferidos pelo servidor."}
    </p>
    <ul className="space-y-2">
      {promotionalConfirmationKeys.map((key) => <li key={key}>
        <label className="check-row">
          <input type="checkbox" checked={value[key]} aria-describedby={`${id}-${key}`}
            onChange={(event) => onChange({ ...value, [key]: event.target.checked })} />
          <span>
            <span className="font-medium">{promotionalConfirmationLabels[key].label}</span>
            <span id={`${id}-${key}`} className="muted block text-xs">{promotionalConfirmationLabels[key].help}</span>
          </span>
        </label>
      </li>)}
    </ul>
    <div role="radiogroup" aria-labelledby={`${id}-cost`} className="space-y-2">
      <p id={`${id}-cost`} className="text-sm font-medium">A campanha gera gasto incremental para o restaurante?</p>
      {incrementalCostOptions.map((option) => <label key={String(option.value)} className="check-row text-sm">
        <input type="radio" name={`${id}-incremental`} checked={value.noIncrementalCost === option.value}
          onChange={() => onChange({ ...value, noIncrementalCost: option.value })} />
        <span>{option.label}</span>
      </label>)}
    </div>
    <p className="text-xs" aria-live="polite">{done} de {total} respostas registradas</p>
  </fieldset>;
}
