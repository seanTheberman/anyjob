"use client";
import { useEffect, useState } from "react";
import type { FeeContext } from "@/lib/booking-token";

export function useBookingFees() {
  const [fees, setFees] = useState<FeeContext | null>(null);
  useEffect(() => {
    let controller: AbortController;
    function refresh() {
      controller?.abort();
      controller = new AbortController();
      fetch("/api/booking-fees", { cache: "no-store", signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then(setFees)
        .catch((e) => {
          if (e.name !== "AbortError") setFees(null);
        });
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return fees;
}
