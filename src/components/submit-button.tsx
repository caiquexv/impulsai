"use client";

import { useFormStatus } from "react-dom";
import { ArrowRight } from "lucide-react";

export function SubmitButton({ label, pending }: { label: string; pending: string }) {
  const status = useFormStatus();
  return <button type="submit" className="button-primary" disabled={status.pending}>
    {status.pending ? pending : label}<ArrowRight size={18} aria-hidden />
  </button>;
}
