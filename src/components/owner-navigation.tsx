"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { ClipboardList, LayoutDashboard, LogOut, Megaphone, Sparkles, Store } from "lucide-react";
import { endSession } from "@/app/actions";

const links = [
  { href: "/painel", label: "Visão geral", Icon: LayoutDashboard },
  { href: "/meu-restaurante", label: "Meu restaurante", Icon: Store },
  { href: "/inteligencia-comercial", label: "Inteligência comercial", Icon: Sparkles },
  { href: "/diagnosticos", label: "Diagnósticos", Icon: ClipboardList },
  { href: "/campanhas", label: "Campanhas", Icon: Megaphone },
];

export function OwnerNavigation({ complete }: { complete: boolean }) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  function openConfirmation() {
    setFailed(false);
    dialog.current?.showModal();
    cancel.current?.focus();
  }

  async function confirmLogout() {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setFailed(false);
    try {
      if (await endSession() === "signed_out") {
        dialog.current?.closest<HTMLElement>("[data-owner-content]")?.setAttribute("hidden", "");
        window.location.replace("/");
        return;
      }
    } catch {
      // A sessão pode ser encerrada novamente se a solicitação falhar.
    }
    submitting.current = false;
    setPending(false);
    setFailed(true);
  }

  return <>
    <nav aria-label="Área do restaurante" className="owner-nav">
      {complete && links.map(({ href, label, Icon }) => (
        <Link key={href} href={href}
          aria-current={pathname === href || pathname.startsWith(href + "/") ? "page" : undefined}>
          <Icon size={16} aria-hidden /> {label}
        </Link>
      ))}
      <button type="button" className="owner-logout" onClick={openConfirmation}>
        <LogOut size={17} aria-hidden /> Encerrar sessão
      </button>
    </nav>

    <dialog ref={dialog} className="logout-dialog" aria-labelledby="logout-title" aria-describedby="logout-description"
      onCancel={(event) => { if (submitting.current) event.preventDefault(); }}>
      <h2 className="text-xl font-semibold" id="logout-title">Encerrar esta sessão?</h2>
      <p className="muted mt-3" id="logout-description">
        Esta é uma conta temporária da demonstração. Ao encerrar a sessão, você perde o acesso ao perfil anônimo atual.
        Você poderá iniciar uma nova experiência e selecionar outro restaurante.
      </p>
      {failed && <p className="notice mt-4" role="alert">Não foi possível encerrar a sessão. Tente novamente.</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button ref={cancel} type="button" className="button-secondary" disabled={pending}
          onClick={() => dialog.current?.close()}>Cancelar</button>
        <button type="button" className="button-primary" disabled={pending} onClick={confirmLogout}>
          {pending ? "Encerrando…" : "Encerrar sessão"}
        </button>
      </div>
    </dialog>
  </>;
}
