"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Sparkles } from "lucide-react";
import { generateCommercialAnalysis } from "@/app/(owner)/inteligencia-comercial/actions";
import { analysisFailureMessage, type AnalysisFailureCategory, type FailureCode } from "@/lib/agent/status";

export function AnalysisControl({ running, lastError }: { running: boolean; lastError: FailureCode | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [received, setReceived] = useState<"COMPLETED" | "RUNNING" | null>(null);
  const [error, setError] = useState<FailureCode | null>(null);
  const [failureCategory, setFailureCategory] = useState<AnalysisFailureCategory | undefined>(undefined);
  const [requested, setRequested] = useState(false);
  const key = useRef<string | null>(null);
  const pendingRef = useRef(false);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => router.refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [router, running]);

  async function generate() {
    if (pendingRef.current || running) return;
    pendingRef.current = true;
    setPending(true);
    setRequested(true);
    setReceived(null);
    setError(null);
    setFailureCategory(undefined);
    key.current ??= crypto.randomUUID();
    try {
      const outcome = await generateCommercialAnalysis({ idempotencyKey: key.current });
      if (outcome.state === "FAILED") {
        setError(outcome.code);
        setFailureCategory(outcome.failureCategory);
        if (outcome.code !== "PERSISTENCE_FAILED") key.current = null;
      } else {
        setReceived(outcome.state);
        if (outcome.state === "COMPLETED") key.current = null;
      }
    } catch {
      setError("PERSISTENCE_FAILED");
    } finally {
      pendingRef.current = false;
      setPending(false);
      router.refresh();
    }
  }

  const busy = pending || running;
  const message = error ?? (!requested || received === "RUNNING" ? lastError : null);
  return <div className="space-y-3">
    <button className="button-primary button-lg" type="button" onClick={generate} disabled={busy} aria-busy={busy || undefined}>
      <Sparkles size={17} aria-hidden /> {busy ? "Analisando…" : "Gerar análise comercial"}
    </button>
    {busy && <p className="muted flex items-center gap-2 text-sm" role="status"><LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" />Análise em andamento.</p>}
    {!busy && message && <p className="notice text-sm" role="alert">{analysisFailureMessage(message, error ? failureCategory : undefined)}</p>}
  </div>;
}
