"use client";

import { useState } from "react";
import { RefreshCw, RotateCcw } from "lucide-react";

export function PaymentTransactionActions({
  id,
  amount,
  refundedAmount,
  currency,
  refundable,
}: {
  id: string;
  amount: number;
  refundedAmount: number;
  currency: string;
  refundable: boolean;
}) {
  const remaining = Math.max(amount - refundedAmount, 0);
  const [refundAmount, setRefundAmount] = useState(remaining.toFixed(2));
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState<"reconcile" | "refund" | null>(null);
  const [message, setMessage] = useState<{ error?: boolean; text: string } | null>(null);

  async function act(action: "reconcile" | "refund") {
    setPending(action);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/payments/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, amount: Number(refundAmount), confirmation }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.error || "Payment action failed.");
      setMessage({ text: payload.message || "Payment updated." });
      window.setTimeout(() => window.location.reload(), 500);
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "Payment action failed." });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-950">Stripe reconciliation</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">Read the checkout session and payment intent again, then update this ledger record.</p>
        <button type="button" disabled={pending !== null} onClick={() => void act("reconcile")} className="mt-3 inline-flex h-9 items-center gap-2 rounded-md border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <RefreshCw className="h-4 w-4" />
          {pending === "reconcile" ? "Reconciling..." : "Reconcile with Stripe"}
        </button>
      </div>
      <div className="rounded-lg border border-red-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-950">Transaction refund</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">Remaining refundable amount: {remaining.toFixed(2)} {currency}. Subscription invoice refunds stay in Stripe.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-600">Amount
            <input type="number" min="0.01" max={remaining} step="0.01" value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} className="mt-1 h-9 w-full rounded-md border border-slate-200 px-3 text-sm" />
          </label>
          <label className="text-xs font-semibold text-slate-600">Type REFUND
            <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-1 h-9 w-full rounded-md border border-slate-200 px-3 text-sm" />
          </label>
        </div>
        <button type="button" disabled={!refundable || remaining <= 0 || confirmation !== "REFUND" || pending !== null} onClick={() => void act("refund")} className="mt-3 inline-flex h-9 items-center gap-2 rounded-md bg-red-600 px-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
          <RotateCcw className="h-4 w-4" />
          {pending === "refund" ? "Refunding..." : "Issue refund"}
        </button>
      </div>
      {message ? <div className={`rounded-md border px-3 py-2 text-sm ${message.error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{message.text}</div> : null}
    </div>
  );
}
