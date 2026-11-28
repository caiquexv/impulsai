"use client";

import { RouteError } from "@/components/route-error";

export default function CampaignsError({ reset }: { reset: () => void }) {
  return <RouteError title="Não foi possível carregar as campanhas" reset={reset} backHref="/painel" backLabel="Ir para a visão geral" />;
}
