"use client";

import { useId } from "react";
import { organicConfirmationLabels } from "@/lib/campaign-ui/labels";
import { organicConfirmationKeys, type OrganicConfirmations } from "@/lib/campaign-ui/view-models";

type Props = {
  version: number;
  value: OrganicConfirmations;
  onChange: (value: OrganicConfirmations) => void;
  /** Motivo para impedir marcações, por exemplo alterações não salvas. */
  disabledReason?: string;
};

/** Confirmações da versão exibida. Marcar itens não aprova a campanha: elas acompanham a solicitação ao servidor. */
export function OrganicReviewChecklist({ version, value, onChange, disabledReason }: Props) {
  const id = useId();
  const done = organicConfirmationKeys.filter((key) => value[key]).length;
  return <fieldset className="space-y-3" aria-describedby={`${id}-note`} disabled={Boolean(disabledReason)}>
    <legend className="font-semibold">Confirmações da versão {version}</legend>
    <p id={`${id}-note`} className="muted text-sm">
      {disabledReason ?? "Marcar estes itens não aprova a campanha. Eles acompanham a solicitação de aprovação desta versão e são conferidos pelo servidor."}
    </p>
    <ul className="space-y-2">
      {organicConfirmationKeys.map((key) => <li key={key}>
        <label className="check-row">
          <input type="checkbox" checked={value[key]} aria-describedby={`${id}-${key}`}
            onChange={(event) => onChange({ ...value, [key]: event.target.checked })} />
          <span>
            <span className="font-medium">{organicConfirmationLabels[key].label}</span>
            <span id={`${id}-${key}`} className="muted block text-xs">{organicConfirmationLabels[key].help}</span>
          </span>
        </label>
      </li>)}
    </ul>
    <p className="text-xs" aria-live="polite">{done} de {organicConfirmationKeys.length} confirmações marcadas</p>
  </fieldset>;
}
