"use client";

import { useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";

export function BusinessPlanCheckoutButton({ planId, label, isFree, featured }: {
  planId: string;
  label: string;
  isFree: boolean;
  featured?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startCheckout() {
    if (pending) return;
    if (isFree) {
      window.location.href = "/dashboard/business";
      return;
    }
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/payments/business-plan-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId }),
        signal: AbortSignal.timeout(25000),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.href = "/login?redirect=/pricing";
        return;
      }
      if (response.status === 403) {
        window.location.href = "/register-business";
        return;
      }
      if (!response.ok || !payload.checkoutUrl) {
        setError(payload.error || "Could not start checkout.");
        return;
      }
      window.location.href = payload.checkoutUrl;
    } catch {
      setError("Checkout is temporarily unavailable. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return <div>
    <button type="button" onClick={startCheckout} disabled={pending}
      className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition disabled:opacity-60 ${featured ? "bg-red-600 text-white hover:bg-red-700" : "bg-slate-950 text-white hover:bg-slate-800"}`}>
      {pending ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <ArrowRight className="h-4 w-4 shrink-0" />}
      {pending ? "Opening checkout..." : label}
    </button>
    {error ? <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p> : null}
  </div>;
}
