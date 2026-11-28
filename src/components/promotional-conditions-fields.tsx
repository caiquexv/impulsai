"use client";

import { useId, type ReactNode } from "react";
import { FieldStatusTag } from "@/components/field-status-tag";
import { formatCents } from "@/lib/commercial/format";
import { audienceLabels, mechanicLabels, weekdayLabels } from "@/lib/campaign-ui/labels";
import {
  audiences, MAX_CONDITIONS, MAX_QUANTITY, mechanics, parseCurrencyToCents, parsePercentToBps, promoFieldStatus, weekdays,
  type FieldStatus, type PromoField, type PromoFormValues,
} from "@/lib/campaign-ui/promotional-form";

type Props = {
  values: PromoFormValues;
  onChange: (values: PromoFormValues) => void;
  disabled?: boolean;
  /** Vigência atual do formulário, já formatada. */
  windowSummary: string;
  /** Exposição máxima da versão salva, calculada pelo servidor. Ausente/null: indisponível. */
  savedExposureCents?: number | null;
};

const statusOrder: FieldStatus[] = ["invalid", "incomplete", "pending"];
const summaryLabels: Record<FieldStatus, [string, string]> = {
  invalid: ["campo inválido", "campos inválidos"], incomplete: ["campo incompleto", "campos incompletos"],
  pending: ["sugestão a confirmar", "sugestões a confirmar"], complete: ["", ""],
};

/** Condições finais de uma proposta promocional. Sem cálculos financeiros: o servidor calcula exposição e autoriza. */
export function PromotionalConditionsFields({ values, onChange, disabled, windowSummary, savedExposureCents }: Props) {
  const id = useId();
  const statuses = promoFieldStatus(values);
  const counts = statusOrder.map((status) => [status, Object.values(statuses).filter((value) => value === status).length] as const)
    .filter(([, count]) => count > 0);
  const set = <Key extends keyof PromoFormValues>(key: Key, value: PromoFormValues[Key]) => onChange({ ...values, [key]: value });

  const helps: Partial<Record<PromoField, string>> = {
    benefitDescription: "Como o cliente verá o benefício na página pública.",
    conditions: `Uma condição por linha, até ${MAX_CONDITIONS}. Ex.: uma sobremesa por mesa.`,
    unitCost: moneyHelp(values.unitCost, "Custo do restaurante por benefício concedido. Ex.: 12,50."),
    maxQuantity: `Número máximo de benefícios na vigência, até ${MAX_QUANTITY.toLocaleString("pt-BR")}. Ex.: 100.`,
    discountPercent: percentHelp(values.discountPercent),
    comboPrice: moneyHelp(values.comboPrice, "Preço final do combo exibido ao cliente."),
    additionalCosts: values.noAdditionalCosts ? "Declarado: sem custos adicionais." : moneyHelp(values.additionalCosts, "Materiais, impressão ou outros gastos da campanha."),
    budgetCap: moneyHelp(values.budgetCap, "Valor máximo que você autoriza gastar com esta campanha."),
  };
  const a11y = (field: PromoField): FieldA11y => ({
    id: `${id}-${field}`,
    "aria-describedby": [`${id}-${field}-status`, helps[field] ? `${id}-${field}-help` : null].filter(Boolean).join(" "),
    "aria-invalid": statuses[field] === "invalid" || undefined,
  });
  const shell = (field: PromoField, label: string) => ({
    status: statuses[field], controlId: `${id}-${field}`, label, help: helps[field],
    helpId: `${id}-${field}-help`, statusId: `${id}-${field}-status`,
  });

  function percentHelp(text: string) {
    const bps = parsePercentToBps(text);
    return bps === null ? "Percentual entre 0,01 e 100. Ex.: 15 ou 12,5." : `Percentual informado: ${(bps / 100).toLocaleString("pt-BR")}%`;
  }

  function moneyHelp(text: string, fallback: string) {
    const cents = parseCurrencyToCents(text);
    return cents === null ? fallback : `Valor informado: ${formatCents(cents)}`;
  }

  return <section className="space-y-5" aria-labelledby={`${id}-title`}>
    <div className="space-y-2">
      <h3 id={`${id}-title`} className="text-lg font-semibold">Condições finais da promoção</h3>
      <p className="muted text-sm">Os campos descritivos começam com a sugestão da IA e precisam da sua confirmação. Custos, quantidades e orçamento nunca são preenchidos automaticamente.</p>
      <p className="text-sm" role="status">
        {counts.length ? counts.map(([status, count]) => `${count} ${summaryLabels[status][count === 1 ? 0 : 1]}`).join(" · ")
          : "Todas as condições estão preenchidas. Salve a versão para revisá-la antes de aprovar."}
      </p>
    </div>

    <fieldset className="condition-group" disabled={disabled}>
      <legend>Mecânica e público</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldShell {...shell("mechanic", "Mecânica promocional")}>
          <select {...a11y("mechanic")} value={values.mechanic} onChange={(event) => set("mechanic", event.target.value as PromoFormValues["mechanic"])}>
            <option value="">Selecione</option>
            {mechanics.map((mechanic) => <option key={mechanic} value={mechanic}>{mechanicLabels[mechanic]}</option>)}
          </select>
        </FieldShell>
        <FieldShell {...shell("audience", "Público-alvo")}>
          <select {...a11y("audience")} value={values.audience} onChange={(event) => set("audience", event.target.value as PromoFormValues["audience"])}>
            <option value="">Selecione</option>
            {audiences.map((audience) => <option key={audience} value={audience}>{audienceLabels[audience]}</option>)}
          </select>
        </FieldShell>
        {values.mechanic === "DISCOUNT" && <FieldShell {...shell("discountPercent", "Percentual de desconto")}>
          <span className="money-input">
            <input {...a11y("discountPercent")} inputMode="decimal" placeholder="0" value={values.discountPercent}
              onChange={(event) => set("discountPercent", event.target.value)} /><span aria-hidden>%</span></span>
        </FieldShell>}
        {values.mechanic === "COMBO" && <FieldShell {...shell("comboPrice", "Preço do combo")}>
          <span className="money-input"><span aria-hidden>R$</span>
            <input {...a11y("comboPrice")} inputMode="decimal" placeholder="0,00" value={values.comboPrice}
              onChange={(event) => set("comboPrice", event.target.value)} /></span>
        </FieldShell>}
      </div>
    </fieldset>

    <fieldset className="condition-group" disabled={disabled}>
      <legend>Benefício e condições de utilização</legend>
      <FieldShell {...shell("benefitDescription", "Descrição do benefício")}>
          <textarea {...a11y("benefitDescription")} rows={2} value={values.benefitDescription} onChange={(event) => set("benefitDescription", event.target.value)} />
        </FieldShell>
      <FieldShell {...shell("conditions", "Condições de utilização")}>
          <textarea {...a11y("conditions")} rows={3} value={values.conditions} onChange={(event) => set("conditions", event.target.value)} />
        </FieldShell>
      <label className="check-row text-sm">
        <input type="checkbox" checked={values.suggestionConfirmed} onChange={(event) => set("suggestionConfirmed", event.target.checked)} />
        <span>Revisei e confirmo a mecânica, o público, o benefício e as condições acima.</span>
      </label>
    </fieldset>

    <fieldset className="condition-group" disabled={disabled} aria-describedby={`${id}-window`}>
      <legend>Dias aplicáveis e vigência</legend>
      <div className="field" data-status={statuses.applicableDays}>
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span id={`${id}-days-label`}>Dias em que o benefício vale *</span>
          <FieldStatusTag status={statuses.applicableDays} id={`${id}-applicableDays-status`} />
        </span>
        <div role="group" aria-labelledby={`${id}-days-label`} aria-describedby={`${id}-applicableDays-status`} className="flex flex-wrap gap-2">
          {weekdays.map((day) => <label key={day} className="day-chip">
            <input type="checkbox" checked={values.applicableDays.includes(day)}
              onChange={(event) => set("applicableDays", event.target.checked
                ? [...values.applicableDays, day] : values.applicableDays.filter((item) => item !== day))} />
            {weekdayLabels[day]}
          </label>)}
        </div>
      </div>
      <p id={`${id}-window`} className="muted text-sm">Vigência desta versão: {windowSummary}. Ajuste as datas no campo Vigência acima.</p>
    </fieldset>

    <fieldset className="condition-group" disabled={disabled}>
      <legend>Custos e limites</legend>
      <p className="muted text-sm">Informe os valores em reais. O servidor calcula a exposição financeira e confere o orçamento; esta tela não soma nem estima valores.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldShell {...shell("unitCost", "Custo unitário do benefício")}>
          <span className="money-input"><span aria-hidden>R$</span>
            <input {...a11y("unitCost")} inputMode="decimal" placeholder="0,00" value={values.unitCost} onChange={(event) => set("unitCost", event.target.value)} /></span>
        </FieldShell>
        <FieldShell {...shell("maxQuantity", "Quantidade máxima")}>
          <input {...a11y("maxQuantity")} inputMode="numeric" placeholder="0" value={values.maxQuantity} onChange={(event) => set("maxQuantity", event.target.value)} />
        </FieldShell>
        <FieldShell {...shell("additionalCosts", "Custos adicionais")}>
          <span className="money-input"><span aria-hidden>R$</span>
            <input {...a11y("additionalCosts")} inputMode="decimal" placeholder="0,00" disabled={values.noAdditionalCosts}
              value={values.noAdditionalCosts ? "" : values.additionalCosts} onChange={(event) => set("additionalCosts", event.target.value)} /></span>
        </FieldShell>
        <FieldShell {...shell("budgetCap", "Teto de orçamento autorizado")}>
          <span className="money-input"><span aria-hidden>R$</span>
            <input {...a11y("budgetCap")} inputMode="decimal" placeholder="0,00" value={values.budgetCap} onChange={(event) => set("budgetCap", event.target.value)} /></span>
        </FieldShell>
      </div>
      <label className="check-row text-sm">
        <input type="checkbox" checked={values.noAdditionalCosts}
          onChange={(event) => onChange({ ...values, noAdditionalCosts: event.target.checked, additionalCosts: "" })} />
        <span>Não há custos adicionais além do custo unitário.</span>
      </label>
      <p className="text-sm" role="status">
        <strong>Exposição máxima calculada pelo servidor (versão salva)</strong> ·{" "}
        {savedExposureCents === undefined || savedExposureCents === null
          ? "Indisponível até que custo unitário, quantidade e custos adicionais estejam salvos."
          : formatCents(savedExposureCents)}
      </p>
    </fieldset>
  </section>;
}

type FieldA11y = { id: string; "aria-describedby": string; "aria-invalid": true | undefined };

function FieldShell({ status, controlId, label, help, helpId, statusId, children }: {
  status: FieldStatus; controlId: string; label: string; help?: string; helpId: string; statusId: string; children: ReactNode;
}) {
  return <div className="field" data-status={status}>
    <span className="flex flex-wrap items-center justify-between gap-2">
      <label htmlFor={controlId}>{label} *</label>
      <FieldStatusTag status={status} id={statusId} />
    </span>
    {children}
    {help && <span id={helpId} className="muted text-xs font-normal">{help}</span>}
  </div>;
}
