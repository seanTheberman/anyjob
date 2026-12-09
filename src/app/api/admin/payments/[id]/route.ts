import { NextResponse } from "next/server";

import { adminForbidden, getAdminApiUser, logAdminAction } from "@/lib/auth/admin-api";
import { getStripe } from "@/lib/stripe/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { scheduleJobEvent } from "@/lib/notifications/email-functions";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const adminUser = await getAdminApiUser();
    if (!adminUser) return adminForbidden();
    const { id } = await context.params;
    const body = await request.json().catch(() => ({})) as { action?: string; amount?: number; confirmation?: string };
    const admin = createAdminSupabaseClient() as any;
    const { data: transaction, error } = await admin.from("payment_transactions").select("*").eq("id", id).maybeSingle();
    if (error || !transaction) return NextResponse.json({ error: "Payment transaction not found." }, { status: 404 });
    const stripe = getStripe();
    let session: any = null;
    if (transaction.stripe_checkout_session_id) {
      session = await stripe.checkout.sessions.retrieve(transaction.stripe_checkout_session_id);
    }

    if (body.action === "reconcile") {
      const paymentIntentId = transaction.stripe_payment_intent_id || (typeof session?.payment_intent === "string" ? session.payment_intent : session?.payment_intent?.id);
      const paymentIntent = paymentIntentId ? await stripe.paymentIntents.retrieve(paymentIntentId) : null;
      const chargeId = typeof paymentIntent?.latest_charge === "string" ? paymentIntent.latest_charge : paymentIntent?.latest_charge?.id || null;
      const status = paymentIntent?.status === "succeeded" || session?.payment_status === "paid"
        ? (Number(transaction.refunded_amount || 0) >= Number(transaction.amount || 0) ? "refunded" : "paid")
        : paymentIntent?.status || session?.status || transaction.status;
      const { data, error: updateError } = await admin.from("payment_transactions").update({
        status,
        stripe_payment_intent_id: paymentIntentId || null,
        stripe_charge_id: chargeId,
        stripe_subscription_id: transaction.stripe_subscription_id || (typeof session?.subscription === "string" ? session.subscription : session?.subscription?.id || null),
        reconciled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", id).select("*").single();
      if (updateError) throw updateError;
      await logAdminAction({ actorId: adminUser.id, action: "payment.reconcile", targetType: "payment_transactions", targetId: id, metadata: { status } });
      await scheduleJobEvent({ action: "payment_reconciled", userId: transaction.user_id, paymentId: id, eventId: id, status, sourceTable: "payment_transactions" });
      return NextResponse.json({ ok: true, message: "Stripe status reconciled.", transaction: data });
    }

    if (body.action === "refund") {
      if (body.confirmation !== "REFUND") return NextResponse.json({ error: "Type REFUND to confirm." }, { status: 400 });
      const amount = Number(body.amount);
      const remaining = Number(transaction.amount || 0) - Number(transaction.refunded_amount || 0);
      if (!Number.isFinite(amount) || amount <= 0 || amount > remaining) {
        return NextResponse.json({ error: `Refund must be greater than zero and no more than ${remaining.toFixed(2)} ${transaction.currency}.` }, { status: 400 });
      }
      const paymentIntentId = transaction.stripe_payment_intent_id || (typeof session?.payment_intent === "string" ? session.payment_intent : session?.payment_intent?.id);
      if (!paymentIntentId) return NextResponse.json({ error: "This transaction has no refundable payment intent. Subscription invoices must be refunded in Stripe." }, { status: 409 });
      const refund = await stripe.refunds.create({
        payment_intent: paymentIntentId,
        amount: Math.round(amount * 100),
        metadata: { anyjob_transaction_id: id, admin_user_id: adminUser.id },
      }, { idempotencyKey: `admin-refund-${id}-${Math.round((Number(transaction.refunded_amount || 0) + amount) * 100)}` });
      const refundedAmount = Number(transaction.refunded_amount || 0) + Number(refund.amount || 0) / 100;
      const status = refundedAmount >= Number(transaction.amount || 0) ? "refunded" : "partially_refunded";
      const { data, error: updateError } = await admin.from("payment_transactions").update({
        status,
        stripe_refund_id: refund.id,
        refunded_amount: refundedAmount,
        reconciled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", id).select("*").single();
      if (updateError) throw updateError;
      await logAdminAction({ actorId: adminUser.id, action: "payment.refund", targetType: "payment_transactions", targetId: id, metadata: { refundId: refund.id, amount, currency: transaction.currency } });
      await scheduleJobEvent({
        action: status === "refunded" ? "payment_refunded" : "payment_partially_refunded",
        userId: transaction.user_id,
        paymentId: id,
        eventId: refund.id,
        status,
        amount: amount.toFixed(2),
        currency: transaction.currency,
        sourceTable: "payment_transactions",
      });
      return NextResponse.json({ ok: true, message: `Refunded ${amount.toFixed(2)} ${transaction.currency}.`, transaction: data });
    }

    return NextResponse.json({ error: "Unsupported payment action." }, { status: 400 });
  } catch (error) {
    console.error("Admin payment action failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Payment action failed." }, { status: 500 });
  }
}
