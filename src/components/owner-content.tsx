"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function OwnerContent({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function hideSnapshot(event: PageTransitionEvent) {
      if (event.persisted && content.current) content.current.hidden = true;
    }
    function revalidateSnapshot(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pagehide", hideSnapshot);
    window.addEventListener("pageshow", revalidateSnapshot);
    return () => {
      window.removeEventListener("pagehide", hideSnapshot);
      window.removeEventListener("pageshow", revalidateSnapshot);
    };
  }, []);

  return <div ref={content} data-owner-content>{children}</div>;
}
