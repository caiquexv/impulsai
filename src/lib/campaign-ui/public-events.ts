// Sequência pública: VIEW pela Server Action e, só depois, os CTAs. Somente tradução de estados;
// token, origem, validade, deduplicação e limites são do backend.
import type { PublicEventInput, PublicEventOutcome } from "@/lib/campaigns/contracts";

export type ViewState = { kind: "pending" } | { kind: "ready" } | { kind: "failed"; code: string };
export type RecordPublicEvent = (input: PublicEventInput) => Promise<PublicEventOutcome>;

/** RECORDED e DUPLICATE habilitam os CTAs; falha ou exceção mantém os CTAs desabilitados. */
export async function recordView(record: RecordPublicEvent, slug: string): Promise<ViewState> {
  try {
    const outcome = await record({ slug, type: "VIEW" });
    return outcome.state === "FAILED" ? { kind: "failed", code: outcome.code } : { kind: "ready" };
  } catch {
    return { kind: "failed", code: "UNAVAILABLE" };
  }
}

/** Nova tentativa manual de VIEW faz sentido apenas quando a falha não é limite de taxa. */
export function canRetryView(state: ViewState): boolean {
  return state.kind === "failed" && state.code !== "RATE_LIMITED";
}
