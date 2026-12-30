"use client";
import { useState } from "react";
import { useBookingFees } from "@/hooks/useBookingFees";
import { formatMoney } from "@/lib/booking-token";

export function ConnectionPass() {
  const fees = useBookingFees();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!fees || (fees.country && fees.country !== "IE")) return null;
  const { rules, expiresAt } = fees;
  async function buy() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/payments/connection-pass", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ annualCents: rules.annualCents }),
      });
      if (response.status === 401) {
        window.location.href = "/login?redirect=/pricing";
        return;
      }
      const body = await response.json();
      if (!response.ok || !body.checkoutUrl) throw new Error(body.error || "Checkout unavailable.");
      window.location.assign(body.checkoutUrl);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <section className="mx-auto mb-8 max-w-6xl rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="text-xl font-bold text-slate-950">Ireland connection pass</h2>
      <p className="my-2 text-slate-700">
        Skip connection fees for one year. The {rules.rateBps / 100}% platform fee still applies. Pay the
        provider directly. No automatic renewal.
      </p>
      <details className="my-4 max-w-md text-sm">
        <summary className="cursor-pointer font-semibold">Standard connection fees</summary>
        {rules.bands.map((b) => (
          <div className="flex justify-between border-b py-2" key={b.from}>
            <span>Jobs from {formatMoney(b.from / 100)}</span>
            <strong>{formatMoney(b.fee / 100)}</strong>
          </div>
        ))}
      </details>
      {expiresAt ? (
        <strong className="text-green-800">
          Active until {new Date(expiresAt).toLocaleDateString("en-IE")}
        </strong>
      ) : new URLSearchParams(window.location.search).get("pass") === "pending" ? (
        <p>Payment confirmation pending. Check with support before paying again.</p>
      ) : (
        <button
          className="rounded-full bg-red-600 px-5 py-3 font-bold text-white"
          disabled={busy}
          onClick={buy}
        >
          {busy ? "Opening checkout…" : `Buy one year for ${formatMoney(rules.annualCents / 100)}`}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
