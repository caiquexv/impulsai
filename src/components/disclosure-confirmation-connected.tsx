"use client";

import { DisclosureConfirmation } from "@/components/disclosure-confirmation";
import type { CampaignOutcome, CampaignVersionInput } from "@/lib/campaigns/contracts";
import { toActionOutcome } from "@/lib/campaign-ui/review-adapter";

/**
 * Confirmação de divulgação ligada à Server Action `confirmInStoreDisclosure`. A versão vem da leitura do
 * servidor; repetir a confirmação conserva o primeiro registro (regra do backend).
 */
export function ConnectedDisclosureConfirmation({ confirmedAt, unavailableReason, input, action }: {
  confirmedAt: string | null; unavailableReason?: string; input: CampaignVersionInput;
  action: (input: unknown) => Promise<CampaignOutcome>;
}) {
  return <DisclosureConfirmation confirmedAt={confirmedAt} unavailableReason={unavailableReason}
    onConfirm={async () => {
      try {
        return toActionOutcome(await action(input));
      } catch {
        return { ok: false, code: "UNKNOWN" };
      }
    }} />;
}
