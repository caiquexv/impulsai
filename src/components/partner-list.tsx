"use client";

import Link from "next/link";
import { ClipboardPenLine } from "lucide-react";
import { useState } from "react";
import type { PartnerProfile } from "@/lib/commercial/contracts";
import { formatCents, statusLabel } from "@/lib/commercial/format";

export function PartnerList({ partners }: { partners: PartnerProfile[] }) {
  const [selected, setSelected] = useState<string>();
  const selection = partners.find((partner) => partner.id === selected);
  return <div className="space-y-5">
    <fieldset>
      <legend className="sr-only">Restaurantes fictícios disponíveis</legend>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {partners.map((partner) => <label key={partner.id} className="partner-card">
          <span className="flex items-start gap-3">
            <input type="radio" name="partner" checked={selected === partner.id} onChange={() => setSelected(partner.id)} />
            <span><strong className="block text-lg">{partner.name}</strong><span className="muted text-sm">{partner.category}</span></span>
          </span>
          <span className="muted block text-sm">{partner.summary}</span>
          <span className="muted block text-xs">Dados simulados para demonstração</span>
          <span className="block text-sm">
            Delivery: {partner.delivery_partner ? "Sim" : "Não"} · Comer Fora no cenário: {statusLabel[partner.comer_fora]}<br />
            Tíquete de delivery: {formatCents(partner.delivery_ticket_cents)}
          </span>
        </label>)}
        <Link href="/onboarding/revisao" className="partner-card no-underline">
          <span className="flex items-start gap-3">
            <ClipboardPenLine size={18} aria-hidden className="accent mt-1 shrink-0" />
            <span><strong className="block text-lg">Cadastrar meu restaurante</strong><span className="muted text-sm">Preencher o perfil manualmente</span></span>
          </span>
          <span className="muted block text-sm">Use quando quiser informar os dados de outro restaurante, sem os exemplos da demonstração.</span>
        </Link>
      </div>
    </fieldset>
    {!partners.length && <p className="muted text-sm" role="status">Os exemplos da demonstração estão indisponíveis. O cadastro manual continua disponível.</p>}
    <div className="flex flex-wrap items-center gap-3">
      {selection && <Link className="button-primary" href={`/onboarding/revisao?parceiro=${selection.id}`}>
        Revisar dados de {selection.name}
      </Link>}
      <Link className="button-secondary" href="/onboarding">Voltar às opções</Link>
    </div>
  </div>;
}
