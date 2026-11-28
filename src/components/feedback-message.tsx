import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";

type Tone = "info" | "success" | "error";
const icons = { info: Info, success: CheckCircle2, error: AlertCircle };

/** Região de status ou alerta. `error` usa role="alert"; os demais, role="status". */
export function FeedbackMessage({ tone, children }: { tone: Tone; children: ReactNode }) {
  const Icon = icons[tone];
  return <p className="feedback" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
    <Icon size={17} aria-hidden className="mt-0.5 shrink-0" />
    <span>{children}</span>
  </p>;
}
