// Conferência do formato dos indicadores agregados no backend (RPC campaign_indicators).
// Não calcula, soma nem completa valores: formato inesperado vira "indisponível", nunca zero.
import { z } from "zod";
import type { CampaignIndicatorsView, RouteData } from "./view-models";

const count = z.number().int().min(0);
const rate = z.number().min(0).nullable();
const instant = z.string().refine((value) => !Number.isNaN(Date.parse(value))).nullable();

const indicatorsSchema = z.object({
  campaignsActivated: count,
  firstActivatedAt: instant,
  disclosureConfirmedAt: instant,
  // Validado por campo em `firstActivationSeconds`: um valor incoerente torna só esta métrica indisponível.
  secondsToFirstActivation: z.unknown(),
  byOrigin: z.array(z.object({
    origin: z.enum(["LIVE_DEMO", "SYNTHETIC"]),
    views: count, comerForaInterest: count, returnIntent: count, interestRate: rate, returnRate: rate,
  })),
});

/** Indicadores do proprietário, ou estado indisponível (sem sessão, erro de leitura ou formato inválido). */
export type IndicatorsResult = RouteData<CampaignIndicatorsView> | { state: "unavailable" };

export function toIndicatorsResult(data: unknown): IndicatorsResult {
  if (data === null || data === undefined) return { state: "unavailable" };
  const parsed = indicatorsSchema.safeParse(data);
  if (!parsed.success) return { state: "unavailable" };
  const { secondsToFirstActivation, ...rest } = parsed.data;
  return { state: "ready", data: { ...rest, secondsToFirstActivation: firstActivationSeconds(secondsToFirstActivation, rest.firstActivatedAt) } };
}

/**
 * Tempo entre a conclusão do onboarding e a primeira ativação, como calculado pelo servidor.
 * Sem primeira ativação, ou com valor ausente, negativo ou não numérico, a métrica é indisponível:
 * nada é completado nem convertido em zero. Zero só aparece quando o servidor devolve zero com uma ativação válida.
 */
export function firstActivationSeconds(seconds: unknown, firstActivatedAt: string | null): number | null {
  if (firstActivatedAt === null) return null;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}
