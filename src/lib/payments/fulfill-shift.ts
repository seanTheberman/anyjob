import "server-only";
import type Stripe from "stripe";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { schedulePaymentNotifications } from "@/lib/payments/notification-outbox";

export class ShiftVerificationError extends Error {
  constructor(public readonly reason: string) { super(reason); }
}

// Only accept sessions fetched from Stripe or received through a signed webhook.
export async function fulfillShiftCheckout(session: Stripe.Checkout.Session) {
  const meta = session.metadata || {};
  if (meta.type !== "shift_escrow_payment" || session.mode !== "payment" || session.payment_status !== "paid") {
    throw new ShiftVerificationError("not_paid");
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (![meta.payment_id, meta.shift_application_id, meta.owner_user_id, meta.provider_user_id, meta.business_id, meta.business_work_post_id].every(value => uuid.test(value || ""))) {
    throw new ShiftVerificationError("verification_failed");
  }
  const admin = createAdminSupabaseClient() as any;
  const { data: payment, error } = await admin.from("shift_escrow_payments")
    .select("id,shift_application_id,owner_user_id,provider_user_id,business_id,business_work_post_id,total_charged,currency")
    .eq("id", meta.payment_id).maybeSingle();
  if (error) throw new Error("Shift payment lookup unavailable");
  if (!payment || payment.owner_user_id !== meta.owner_user_id || payment.shift_application_id !== meta.shift_application_id ||
      payment.provider_user_id !== meta.provider_user_id || payment.business_id !== meta.business_id || payment.business_work_post_id !== meta.business_work_post_id ||
      !Number.isSafeInteger(session.amount_total) || (session.amount_total || 0) <= 0 ||
      Math.round(Number(payment.total_charged) * 100) !== session.amount_total || session.currency?.toUpperCase() !== payment.currency) {
    throw new ShiftVerificationError("verification_failed");
  }
  const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null;
  const { data: result, error: fulfillmentError } = await admin.rpc("fulfill_shift_checkout", {
    p_payment_id: payment.id, p_application_id: meta.shift_application_id, p_owner_id: meta.owner_user_id,
    p_provider_id: meta.provider_user_id, p_business_id: meta.business_id, p_post_id: meta.business_work_post_id,
    p_session_id: session.id, p_intent_id: intentId, p_amount_minor: session.amount_total, p_currency: payment.currency,
  });
  if (fulfillmentError) {
    if (fulfillmentError.code === "P0001" && fulfillmentError.message === "SHIFT_RECONCILIATION_REQUIRED") {
      const { error: receiptError } = await admin.from("payment_transactions").upsert({
        kind: "shift_escrow", source_id: payment.id, user_id: meta.owner_user_id, counterparty_user_id: meta.provider_user_id,
        amount: session.amount_total! / 100, currency: payment.currency, status: "paid",
        description: "Shift payment received; fulfillment requires review", stripe_checkout_session_id: session.id,
        stripe_payment_intent_id: intentId, reconciled_at: null,
        metadata: { shift_application_id: meta.shift_application_id, shift_fulfilled: false, reconciliation_required: true },
      }, { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true });
      if (receiptError) throw new Error("Unfulfilled shift receipt could not be saved");
      throw new ShiftVerificationError("reconciliation_required");
    }
    throw new Error("Shift fulfillment temporarily unavailable");
  }
  if (!result?.transactionId) throw new Error("Shift fulfillment did not return a receipt");
  schedulePaymentNotifications(result.transactionId);
  return { applicationId: meta.shift_application_id, changed: result.changed === true };
}
