import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CampaignIndicators } from "@/components/campaign-indicators";
import { syntheticIndicators } from "@/app/previa/_fixtures";

const render = (indicators: typeof syntheticIndicators) => renderToStaticMarkup(createElement(CampaignIndicators, { indicators }));

it("exibe só os eventos registrados pela página pública e as taxas do backend", () => {
  const markup = render(syntheticIndicators);
  expect(markup).toContain("Registrados na demonstração");
  expect(markup).not.toContain("Dados sintéticos");
  expect(markup).not.toContain('data-origin="SYNTHETIC"');
  expect(markup).toMatch(/33,3\s?%/);
  expect(markup).toContain("1 h 30 min");
  expect(markup).toContain("Confirmada em");
  expect(markup).toContain("não comprova leitura do QR");
});

it("estado sem campanhas não inventa valores", () => {
  const markup = render({ campaignsActivated: 0, firstActivatedAt: null, secondsToFirstActivation: null, disclosureConfirmedAt: null, byOrigin: [] });
  expect(markup).toContain("Nenhuma interação registrada ainda.");
  expect(markup).toContain("Não confirmada");
  expect(markup).not.toContain("%");
});

it("taxa sem denominador aparece como indisponível", () => {
  const markup = render({ ...syntheticIndicators, byOrigin: [{ origin: "LIVE_DEMO", views: 0, comerForaInterest: 0, returnIntent: 0, interestRate: null, returnRate: null }] });
  expect(markup).toContain("Indisponível");
  expect(markup).not.toContain("%");
});
