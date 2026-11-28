import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { FlaskConical } from "lucide-react";

export const metadata: Metadata = { title: "Pré-visualização · ImpulsAÍ", robots: { index: false, follow: false } };

/** Pré-visualização de componentes com dados sintéticos. Indisponível em produção. */
export default function PreviewLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return <>
    <p className="preview-banner" role="note">
      <FlaskConical size={16} aria-hidden /> Dados sintéticos de pré-visualização. Nenhuma ação desta página chama o backend.
    </p>
    {children}
  </>;
}
