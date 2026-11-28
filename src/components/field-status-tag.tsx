import { AlertCircle, CheckCircle2, CircleDashed, Sparkles } from "lucide-react";
import type { FieldStatus } from "@/lib/campaign-ui/promotional-form";

const config: Record<FieldStatus, { label: string; icon: typeof AlertCircle }> = {
  complete: { label: "Preenchido", icon: CheckCircle2 },
  incomplete: { label: "Incompleto", icon: CircleDashed },
  invalid: { label: "Inválido", icon: AlertCircle },
  pending: { label: "Sugerido pela IA · confirmar", icon: Sparkles },
};

/** Estado do campo com texto e ícone, não apenas cor. */
export function FieldStatusTag({ status, id }: { status: FieldStatus; id?: string }) {
  const { label, icon: Icon } = config[status];
  return <span id={id} className="field-status" data-status={status}><Icon size={13} aria-hidden /> {label}</span>;
}
