import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConnectedDisclosureConfirmation } from "@/components/disclosure-confirmation-connected";
import type { DisclosureConfirmation } from "@/components/disclosure-confirmation";

type Props = Parameters<typeof DisclosureConfirmation>[0];
let captured: Props;
vi.mock("@/components/disclosure-confirmation", () => ({
  DisclosureConfirmation: (props: Props) => { captured = props; return null; },
}));

const input = { campaignId: "a4400000-0000-4000-9000-000000000021", expectedVersion: 2 };

describe("confirmação de divulgação ligada à Server Action", () => {
  it("envia a versão exata e traduz sucesso, código do backend e exceção", async () => {
    const action = vi.fn()
      .mockResolvedValueOnce({ ok: true, data: { version: 2, state: "ACTIVE", slug: "s", at: "2026-11-27T13:00:00Z" } })
      .mockResolvedValueOnce({ ok: false, code: "NOT_LIVE" })
      .mockRejectedValueOnce(new Error("rede"));
    renderToStaticMarkup(createElement(ConnectedDisclosureConfirmation, { confirmedAt: null, input, action }));
    expect(await captured.onConfirm!()).toEqual({ ok: true });
    expect(await captured.onConfirm!()).toEqual({ ok: false, code: "NOT_LIVE" });
    expect(await captured.onConfirm!()).toEqual({ ok: false, code: "UNKNOWN" });
    expect(action).toHaveBeenCalledWith(input);
  });
});
