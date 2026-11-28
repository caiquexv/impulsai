import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { OwnerNavigation } from "@/components/owner-navigation";
import { ProfileForm } from "@/components/profile-form";
import { commercialProfile, initialProfile, profileSubmission, requiredProfileText } from "@/lib/commercial/contracts";

const navigation = vi.hoisted(() => ({ pathname: "/painel" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname, useRouter: () => ({}) }));
vi.mock("@/app/actions", () => ({ endSession: vi.fn(), submitProfile: vi.fn() }));

it("marca respostas obrigatórias e preserva campos opcionais no cadastro e na edição", () => {
  const initial = initialProfile();
  for (const mode of ["manual", "edit"] as const) {
    const journey = mode === "manual" ? { mode } : { mode, updatedAt: "2026-11-25T12:00:00.000Z" };
    const markup = renderToStaticMarkup(createElement(ProfileForm, { initial, journey }));
    expect(markup).toContain("Os campos marcados com * são obrigatórios.");
    for (const name of Object.keys(requiredProfileText)) {
      expect(markup.match(new RegExp(`<input[^>]+id="${name}"[^>]*>`))?.[0]).toContain('required=""');
    }
    expect(markup.match(/<input[^>]+id="delivery_ticket_cents"[^>]*>/)?.[0]).not.toContain('required');
    expect(markup).toContain('aria-describedby="delivery_ticket_cents-help"');
    expect(markup).toContain("Ex.: R$ 75,00 por pedido no delivery.");
    for (const name of ["comerFora", "dineIn"]) {
      expect(markup.match(new RegExp(`<select[^>]+id="${name}"[^>]*>`))?.[0]).toContain('required=""');
    }
    expect(markup).toMatch(/<option value=""[^>]*selected=""[^>]*>Selecione uma resposta/);
    expect(markup).not.toContain('id="dine_in_ticket_cents"');
  }
  for (const key of Object.keys(requiredProfileText)) {
    expect(commercialProfile.safeParse({ ...initial, name: "Restaurante", category: "Cozinha", [key]: "" }).success).toBe(false);
  }
  const incomplete = { ...initial, name: "Restaurante", category: "Cozinha" };
  expect(commercialProfile.safeParse(incomplete).success).toBe(true);
  expect(profileSubmission.safeParse({ mode: "partner", profile: incomplete, partnerId: "bistro", scenarioVersion: 1, confirmed: false }).success).toBe(false);
});

it("destaca apenas a página correspondente e oferece encerrar sessão durante o onboarding", () => {
  navigation.pathname = "/meu-restaurante/edicao";
  const markup = renderToStaticMarkup(createElement(OwnerNavigation, { complete: true }));
  // O item ativo pode conter o ícone decorativo (aria-hidden) antes do rótulo.
  expect(markup).toMatch(/<a[^>]*aria-current="page"[^>]*>(?:<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>\s*)?Meu restaurante<\/a>/);
  expect(markup.match(/aria-current="page"/g)).toHaveLength(1);
  expect(renderToStaticMarkup(createElement(OwnerNavigation, { complete: false }))).toContain("Encerrar sessão");
});
