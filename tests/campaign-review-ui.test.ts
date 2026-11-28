import { describe, expect, it, vi } from "vitest";
import { CampaignList } from "@/components/campaign-list";
import { CampaignReviewWorkspace } from "@/components/campaign-review-workspace";
import { CampaignKindTag, CampaignStatusBadge } from "@/components/campaign-status-badge";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  failureMessage, formatDateTime, formatRate, fromBrasiliaInput, INTEGRATION_PENDING, kindNotes, safePublicUrl, statusLabels, toBrasiliaInput,
} from "@/lib/campaign-ui/labels";
import { syntheticCampaigns, syntheticConfirmedPromoReview, syntheticDraftReview, syntheticLiveReview, syntheticOrganicDraftReview } from "@/app/previa/_fixtures";
import { buttonAttributes, isDisabled, render } from "./helpers/markup";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("rótulos e formatação", () => {
  it("converte vigência entre ISO e horário de Brasília com offset explícito", () => {
    expect(toBrasiliaInput("2026-11-28T11:00:00.000Z")).toBe("2026-11-28T08:00");
    expect(fromBrasiliaInput("2026-11-28T08:00")).toBe("2026-11-28T08:00:00-03:00");
    expect(Date.parse(fromBrasiliaInput("2026-11-28T08:00")!)).toBe(Date.parse("2026-11-28T11:00:00.000Z"));
    expect(fromBrasiliaInput("")).toBeNull();
    expect(fromBrasiliaInput("28/11/2026")).toBeNull();
  });

  it("não quebra com data inválida vinda do servidor", () => {
    expect(toBrasiliaInput("não é data")).toBe("");
    expect(formatDateTime("não é data")).toBe("Data indisponível");
  });

  it("mostra taxa indisponível sem denominador e mensagem genérica para código desconhecido", () => {
    expect(formatRate(null)).toBe("Indisponível");
    expect(formatRate(0.25)).toMatch(/25\s?%/);
    expect(failureMessage("ALGO_NOVO")).toBe("Não foi possível concluir a operação. Tente novamente.");
    expect(failureMessage("OVERLAP")).toContain("neste período");
  });

  it("aceita somente URLs públicas http(s)", () => {
    expect(safePublicUrl("https://exemplo.invalid/c/abc")).toBe("https://exemplo.invalid/c/abc");
    expect(safePublicUrl("javascript:alert(1)")).toBeNull();
    expect(safePublicUrl("/c/relativo")).toBeNull();
  });
});

describe("lista, selos e tipo de campanha", () => {
  it("rotula todos os estados de exibição e os dois tipos de campanha", () => {
    for (const status of Object.keys(statusLabels) as (keyof typeof statusLabels)[]) {
      expect(render(CampaignStatusBadge, { status })).toContain(statusLabels[status]);
    }
    expect(render(CampaignKindTag, { kind: "ORGANIC" })).toContain("Comunicação orgânica");
    expect(render(CampaignKindTag, { kind: "PROMOTIONAL_PROPOSAL" })).toContain("Proposta promocional");
  });

  it("lista estado, tipo, versão e vigência e oferece caminho no estado vazio", () => {
    const markup = render(CampaignList, { campaigns: syntheticCampaigns });
    expect(markup).toContain("Versão 2");
    expect(markup).toContain('data-kind="PROMOTIONAL_PROPOSAL"');
    expect(markup).toContain('data-kind="ORGANIC"');
    expect(markup).toContain("Horário de Brasília");
    expect(markup.match(/<li/g)).toHaveLength(syntheticCampaigns.length);
    const empty = render(CampaignList, { campaigns: [] });
    expect(empty).toContain("Nenhuma campanha ainda");
    expect(empty).toContain('href="/inteligencia-comercial"');
  });
});

describe("diálogo de confirmação", () => {
  it("sem ação do backend, confirma nada e avisa que nenhuma alteração será registrada", () => {
    const markup = render(ConfirmDialog, {
      triggerLabel: "Abrir", title: "Confirmar?", description: "Descrição", confirmLabel: "Confirmar", pendingLabel: "…",
    });
    expect(markup).toMatch(/<dialog class="confirm-dialog" aria-labelledby="([^"]+)-title" aria-describedby="\1-description">/);
    expect(isDisabled(markup, "Abrir")).toBe(false);
    expect(isDisabled(markup, "Confirmar")).toBe(true);
    expect(buttonAttributes(markup, "Confirmar")).toContain('data-unavailable="true"');
    expect(markup).toContain("Nenhuma alteração será registrada.");
  });

  it("com ação disponível, exige a caixa de reconhecimento antes de confirmar", () => {
    const markup = render(ConfirmDialog, {
      triggerLabel: "Abrir", title: "Confirmar?", description: "Descrição", confirmLabel: "Confirmar", pendingLabel: "…",
      acknowledgement: "Li e concordo", onConfirm: async () => ({ ok: true as const }),
    });
    expect(isDisabled(markup, "Confirmar")).toBe(true);
    expect(buttonAttributes(markup, "Confirmar")).not.toContain("data-unavailable");
    expect(markup).not.toContain(INTEGRATION_PENDING);
    expect(markup).toContain('<input type="checkbox"/><span>Li e concordo</span>');
  });

  it("gatilho bloqueado explica o motivo por aria-describedby", () => {
    const markup = render(ConfirmDialog, {
      triggerLabel: "Abrir", title: "t", description: "d", confirmLabel: "Confirmar", pendingLabel: "…", triggerDisabledReason: "Motivo X",
    });
    const trigger = buttonAttributes(markup, "Abrir");
    expect(trigger).toContain('disabled=""');
    const describedBy = trigger.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(markup).toContain(`id="${describedBy}" class="muted text-sm">Motivo X`);
  });
});

describe("revisão e aprovação", () => {
  it("sem contrato do backend, salvar e aprovar ficam indisponíveis, sem sucesso simulado", () => {
    // Versão com condições completas: o único impedimento restante é a ausência do contrato do backend.
    const markup = render(CampaignReviewWorkspace, { review: { ...syntheticConfirmedPromoReview, approvedVersion: 2 } });
    expect(markup).toContain("Editar rascunho");
    expect(markup).toContain(INTEGRATION_PENDING);
    expect(isDisabled(markup, "Salvar nova versão")).toBe(true);
    expect(buttonAttributes(markup, "Salvar nova versão")).toContain('data-unavailable="true"');
    // Sem respostas explícitas da versão, a aprovação não abre; sem ação, o diálogo também não envia nada.
    expect(isDisabled(markup, "Aprovar e publicar versão 3")).toBe(true);
    expect(markup).toMatch(/<button type="button" class="button-primary" disabled=""[^>]*>Aprovar e publicar<\/button>/);
    expect(markup).toContain("A aprovação da versão 2 não vale para a versão atual.");
    expect(markup).toContain("Revisei o conteúdo, as condições e a vigência da versão 3");
    expect(markup).not.toMatch(/publicada com sucesso|Campanha publicada/);
  });

  it("diferencia proposta promocional e comunicação orgânica", () => {
    const promotional = render(CampaignReviewWorkspace, { review: syntheticDraftReview });
    expect(promotional).toContain(kindNotes.PROMOTIONAL_PROPOSAL);
    expect(promotional).toContain("Benefício sugerido");
    expect(promotional).toContain("<dt>Tipo</dt><dd>Proposta promocional</dd>");
    const organic = render(CampaignReviewWorkspace, { review: syntheticOrganicDraftReview });
    expect(organic).toContain(kindNotes.ORGANIC);
    expect(organic).not.toContain("Benefício sugerido");
    expect(organic).not.toContain(kindNotes.PROMOTIONAL_PROPOSAL);
    expect(organic).toContain("Esta versão ainda não foi aprovada.");
  });

  it("exibe pendências e bloqueios vindos do backend e desabilita a aprovação", () => {
    const blocked = render(CampaignReviewWorkspace, {
      review: { ...syntheticDraftReview, approvalBlockers: ["Participação no Comer Fora não confirmada."] },
      onApprove: async () => ({ ok: true as const }),
    });
    expect(blocked).toContain("Confirmar a quantidade máxima de cortesias por dia");
    expect(blocked).toContain("Participação no Comer Fora não confirmada.");
    expect(blocked).toContain("Resolva os bloqueios indicados antes de aprovar.");
    expect(isDisabled(blocked, "Aprovar e publicar versão 2")).toBe(true);
  });

  it("preenche a vigência em horário de Brasília e limita campos ao schema persistido", () => {
    const markup = render(CampaignReviewWorkspace, { review: syntheticDraftReview });
    expect(markup).toContain('value="2026-11-28T08:00"');
    expect(markup).toMatch(/<input[^>]*maxLength="160"[^>]*name="title"/);
    expect(markup).toMatch(/<textarea name="message"[^>]*maxLength="500"/);
  });

  it("aponta vigência inválida e impede salvar mesmo com ação disponível", () => {
    const markup = render(CampaignReviewWorkspace, {
      review: { ...syntheticDraftReview, endsAt: syntheticDraftReview.startsAt },
      onSave: async () => ({ ok: true as const }),
    });
    expect(markup).toContain("O fim da vigência deve ser posterior ao início.");
    expect(isDisabled(markup, "Salvar nova versão")).toBe(true);
  });

  it("renderiza texto da IA como texto", () => {
    const review = { ...syntheticDraftReview, content: { ...syntheticDraftReview.content, message: "<script>alert(1)</script>" } };
    const markup = render(CampaignReviewWorkspace, { review });
    expect(markup).not.toContain("<script>");
    expect(markup).toContain("&lt;script&gt;");
  });

  it("campanha publicada não é editável e oferece divulgação e encerramento", () => {
    const markup = render(CampaignReviewWorkspace, { review: syntheticLiveReview, disclosureHref: "/campanhas/x/divulgacao" });
    expect(markup).not.toContain("Editar rascunho");
    expect(markup).toContain("Conteúdo publicado");
    expect(markup).toContain('href="/campanhas/x/divulgacao"');
    expect(markup).toContain("Encerrar campanha");
    expect(markup).toContain("O histórico e os indicadores registrados são preservados.");
    const ended = render(CampaignReviewWorkspace, { review: { ...syntheticLiveReview, status: "ENDED" } });
    expect(ended).not.toContain("Encerrar campanha");
    expect(ended).toContain("O histórico permanece registrado.");
  });
});
