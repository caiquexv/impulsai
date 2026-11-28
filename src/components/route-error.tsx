"use client";

import Link from "next/link";

/** Falha de leitura: mensagem genérica (o backend usa categorias fixas), sem detalhes do banco. */
export function RouteError({ title, reset, backHref, backLabel }: {
  title: string; reset: () => void; backHref: string; backLabel: string;
}) {
  return <main className="shell workspace">
    <section className="panel space-y-4" role="alert" aria-labelledby="route-error-title">
      <h1 id="route-error-title" className="text-2xl font-semibold">{title}</h1>
      <p className="muted">Nenhuma alteração foi feita. Confira sua conexão e tente carregar novamente.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="button-primary" onClick={reset}>Tentar novamente</button>
        <Link className="button-secondary" href={backHref}>{backLabel}</Link>
      </div>
    </section>
  </main>;
}
