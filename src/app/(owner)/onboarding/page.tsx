import Link from "next/link";
import { ArrowRight, ClipboardPenLine, Store } from "lucide-react";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/supabase/session";
import { getCommercialContext } from "@/lib/commercial/restaurants";

export default async function ChooseJourney() {
  const { client, user } = await requireOwner();
  if (await getCommercialContext(client, user.id)) redirect("/painel");

  return <main className="shell workspace">
    <div className="page-heading">
      <h1>Como você quer começar?</h1>
      <p>Escolha como fornecer o perfil comercial de um restaurante parceiro no cenário da demonstração.</p>
    </div>
    <div className="grid gap-5 md:grid-cols-2">
      <section className="panel grid content-start gap-4">
        <Store className="accent" aria-hidden />
        <h2 className="text-xl font-semibold">Importar perfil de parceiro</h2>
        <p className="muted">Selecione um parceiro fictício e revise as informações já disponíveis no catálogo da integração simulada.</p>
        <Link className="button-primary w-fit" href="/onboarding/parceiros">Selecionar perfil no catálogo <ArrowRight size={17} aria-hidden /></Link>
      </section>
      <section className="panel grid content-start gap-4">
        <ClipboardPenLine className="accent" aria-hidden />
        <h2 className="text-xl font-semibold">Preencher perfil manualmente</h2>
        <p className="muted">Use esta opção quando os dados do parceiro estiverem indisponíveis, incompletos ou precisarem de contexto adicional.</p>
        <Link className="button-secondary w-fit" href="/onboarding/revisao">Abrir formulário manual <ArrowRight size={17} aria-hidden /></Link>
      </section>
    </div>
    <p className="muted mt-6 text-sm">As duas opções simulam perfis de parceiros. Use somente dados fictícios ou públicos, sem informações pessoais ou confidenciais.</p>
  </main>;
}
