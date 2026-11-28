"use client";

import Link from "next/link";

export default function OwnerError({ reset }: { reset: () => void }) {
  return <main className="shell workspace">
    <section className="panel space-y-4">
      <h1 className="text-2xl font-semibold">Não foi possível carregar esta área</h1>
      <p className="muted">Confira sua conexão e tente novamente.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="button-primary" onClick={reset}>Tentar novamente</button>
        <Link className="button-secondary" href="/">Voltar ao início</Link>
      </div>
    </section>
  </main>;
}
