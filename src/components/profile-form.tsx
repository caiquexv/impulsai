"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, Check } from "lucide-react";
import { submitProfile } from "@/app/actions";
import { intakeDefaults, moneyInCents, objectivesIntake, requiredProfileText, resourcesIntake, restaurantIntake, type CommercialProfile } from "@/lib/commercial/contracts";
import { promotionalDetailLimit, type BenefitType } from "@/lib/commercial/promotional-preferences";


type Journey =
  | { mode: "manual" }
  | { mode: "partner"; partnerId: string; scenarioVersion: number }
  | { mode: "edit"; updatedAt: string };

const participationOptions = { YES: "Sim", NO: "Não", UNKNOWN: "Não sei informar" };
const benefitOptions = {
  DISCOUNT: ["Descontos", "Redução de preço. Ex.: 10% no prato do dia."],
  COURTESY: ["Cortesias", "Item gratuito. Ex.: uma sobremesa após o almoço."],
  TWO_FOR_ONE: ["Promoções 2 por 1", "Dois itens pelo preço de um. Ex.: dois cafés por um no fim da tarde."],
  COMPANION: ["Benefícios para acompanhantes", "Vantagem para quem vem junto. Ex.: entrada para compartilhar."],
  RETENTION: ["Benefícios de recorrência", "Incentivo para voltar. Ex.: café na próxima visita."],
  COMBO: ["Combos promocionais", "Itens em uma oferta conjunta. Ex.: almoço com prato e bebida."],
  OTHER: ["Outros benefícios", "Modalidade diferente das listadas. Ex.: acesso a uma degustação."],
} satisfies Record<BenefitType, [string, string]>;
const benefitTypes = Object.keys(benefitOptions) as BenefitType[];
const steps = ["Restaurante", "Objetivos e dificuldades", "Recursos e restrições"];
const errors: Record<string, string> = {
  invalid: "Revise os campos do perfil e tente novamente.",
  partner_changed: "O cenário mudou. Volte ao catálogo e revise a versão atual.",
  conflict: "O perfil já foi salvo ou atualizado em outra aba. Abra a versão atual para continuar.",
  unavailable: "Não foi possível salvar agora. Seus dados continuam no formulário. Tente novamente.",
  unauthorized: "Sua sessão expirou. Volte ao início para recuperar o acesso.",
};

export function ProfileForm({ initial, journey, legacyBenefits }: { initial: CommercialProfile; journey: Journey; legacyBenefits?: string | null }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [start] = useState(() => initialFormState(initial, journey.mode === "edit"));
  const [draft, setDraft] = useState(start.draft);
  const { profile, ...choices } = draft;
  const [preferenceStatus, setPreferenceStatus] = useState<string>(start.preferenceStatus);
  const [selectedBenefits, setSelectedBenefits] = useState<BenefitType[]>(start.selectedBenefits);
  const [benefitDetails, setBenefitDetails] = useState(start.benefitDetails);
  const [otherBenefit, setOtherBenefit] = useState(start.otherBenefit);
  const [amounts, setAmounts] = useState(start.amounts);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const processing = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const partner = journey.mode === "partner";
  const edit = journey.mode === "edit";

  function changeStep(next: number) {
    setError("");
    setStep(next);
    heading.current?.focus();
  }

  function textField(key: keyof Pick<CommercialProfile, "name" | "category" | "goal" | "difficulties" | "low_demand" | "notes" | "restrictions">, label: string, help: string, max: number, multiline = false, required = key === "name" || key === "category") {
    const props = {
      id: key, name: key, value: profile[key], maxLength: max, required,
      minLength: required ? 2 : undefined, "aria-describedby": `${key}-help`,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setDraft((previous) => ({ ...previous, profile: { ...previous.profile, [key]: event.target.value } })),
    };
    return <div className="field">
      <label htmlFor={key}>{label}{required && <span className="accent" aria-hidden="true"> *</span>}</label>
      {multiline ? <textarea {...props} rows={3} /> : <input {...props} />}
      <p id={`${key}-help`} className="muted text-sm font-normal">{help}</p>
    </div>;
  }

  function currencyField(key: keyof typeof amounts, label: string, help: string, required = false) {
    return <div className="field">
      <label htmlFor={key}>{label}{required && <span className="accent" aria-hidden="true"> *</span>}</label>
      <input id={key} name={key} required={required} inputMode="decimal" aria-describedby={`${key}-help`}
        value={amounts[key]} placeholder="Não informado"
        onChange={(event) => setAmounts((previous) => ({ ...previous, [key]: event.target.value }))} />
      <p id={`${key}-help`} className="muted text-sm font-normal">{help}</p>
    </div>;
  }

  function choiceField(key: keyof typeof choices, label: string, options: Record<string, string>, help?: string) {
    return <div className="field">
      <label htmlFor={key}>{label}<span className="accent" aria-hidden="true"> *</span></label>
      <select id={key} name={key} required aria-describedby={help ? `${key}-help` : undefined}
        value={choices[key]} onChange={(event) => changeChoice(key, event.target.value)}>
        <option value="" disabled>Selecione uma resposta</option>
        {Object.entries(options).map(([value, caption]) => <option key={value} value={value}>{caption}</option>)}
      </select>
      {help && <p id={`${key}-help`} className="muted text-sm font-normal">{help}</p>}
    </div>;
  }

  function changeChoice(key: keyof typeof choices, value: string) {
    const clearTicket = (key === "dineIn" && value === "NO") || (key === "ticketChoice" && value !== "KNOWN");
    const clearBudget = key === "budgetChoice" && value !== "DEFINED";
    if (clearTicket) setAmounts((previous) => ({ ...previous, dine_in_ticket_cents: "" }));
    if (clearBudget) setAmounts((previous) => ({ ...previous, budget_cents: "" }));
    setDraft((previous) => {
      const next = { ...previous, [key]: value, profile: { ...previous.profile } };
      if (key === "dineIn" && value === "NO") next.ticketChoice = "";
      if (key === "goalChoice" && value !== "DEFINED") next.profile.goal = "";
      if (key === "difficultiesChoice" && value !== "KNOWN") next.profile.difficulties = "";
      if (key === "goalChoice" && previous.goalChoice === "LOW_DEMAND" && value !== "LOW_DEMAND") {
        next.lowDemandChoice = "";
        next.profile.low_demand = "";
      }
      if (key === "lowDemandChoice" && value !== "KNOWN") next.profile.low_demand = "";
      return next;
    });
  }

  function changePreferenceStatus(status: string) {
    setPreferenceStatus(status);
    if (status !== "DEFINED") {
      setSelectedBenefits([]);
      setBenefitDetails("");
      setOtherBenefit("");
    }
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (processing.current) return;
    const { restaurant, objectives, resources } = intakePayload({ draft, preferenceStatus, selectedBenefits, benefitDetails, otherBenefit, amounts });
    const validation = step === 0 ? restaurantIntake.safeParse(restaurant)
      : step === 1 ? objectivesIntake.safeParse(objectives) : resourcesIntake.safeParse(resources);
    if (!validation.success) {
      const first = validation.error.issues[0];
      const field = first?.path[0];
      setError(first?.code !== "custom" && typeof field === "string" && field.endsWith("_cents")
        ? "Use um valor em reais entre 0 e 21.474.836,47, sem separador de milhar."
        : first?.code === "invalid_value" ? "Selecione uma resposta para os campos obrigatórios."
        : first?.message ?? "Revise os campos obrigatórios.");
      return;
    }
    if (step < steps.length - 1) return changeStep(step + 1);
    if (partner && !confirmed) {
      setError("Confirme que revisou os dados importados e as condições atuais.");
      return;
    }

    processing.current = true;
    setPending(true);
    setError("");
    try {
      const result = await submitProfile({
        ...journey, profile: { restaurant, objectives, resources }, ...(partner ? { confirmed } : {}),
      });
      if (result === "saved") {
        router.replace("/painel?salvo=1");
        router.refresh();
        return;
      }
      setError(errors[result] ?? errors.unavailable);
    } catch {
      setError(errors.unavailable);
    }
    processing.current = false;
    setPending(false);
  }

  return <div className="panel">
    <ol className="step-list" aria-label="Etapas do perfil comercial">
      {steps.map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined}>
        <span className="step-index" aria-hidden>{index < step ? <Check size={15} /> : index + 1}</span>{label}
      </li>)}
    </ol>
    <h2 className="mt-7 text-xl font-semibold" ref={heading} tabIndex={-1}>{steps[step]}</h2>
    <p className="muted mt-2 text-sm">Os campos marcados com * são obrigatórios.</p>
    <form onSubmit={save} className="mt-4 space-y-5" aria-busy={pending}>
      <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
        <legend className="sr-only">{steps[step]}</legend>
        {step === 0 && <>
          {textField("name", "Nome do restaurante", "Ex.: Bistrô da Vila.", requiredProfileText.name)}
          {textField("category", "Categoria", "Ex.: Cozinha italiana.", requiredProfileText.category)}
          {currencyField("delivery_ticket_cents", "Tíquete médio do delivery (R$)", "Ex.: R$ 75,00 por pedido no delivery.")}
          {choiceField("comerFora", "Participação declarada no Comer Fora", participationOptions,
            "Informação declarada pelo proprietário, sem verificação oficial do iFood.")}
          {choiceField("dineIn", "Possui atendimento presencial?", participationOptions)}
          {choices.dineIn === "NO" && <p className="muted text-sm">Tíquete médio do salão: não se aplica sem atendimento presencial.</p>}
          {choices.dineIn && choices.dineIn !== "NO" && choiceField("ticketChoice", "Tíquete médio do salão", {
            KNOWN: "Conheço o valor", UNKNOWN: "Não sei informar",
          })}
          {choices.dineIn && choices.dineIn !== "NO" && choices.ticketChoice === "KNOWN" &&
            currencyField("dine_in_ticket_cents", "Valor do tíquete médio do salão (R$)", "Ex.: R$ 75,00 por consumidor no salão.", true)}
        </>}
        {step === 1 && <>
          {choiceField("goalChoice", "Objetivo comercial principal", {
            DEFINED: "Tenho um objetivo definido", LOW_DEMAND: "Aumentar a demanda em períodos de baixo movimento",
            NEEDS_HELP: "Preciso de ajuda para definir",
          })}
          {choices.goalChoice === "DEFINED" && textField("goal", "Descreva seu objetivo", "Ex.: Atrair mais clientes para o jantar no salão.", 240, false, true)}
          {choiceField("difficultiesChoice", "Principais dificuldades comerciais", {
            KNOWN: "Já identifiquei as dificuldades", NOT_IDENTIFIED: "Ainda não identifiquei",
          })}
          {choices.difficultiesChoice === "KNOWN" && textField("difficulties", "Descreva as dificuldades", "Ex.: Pouco movimento no salão durante a semana e baixa recorrência.", 800, true, true)}
          {choices.goalChoice === "LOW_DEMAND" && choiceField("lowDemandChoice", "Identificou períodos de baixa demanda?", {
            KNOWN: "Sim, já identifiquei", NOT_IDENTIFIED: "Ainda não identifiquei",
          })}
          {(choices.goalChoice !== "LOW_DEMAND" || choices.lowDemandChoice === "KNOWN") &&
            textField("low_demand", "Períodos de baixa demanda", "Ex.: Terça-feira no jantar, no salão. Indique o canal quando souber.", 240, false, choices.goalChoice === "LOW_DEMAND")}
          {textField("notes", "Contexto adicional", "Descreva a operação com dados fictícios ou públicos, sem informações pessoais ou confidenciais.", 800, true)}
        </>}
        {step === 2 && <>
          {choiceField("budgetChoice", "Orçamento promocional", {
            DEFINED: "Possuo orçamento definido", NONE: "Não possuo orçamento", UNDEFINED: "Ainda não defini",
          }, "Sem orçamento registra zero. Indefinido deixa o valor em aberto.")}
          {choices.budgetChoice === "DEFINED" && currencyField("budget_cents", "Valor do orçamento promocional (R$)", "Ex.: R$ 150,00.", true)}
          <div className="space-y-4 sm:col-span-2">
            {edit && !initial.promotional_preferences && <div className="notice text-sm space-y-2">
              <p>Confirme quais modalidades a IA pode sugerir.</p>
              {legacyBenefits && <p className="wrap-break-word"><strong>Resposta anterior:</strong> {legacyBenefits}</p>}
            </div>}
            <div className="field">
              <label htmlFor="preference-status">Quais benefícios você está disposto a considerar?<span className="accent" aria-hidden="true"> *</span></label>
              <select id="preference-status" required value={preferenceStatus} aria-describedby="preference-help"
                onChange={(event) => changePreferenceStatus(event.target.value)}>
                <option value="" disabled>Selecione uma resposta</option>
                <option value="DEFINED">Quero selecionar os benefícios</option>
                <option value="NONE">Prefiro estratégias sem benefícios promocionais</option>
                <option value="UNDEFINED">Ainda não defini</option>
              </select>
              <p id="preference-help" className="muted text-sm font-normal">As opções selecionadas permitem que a IA sugira estratégias comerciais. Nenhuma promoção será publicada sem sua aprovação.</p>
            </div>
            {preferenceStatus === "DEFINED" && <>
              <fieldset className="grid gap-3 sm:grid-cols-2">
                <legend className="mb-2 text-sm font-semibold">Selecione pelo menos uma modalidade<span className="accent" aria-hidden="true"> *</span></legend>
                {benefitTypes.map((type) => <label key={type} className="flex items-start gap-3 text-sm" htmlFor={`benefit-${type}`}>
                  <input id={`benefit-${type}`} type="checkbox" checked={selectedBenefits.includes(type)}
                    aria-labelledby={`benefit-${type}-label`} aria-describedby={`benefit-${type}-help`}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelectedBenefits((previous) => checked ? [...previous, type] : previous.filter((value) => value !== type));
                      if (type === "OTHER" && !checked) setOtherBenefit("");
                      setError("");
                    }} />
                  <span><span id={`benefit-${type}-label`} className="font-semibold">{benefitOptions[type][0]}</span><span id={`benefit-${type}-help`} className="muted block">{benefitOptions[type][1]}</span></span>
                </label>)}
              </fieldset>
              {selectedBenefits.includes("OTHER") && <div className="field">
                <label htmlFor="other-benefit">Descreva outros benefícios<span className="accent" aria-hidden="true"> *</span></label>
                <textarea id="other-benefit" rows={2} required maxLength={promotionalDetailLimit} value={otherBenefit}
                  aria-describedby="other-benefit-help" onChange={(event) => setOtherBenefit(event.target.value)} />
                <p id="other-benefit-help" className="muted text-sm font-normal">Ex.: Acesso a uma degustação para quem reservar diretamente com o restaurante.</p>
              </div>}
              <div className="field">
                <label htmlFor="benefit-details">Detalhes sobre os benefícios selecionados</label>
                <textarea id="benefit-details" rows={2} maxLength={promotionalDetailLimit} value={benefitDetails}
                  aria-describedby="benefit-details-help" onChange={(event) => setBenefitDetails(event.target.value)} />
                <p id="benefit-details-help" className="muted text-sm font-normal">Opcional. Ex.: Considere cortesias apenas no almoço.</p>
              </div>
            </>}
          </div>
          {textField("restrictions", "Restrições comerciais", "Ex.: Sem descontos aos finais de semana.", 500, true)}
          {partner && <div className="flex items-start gap-3 text-sm sm:col-span-2">
            <input id="partner-confirmation" type="checkbox" required checked={confirmed}
              aria-describedby="partner-confirmation-help" onChange={(event) => setConfirmed(event.target.checked)} />
            <div>
              <label htmlFor="partner-confirmation">
                Revisei os dados importados e confirmei as informações preenchidas <span className="accent" aria-hidden="true">*</span>
              </label>
              <p id="partner-confirmation-help" className="muted mt-1">Confirmação obrigatória para importar o perfil. Campos em branco continuam sem valor informado.</p>
            </div>
          </div>}
        </>}
      </fieldset>
      {error && <div className="notice" role="alert">{error}{error === errors.conflict && <> <Link href="/painel" className="underline">Abrir visão geral</Link>.</>}</div>}
      <div className="flex flex-wrap justify-between gap-3">
        {step > 0 ? <button type="button" className="button-secondary" onClick={() => changeStep(step - 1)} disabled={pending}>Voltar</button>
          : <Link className="button-secondary" href={edit ? "/painel" : partner ? "/onboarding/parceiros" : "/onboarding"}>Voltar</Link>}
        <button type="submit" className="button-primary" disabled={pending}>
          {pending ? "Salvando…" : step < steps.length - 1 ? "Continuar" : edit ? "Salvar alterações" : "Concluir cadastro"}
          <ArrowRight size={17} aria-hidden />
        </button>
      </div>
    </form>
  </div>;
}

/** Estado inicial de todos os controles do formulário, derivado do perfil (inclui campos dependentes e selects). */
export function initialFormState(initial: CommercialProfile, editing: boolean) {
  const draft = intakeDefaults(initial, editing);
  const preferences = initial.promotional_preferences;
  return {
    draft,
    preferenceStatus: preferences?.status ?? "",
    selectedBenefits: [...(preferences?.allowedBenefitTypes ?? [])] as BenefitType[],
    benefitDetails: preferences?.additionalDetails ?? "",
    otherBenefit: preferences?.otherDescription ?? "",
    amounts: {
      delivery_ticket_cents: moneyInput(initial.delivery_ticket_cents),
      dine_in_ticket_cents: moneyInput(initial.dine_in_ticket_cents),
      budget_cents: draft.budgetChoice === "DEFINED" ? moneyInput(initial.budget_cents) : "",
    },
  };
}
export type ProfileFormState = ReturnType<typeof initialFormState>;

/** Respostas das três etapas exatamente como o formulário as valida e envia. */
export function intakePayload({ draft, preferenceStatus, selectedBenefits, benefitDetails, otherBenefit, amounts }:
  Pick<ProfileFormState, "draft" | "amounts"> & { preferenceStatus: string; selectedBenefits: BenefitType[]; benefitDetails: string; otherBenefit: string }) {
  const { profile, ...choices } = draft;
  const restaurant = {
    name: profile.name, category: profile.category, comer_fora: choices.comerFora, dine_in: choices.dineIn,
    ticketChoice: choices.ticketChoice,
    delivery_ticket_cents: moneyInCents(amounts.delivery_ticket_cents),
    dine_in_ticket_cents: choices.dineIn !== "NO" && choices.ticketChoice === "KNOWN" ? moneyInCents(amounts.dine_in_ticket_cents) : null,
  };
  const objectives = {
    goalChoice: choices.goalChoice, difficultiesChoice: choices.difficultiesChoice, lowDemandChoice: choices.lowDemandChoice,
    goal: choices.goalChoice === "DEFINED" ? profile.goal : "",
    difficulties: choices.difficultiesChoice === "KNOWN" ? profile.difficulties : "",
    low_demand: choices.goalChoice === "LOW_DEMAND" && choices.lowDemandChoice !== "KNOWN" ? "" : profile.low_demand,
    notes: profile.notes,
  };
  const resources = {
    budgetChoice: choices.budgetChoice, restrictions: profile.restrictions,
    budget_cents: choices.budgetChoice === "DEFINED" ? moneyInCents(amounts.budget_cents) : null,
    promotional_preferences: {
      status: preferenceStatus,
      allowedBenefitTypes: preferenceStatus === "DEFINED" ? selectedBenefits : [],
      additionalDetails: preferenceStatus === "DEFINED" ? benefitDetails.trim() || null : null,
      otherDescription: preferenceStatus === "DEFINED" && selectedBenefits.includes("OTHER") ? otherBenefit.trim() || null : null,
    },
  };
  return { restaurant, objectives, resources };
}

function moneyInput(value: number | null) {
  return value === null ? "" : (value / 100).toFixed(2).replace(".", ",");
}
