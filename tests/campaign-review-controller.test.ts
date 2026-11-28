import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectedCampaignReview } from "@/components/campaign-review-connected";
import type { CampaignReviewWorkspace } from "@/components/campaign-review-workspace";
import { reviewContext, toReviewView } from "@/lib/campaign-ui/review-adapter";
import { backendOrganicReview, campaignId, profileUpdatedAt } from "./helpers/backend-review";

type WorkspaceProps = Parameters<typeof CampaignReviewWorkspace>[0];
let captured: WorkspaceProps;
vi.mock("@/components/campaign-review-workspace", () => ({
  CampaignReviewWorkspace: (props: WorkspaceProps) => { captured = props; return null; },
}));

const confirmations = { contentReviewed: true, resourcesConfirmed: true, windowReviewed: true, noIncrementalCost: true } as const;
const fields = { title: "T", message: "M", placement: "P", staffGuidance: "S", startsAt: "2026-11-28T08:00:00-03:00", endsAt: "2026-12-05T08:00:00-03:00" };
const actions = { save: vi.fn(), approve: vi.fn(), end: vi.fn() };

function mount(version = 1) {
  const review = { ...backendOrganicReview, version };
  renderToStaticMarkup(createElement(ConnectedCampaignReview, { review: toReviewView(review), context: reviewContext(review), actions }));
  return captured;
}

beforeEach(() => vi.clearAllMocks());

describe("ligação da revisão às Server Actions", () => {
  it("salva com versão e perfil da leitura e devolve o código do backend", async () => {
    actions.save.mockResolvedValue({ ok: false, code: "VERSION_CONFLICT" });
    const props = mount();
    expect(await props.onSave!(fields, 1)).toEqual({ ok: false, code: "VERSION_CONFLICT" });
    expect(actions.save).toHaveBeenCalledWith({ campaignId, expectedVersion: 1, expectedProfileUpdatedAt: profileUpdatedAt, edits: fields });
  });

  it("retentativa de aprovação reutiliza a mesma chave; sucesso libera nova chave", async () => {
    actions.approve.mockRejectedValueOnce(new Error("rede")).mockResolvedValueOnce({ ok: false, code: "OVERLAP" })
      .mockResolvedValueOnce({ ok: true, data: { version: 1, state: "ACTIVE", slug: "s", at: "2026-11-28T11:00:00Z" } })
      .mockResolvedValueOnce({ ok: false, code: "IDEMPOTENCY_CONFLICT" });
    const props = mount();
    expect(await props.onApprove!(1, confirmations)).toEqual({ ok: false, code: "NETWORK" });
    expect(await props.onApprove!(1, confirmations)).toEqual({ ok: false, code: "OVERLAP" });
    expect(await props.onApprove!(1, confirmations)).toEqual({ ok: true });
    await props.onApprove!(1, confirmations);
    const keys = actions.approve.mock.calls.map(([input]) => input.idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[1]).toBe(keys[2]);
    expect(keys[3]).not.toBe(keys[2]);
    expect(actions.approve.mock.calls[0][0]).toMatchObject({ campaignId, version: 1, accepted: true, expectedProfileUpdatedAt: profileUpdatedAt, confirmations });
  });

  it("encerra a versão exata e trata exceção como falha, nunca como sucesso", async () => {
    actions.end.mockRejectedValue(new Error("timeout"));
    const props = mount(3);
    expect(await props.onEnd!()).toEqual({ ok: false, code: "UNKNOWN" });
    expect(actions.end).toHaveBeenCalledWith({ campaignId, expectedVersion: 3 });
  });
});
