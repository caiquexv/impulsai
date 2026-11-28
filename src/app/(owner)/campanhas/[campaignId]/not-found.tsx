import Link from "next/link";

export default function CampaignNotFound() {
  return <main className="shell workspace">
    <section className="panel space-y-4">
      <h1 className="text-2xl font-semibold">Campanha não encontrada</h1>
      <p className="muted">Ela não existe ou não pertence ao restaurante desta sessão.</p>
      <Link className="button-secondary" href="/campanhas">Ver campanhas</Link>
    </section>
  </main>;
}
