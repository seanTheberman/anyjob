import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth/admin";
import { Suspense } from "react";
import { Banknote, Download } from "lucide-react";
import { AdminShell } from "../_components/AdminShell";
import Link from "next/link";
import { AdminButtonLink } from "../_components/AdminPrimitives";
import { getAdminPaymentTransactions } from "../_lib/admin-live-data";

export const dynamic = "force-dynamic";

async function PaymentReview() {
  await requireAdmin();
  const {data, error} = await (createAdminSupabaseClient() as any).rpc("payment_review_summary");
  return <section className="mb-4 rounded-lg border bg-white p-4 text-sm">
    <h2 className="font-semibold">Reconciliation and notification handoff</h2>
    {error || !data ? <p>Review counts unavailable.</p> : <>
      <p>Paid webhook failures with no receipt · {data.unmatched} | Receipts requiring review · {data.review}</p>
      <p>Awaiting handoff · {data.pending} | Awaiting handler · {data.unaccepted} | Dead letters · {data.dead}</p>
      <p className="text-slate-600">Covers recorded failures and linked dispatches only. Check Stripe delivery history for missing events.</p>
    </>}
  </section>;
}

async function PaymentsContent() {
  const payments = await getAdminPaymentTransactions().catch(() => null);
  if (!payments) return <p role="alert">Payment records unavailable. Please retry.</p>;

  return payments.length ? (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-3">Reference</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Refunded</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Action</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {payments.map((payment) => (
              <tr key={payment.id}>
                <td className="px-4 py-3 font-mono text-xs text-slate-600">{payment.reference.slice(0, 24)}</td>
                <td className="px-4 py-3 font-medium text-slate-900">{payment.kind.replaceAll("_", " ")}</td>
                <td className="px-4 py-3">{new Intl.NumberFormat("en-GB", { style: "currency", currency: payment.currency }).format(payment.amount)}</td>
                <td className="px-4 py-3">{new Intl.NumberFormat("en-GB", { style: "currency", currency: payment.currency }).format(payment.refundedAmount)}</td>
                <td className="px-4 py-3 capitalize">
                  {payment.status.replaceAll("_", " ")}
                  {payment.metadata.reconciliation_required === true && payment.refundedAmount < payment.amount ? (
                    <span className="mt-1 block text-xs font-semibold text-red-700">Booking not confirmed: review required</span>
                  ) : null}
                </td>
                <td className="px-4 py-3"><Link href={`/admin/payments/${payment.id}`} className="font-semibold text-red-700 hover:text-red-800">Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  ) : (
    <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
      No Stripe transaction ledger entries found yet. New booking tokens, shift escrow payments, and plan subscriptions will appear here after successful checkout.
    </div>
  );
}

export default function AdminPaymentsPage() {
  return (
    <AdminShell
      title="Payments"
      description="Review booking tokens, refunds, subscriptions, failed charges, and direct-payment reconciliation."
      actions={
        <>
          <AdminButtonLink href="/api/admin/export?kind=payments">
            <Download className="h-4 w-4" />
            Export ledger
          </AdminButtonLink>
          <AdminButtonLink href="/admin/settings">
            <Banknote className="h-4 w-4" />
            Payment settings
          </AdminButtonLink>
        </>
      }
    >
      <div className="mb-4 border-l-4 border-amber-400 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
        Refunds and reconciliation must target a specific Stripe transaction. Bulk controls are hidden until transaction-level actions and confirmation are available.
      </div>
      <Suspense fallback={<div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">Loading payments...</div>}>
        <PaymentReview />
        <PaymentsContent />
      </Suspense>
    </AdminShell>
  );
}
