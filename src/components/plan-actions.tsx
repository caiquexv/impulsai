import type { RunView } from "@/lib/agent/repository";

type Action = NonNullable<RunView["completed"]>["plans"]["actions"][number];

export function TextList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return <div className="space-y-2">
    <h3 className="font-semibold">{title}</h3>
    <ul className="list-disc space-y-1 ps-5 text-sm">{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
  </div>;
}

/** Ações do plano com responsável, canal, prazo, indicador e custo em campos separados; texto original preservado. */
export function PlanActions({ actions }: { actions: Action[] }) {
  return <ol className="plan-steps">
    {actions.map((action, index) => <li key={index} className="plan-step">
      <div className="min-w-0 space-y-2">
        <h3 className="font-semibold">{action.action}</h3>
        <dl className="plan-facts">
          <div><dt>Responsável</dt><dd>{action.responsible === "OWNER" ? "Proprietário" : "Equipe"}</dd></div>
          <div><dt>Canal</dt><dd>{action.channel}</dd></div>
          <div><dt>Prazo</dt><dd>{action.timing}</dd></div>
          <div><dt>Indicador</dt><dd>{action.indicator}</dd></div>
          <div><dt>Custo</dt><dd>{action.plannedCostCents === null ? "Custo a confirmar" : "Sem gasto incremental planejado"}</dd></div>
        </dl>
        <TextList title="Pré-requisitos" items={action.prerequisites} />
      </div>
    </li>)}
  </ol>;
}
