import { ChevronRight, History } from "lucide-react";
import { AnalysisResult } from "@/components/analysis-result";
import { outcomeLabels, strategyLabels } from "@/lib/agent/evidence-view";
import type { DiagnosisHistoryItem } from "@/lib/agent/repository";

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Sao_Paulo" });

/**
 * Diagnósticos anteriores (save_diagnosis) do restaurante da sessão, lidos de agent_runs.
 * Somente exibição: recolhido por padrão, cada item expande plano e detalhes.
 */
export function DiagnosisHistory({ items, profileUpdatedAt, expanded = false }: { items: DiagnosisHistoryItem[] | null; profileUpdatedAt?: string; expanded?: boolean }) {
  return <details open={expanded || undefined} className="panel diagnosis-history wrap-break-word" data-state={items === null ? "unavailable" : items.length ? "ready" : "empty"}>
    <summary className="cursor-pointer">
      <span className="section-title"><span className="section-icon"><History size={18} aria-hidden /></span>
        Diagnósticos anteriores{items?.length ? ` (${items.length})` : ""}</span>
    </summary>
    <div className="mt-4 space-y-3">
      {items === null ? <p className="muted text-sm" role="status">Não foi possível carregar os diagnósticos anteriores agora. O resultado atual não foi afetado.</p>
        : !items.length ? <p className="muted text-sm">Nenhum diagnóstico anterior. Quando você gerar novas análises, os diagnósticos concluídos aparecem aqui.</p>
          : <ol className="grid gap-3">
            {items.map((item) => {
              const at = item.finished_at ?? item.created_at;
              return <li key={item.id}>
                <details className="history-item">
                  <summary className="cursor-pointer">
                    <span className="flex items-start gap-2">
                      <ChevronRight size={16} aria-hidden className="history-chevron mt-1 shrink-0" />
                      <span className="min-w-0 space-y-1">
                        <span className="block text-sm"><time dateTime={at}>{date.format(new Date(at))}</time> · Horário de Brasília</span>
                        <span className="block font-semibold">{item.plans.outcome ? outcomeLabels[item.plans.outcome] : "Diagnóstico"} · {strategyLabels[item.strategy.primary]}</span>
                        <span className="muted block text-sm">{item.diagnosis.summary}</span>
                      </span>
                    </span>
                  </summary>
                  <div className="mt-3 space-y-4 ps-6">
                    <AnalysisResult view={{ latest: item, completed: item, campaign: null }}
                      profileUpdatedAt={profileUpdatedAt} idPrefix={`history-${item.id}`} />
                  </div>
                </details>
              </li>;
            })}
          </ol>}
    </div>
  </details>;
}
