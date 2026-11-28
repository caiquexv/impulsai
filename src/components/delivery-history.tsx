import type { PartnerProfile } from "@/lib/commercial/contracts";
import { formatDate } from "@/lib/commercial/format";

const days = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

export function DeliveryHistory({ partner }: { partner: PartnerProfile }) {
  const history = partner.history;
  return (
    <section className="panel space-y-4" aria-labelledby="historico-delivery">
      <div>
        <p className="eyebrow">Dados sintéticos</p>
        <h2 className="section-title mt-1" id="historico-delivery">Histórico de delivery</h2>
      </div>
      {history ? (
        <>
          <p className="muted text-sm">{formatDate(history.start)} a {formatDate(history.end)} · Cenário v{partner.scenario_version}</p>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="metric"><dt>Pedidos no período</dt><dd>{history.orders.toLocaleString("pt-BR")}</dd></div>
            {history.repeat_rate_bps !== undefined && <div className="metric"><dt>Clientes com 2+ pedidos</dt><dd>{(history.repeat_rate_bps / 100).toLocaleString("pt-BR")}%</dd></div>}
            {history.rating_tenths !== undefined && <div className="metric"><dt>Avaliação média</dt><dd>{(history.rating_tenths / 10).toLocaleString("pt-BR")} / 5</dd></div>}
            {history.lunch_orders !== undefined && <div className="metric"><dt>Pedidos no almoço</dt><dd>{history.lunch_orders}</dd></div>}
          </dl>
          {history.weekday_orders && <dl className="flex flex-wrap gap-4 text-sm">
            {history.weekday_orders.map((count, index) => <div key={days[index]}><dt className="muted">{days[index]}</dt><dd>{count} pedidos</dd></div>)}
          </dl>}
          <p className="muted text-sm">Indicadores fictícios de delivery. O movimento no salão deve ser confirmado separadamente.</p>
        </>
      ) : <p className="muted">Histórico indisponível para este cenário.</p>}
      {partner.gaps.length > 0 && <ul className="muted list-disc pl-5 text-sm">{partner.gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul>}
    </section>
  );
}
