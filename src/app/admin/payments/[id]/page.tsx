import { notFound } from "next/navigation";

import { AdminShell } from "../../_components/AdminShell";
import { getAdminPaymentTransaction } from "../../_lib/admin-live-data";
import { PaymentTransactionActions } from "./PaymentTransactionActions";

export const dynamic = "force-dynamic";

export default async function AdminPaymentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const payment = await getAdminPaymentTransaction(id);
  if (!payment) notFound();
  const money = (value: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: payment.currency }).format(value);
  const details = [
    ["Type", payment.kind.replaceAll("_", " ")],
    ["Status", payment.status.replaceAll("_", " ")],
    ["Amount", money(payment.amount)],
    ["Refunded", money(payment.refundedAmount)],
    ["Source", payment.sourceId || "Not set"],
    ["User", payment.userId || "Not set"],
    ["Counterparty", payment.counterpartyUserId || "Not set"],
    ["Checkout session", payment.checkoutSessionId || "Not set"],
    ["Payment intent", payment.paymentIntentId || "Not set"],
    ["Charge", payment.chargeId || "Not set"],
    ["Subscription", payment.subscriptionId || "Not set"],
    ["Latest refund", payment.refundId || "Not set"],
    ["Reconciled", payment.reconciledAt ? new Date(payment.reconciledAt).toLocaleString() : "Not yet"],
  ];
  return (
    <AdminShell title="Payment transaction" description={payment.description || payment.reference}>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <dl className="divide-y divide-slate-100">
            {details.map(([label, value]) => (
              <div key={label} className="grid gap-1 py-3 sm:grid-cols-[160px_minmax(0,1fr)]">
                <dt className="text-sm font-medium text-slate-500">{label}</dt>
                <dd className="break-all text-sm font-semibold capitalize text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
          <details className="mt-4 rounded-md border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">Stripe metadata</summary>
            <pre className="mt-3 overflow-auto text-xs text-slate-600">{JSON.stringify(payment.metadata, null, 2)}</pre>
          </details>
        </div>
        <PaymentTransactionActions id={payment.id} amount={payment.amount} refundedAmount={payment.refundedAmount} currency={payment.currency} refundable={Boolean(payment.paymentIntentId || payment.checkoutSessionId)} />
      </div>
    </AdminShell>
  );
}
