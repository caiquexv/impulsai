"use client";

import { useState } from "react";
import { Check, Copy, Printer } from "lucide-react";

export function QrActions({ url }: { url: string }) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  }

  return <>
    <button type="button" className="button-primary" onClick={() => window.print()}>
      <Printer size={17} aria-hidden /> Imprimir
    </button>
    <button type="button" className="button-secondary" onClick={copyLink}>
      {copy === "copied" ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />}
      {copy === "copied" ? "Link copiado" : "Copiar link"}
    </button>
    <span className="sr-only" role="status">
      {copy === "copied" ? "Link copiado." : copy === "failed" ? "Não foi possível copiar. Selecione o link e copie manualmente." : ""}
    </span>
    {copy === "failed" && <p className="muted w-full text-sm" aria-hidden>Não foi possível copiar. Selecione o link e copie manualmente.</p>}
  </>;
}
