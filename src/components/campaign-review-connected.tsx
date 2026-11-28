"use client";

import { useRef } from "react";
import { CampaignReviewWorkspace } from "@/components/campaign-review-workspace";
import type { CampaignOutcome } from "@/lib/campaigns/contracts";
import {
  approvalScope, buildApproveInput, buildSaveInput, buildVersionInput, nextApprovalKey, toActionOutcome,
  type ApprovalKey, type ReviewContext,
} from "@/lib/campaign-ui/review-adapter";
import type { ActionOutcome, CampaignReviewView } from "@/lib/campaign-ui/view-models";

type Command = (input: unknown) => Promise<CampaignOutcome>;
/** Server Actions de `@/app/(owner)/campanhas/actions`, recebidas da página do servidor. */
export type CampaignReviewActions = { save: Command; approve: Command; end: Command };

/**
 * Liga a revisão às Server Actions reais. Versão e perfil vêm da leitura do servidor; após sucesso,
 * o workspace recarrega a leitura persistida (router.refresh) em vez de atualizar estado local.
 */
export function ConnectedCampaignReview({ review, context, actions, disclosureHref }: {
  review: CampaignReviewView; context: ReviewContext; actions: CampaignReviewActions; disclosureHref?: string;
}) {
  // Mesma chave enquanto a versão e o perfil forem os mesmos: retentativas não criam outra aprovação.
  const approvalKey = useRef<ApprovalKey | null>(null);

  async function run(command: () => Promise<CampaignOutcome>, uncertain: string): Promise<ActionOutcome> {
    try {
      return toActionOutcome(await command());
    } catch {
      return { ok: false, code: uncertain };
    }
  }

  return <CampaignReviewWorkspace review={review} disclosureHref={disclosureHref}
    onSave={(fields, expectedVersion) => run(() => actions.save(buildSaveInput(context, fields, expectedVersion)), "UNKNOWN")}
    onApprove={async (version, confirmations) => {
      const current = nextApprovalKey(approvalKey.current, approvalScope(context, version), () => crypto.randomUUID());
      approvalKey.current = current;
      const outcome = await run(() => actions.approve(buildApproveInput(context, version, confirmations, current.key)), "NETWORK");
      if (outcome.ok) approvalKey.current = null;
      return outcome;
    }}
    onEnd={() => run(() => actions.end(buildVersionInput(context)), "UNKNOWN")} />;
}
