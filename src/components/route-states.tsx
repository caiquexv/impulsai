import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, PlugZap } from "lucide-react";

/** Integração pendente: deixa explícito que não há dados reais nem ações disponíveis nesta versão. */
export function PendingIntegrationPanel({ title, children, headingLevel = 2 }: {
  title: string; children?: ReactNode; headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return <section className="panel space-y-3" aria-labelledby="pending-integration-title" data-state="pending-integration">
    <Heading id="pending-integration-title" className="flex items-center gap-2 text-xl font-semibold">
      <PlugZap size={20} aria-hidden /> {title}
    </Heading>
    <p className="muted">Os dados reais desta área ainda não estão conectados nesta versão. Nenhuma informação fictícia é exibida e nenhuma ação é registrada.</p>
    {children}
  </section>;
}

export function RouteLoading({ label }: { label: string }) {
  return <main className="shell workspace">
    <div className="panel space-y-3">
      <p role="status" className="font-semibold">{label}</p>
      <span className="skeleton-line w-2/3" aria-hidden />
      <span className="skeleton-line w-1/2" aria-hidden />
    </div>
  </main>;
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="muted inline-flex items-center gap-1 text-sm font-semibold hover:text-(--red)">
    <ArrowLeft size={16} aria-hidden /> {children}
  </Link>;
}
