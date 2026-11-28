import { BarChart3, Info, Radio } from "lucide-react";
import { formatCount, formatDateTime, formatDuration, formatRate, originLabels } from "@/lib/campaign-ui/labels";
import type { CampaignIndicatorsView } from "@/lib/campaign-ui/view-models";

/** Valor de um cartão; `empty` marca ausência de leitura (nunca exibida como zero). */
function Kpi({ label, value, empty, note, accent, compact }: { label: string; value: string; empty?: boolean; note?: string; accent?: boolean; compact?: boolean }) {
  return <div className="kpi" data-accent={accent || undefined}>
    <dt>{label}</dt>
    <dd data-empty={empty || undefined} data-compact={compact || undefined}>{value}</dd>
    {note && <small>{note}</small>}
  </div>;
}

/** Indicadores agregados no backend. A interface não calcula taxas nem soma origens. */
export function CampaignIndicators({ indicators }: { indicators: CampaignIndicatorsView }) {
  const { campaignsActivated, firstActivatedAt, secondsToFirstActivation, disclosureConfirmedAt } = indicators;
  // Só eventos registrados pela página pública do aplicativo. A origem SYNTHETIC não tem gravação em nenhum
  // fluxo (a RPC apenas a lista com contagens zeradas) e não é exibida; as origens nunca são somadas.
  const byOrigin = indicators.byOrigin.filter((row) => row.origin === "LIVE_DEMO");
  return <section className="panel space-y-6" aria-labelledby="indicators-title">
    <div className="section-head">
      <div>
        <h2 id="indicators-title" className="section-title"><span className="section-icon"><BarChart3 size={18} aria-hidden /></span>Indicadores das campanhas</h2>
        <p className="section-lead">Sinais registrados pela página pública da campanha, separados do histórico de delivery. Horários de Brasília.</p>
      </div>
    </div>

    <dl className="kpi-grid">
      <Kpi label="Campanhas ativadas" value={formatCount(campaignsActivated)} accent />
      <Kpi label="Primeira ativação" value={firstActivatedAt ? formatDateTime(firstActivatedAt) : "Indisponível"} empty={!firstActivatedAt} compact />
      <Kpi label="Tempo até a primeira ativação" value={formatDuration(secondsToFirstActivation)} empty={secondsToFirstActivation === null} />
      <Kpi label="Divulgação no salão" value={disclosureConfirmedAt ? `Confirmada em ${formatDateTime(disclosureConfirmedAt)}` : "Não confirmada"}
        empty note={disclosureConfirmedAt ? "Autodeclarada pelo restaurante" : undefined} />
    </dl>

    {byOrigin.length === 0 ? <p className="callout"><Radio size={18} aria-hidden />Nenhuma interação registrada ainda.</p>
      : <div className="grid gap-4">{byOrigin.map((row) => {
        const Icon = Radio;
        return <div key={row.origin} className="origin-card">
          <h3><span className="origin-tag" data-origin={row.origin}><Icon size={14} aria-hidden /> {originLabels[row.origin]}</span></h3>
          <dl className="kpi-grid">
            <Kpi label="Visualizações" value={formatCount(row.views)} />
            <Kpi label="Interesse no Comer Fora" value={formatCount(row.comerForaInterest)} />
            <Kpi label="Taxa de interesse" value={formatRate(row.interestRate)} empty={row.interestRate === null} />
            <Kpi label="Intenção de retorno" value={formatCount(row.returnIntent)} />
            <Kpi label="Taxa de intenção de retorno" value={formatRate(row.returnRate)} empty={row.returnRate === null} />
          </dl>
        </div>;
      })}</div>}

    <p className="callout text-xs"><Info size={16} aria-hidden /><span>Taxas usam as visitas com visualização como denominador; sem visualizações, aparecem como indisponíveis. Uma visualização não comprova leitura do QR no salão, interesse não comprova adesão ao Comer Fora e intenção não comprova visita ou venda. A divulgação é autodeclarada.</span></p>
  </section>;
}
