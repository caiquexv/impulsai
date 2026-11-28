import Link from "next/link";
import { LineChart } from "lucide-react";
import { CampaignIndicators } from "@/components/campaign-indicators";
import { CampaignList } from "@/components/campaign-list";
import { CampaignQr } from "@/components/campaign-qr";
import { CampaignReviewWorkspace } from "@/components/campaign-review-workspace";
import { DisclosureConfirmation } from "@/components/disclosure-confirmation";
import { SYNTHETIC_PUBLIC_URL, syntheticCampaigns, syntheticDraftReview, syntheticIndicators, syntheticLiveReview, syntheticOrganicDraftReview, syntheticConfirmedPromoReview } from "./_fixtures";

export default function PreviewPage() {
  return <>
    <header className="owner-header">
      <div className="shell flex flex-wrap items-center justify-between gap-3 py-4">
        <span className="brand"><span className="brand-icon"><LineChart size={19} aria-hidden /></span>Pré-visualização de componentes</span>
        <nav aria-label="Seções da pré-visualização" className="owner-nav">
          <a href="#lista">Lista</a><a href="#revisao">Revisão</a><a href="#publicada">Publicada</a>
          <a href="#divulgacao">Divulgação</a><a href="#indicadores">Indicadores</a>
          <Link href="/previa/publica">Página pública</Link>
        </nav>
      </div>
    </header>
    <main className="shell workspace space-y-12">
      <p className="feedback" data-tone="info">Esta página mostra componentes das TASKs 005–007 com dados sintéticos fixos. Botões de salvar, aprovar, encerrar, confirmar e registrar estão desabilitados até a integração com o backend; nenhuma campanha é publicada.</p>
      <section id="lista" className="space-y-4">
        <div className="page-heading"><p className="eyebrow">/campanhas</p><h1>Campanhas</h1><p>Rascunhos, campanhas publicadas e encerradas.</p></div>
        <CampaignList campaigns={syntheticCampaigns} />
        <CampaignList campaigns={[]} />
      </section>
      <section id="revisao" className="space-y-4">
        <div className="page-heading"><p className="eyebrow">/campanhas/[campaignId] · rascunho promocional</p><h1>Revisão e aprovação</h1></div>
        <CampaignReviewWorkspace review={syntheticDraftReview} />
        <p className="eyebrow">Proposta promocional com condições confirmadas e salvas (bloqueio do servidor: promoções ainda sem contrato)</p>
        <CampaignReviewWorkspace review={{ ...syntheticConfirmedPromoReview, approvalBlockers: ["PENDING_CONFIRMATIONS"] }} />
        <p className="eyebrow">Rascunho orgânico</p>
        <CampaignReviewWorkspace review={syntheticOrganicDraftReview} />
        <p className="eyebrow">Rascunho com bloqueio informado pelo servidor</p>
        <CampaignReviewWorkspace review={{ ...syntheticDraftReview, approvalBlockers: ["A participação no Comer Fora precisa estar confirmada no perfil."] }} />
      </section>
      <section id="publicada" className="space-y-4">
        <div className="page-heading"><p className="eyebrow">/campanhas/[campaignId] · publicada</p><h1>Campanha no ar</h1></div>
        <CampaignReviewWorkspace review={syntheticLiveReview} disclosureHref="#divulgacao" />
      </section>
      <section id="divulgacao" className="space-y-4">
        <div className="page-heading"><p className="eyebrow">/campanhas/[campaignId]/divulgacao</p><h1>Divulgação e QR Code</h1></div>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
          <section className="panel"><CampaignQr url={SYNTHETIC_PUBLIC_URL} title={syntheticLiveReview.content.title} /></section>
          <div className="space-y-5">
            <DisclosureConfirmation confirmedAt={null} />
            <DisclosureConfirmation confirmedAt="2026-11-20T13:30:00.000Z" />
          </div>
        </div>
      </section>
      <section id="indicadores" className="space-y-4">
        <div className="page-heading"><p className="eyebrow">/painel · seção</p><h1>Indicadores</h1></div>
        <CampaignIndicators indicators={syntheticIndicators} />
        <CampaignIndicators indicators={{ campaignsActivated: 0, firstActivatedAt: null, secondsToFirstActivation: null, disclosureConfirmedAt: null, byOrigin: [] }} />
      </section>
    </main>
  </>;
}
