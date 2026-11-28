import type { RouteData } from "@/lib/campaign-ui/view-models";

/** Estado das rotas reais antes da integração: nenhuma leitura é feita e nada é simulado. */
export const PENDING_INTEGRATION = { state: "pending-integration" } as const satisfies RouteData<never>;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Filtro de formato do parâmetro da rota (ID de campanha e slug público são UUIDs).
 * Não autoriza nada: o backend continua verificando propriedade e disponibilidade.
 */
export function isUuidParam(value: string): boolean { return uuid.test(value); }

export const campaignsHref = "/campanhas";
export function campaignHref(campaignId: string): string { return `/campanhas/${campaignId}`; }
export function disclosureHref(campaignId: string): string { return `/campanhas/${campaignId}/divulgacao`; }
