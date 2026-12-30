import "server-only";
import { randomInt } from "node:crypto";
import type Stripe from "stripe";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { schedulePaymentNotifications } from "@/lib/payments/notification-outbox";

export const BOOKING_CHECKOUT_TYPES = ["bid_acceptance_fee", "anyjob_select_quote_acceptance_fee"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class BookingVerificationError extends Error {
  constructor(public readonly reason: string) { super(reason); }
}

// Only pass a session retrieved server-side from Stripe or a verified webhook.
export async function fulfillBookingCheckout(session: Stripe.Checkout.Session) {
  const metadata = session.metadata || {};
  if (!BOOKING_CHECKOUT_TYPES.includes(metadata.type) || session.mode !== "payment" || session.payment_status !== "paid") {
    throw new BookingVerificationError("not_paid");
  }
  const selected = metadata.type === "anyjob_select_quote_acceptance_fee";
  if (![metadata.bid_id, metadata.inquiry_id, metadata.provider_id].every(value => uuid.test(value || "")) ||
      (!selected && !uuid.test(metadata.buyer_id || "")) ||
      (selected && (!uuid.test(metadata.selection_id || "") || !metadata.token))) {
    throw new BookingVerificationError("verification_failed");
  }
  const admin = createAdminSupabaseClient() as any;
  const { data: bid, error } = await admin.from("bids")
    .select("id,inquiry_id,provider_id,amount,inquiry:service_inquiries!bids_inquiry_id_fkey(id,user_id)")
    .eq("id", metadata.bid_id).maybeSingle();
  if (error) throw new Error("Booking verification temporarily unavailable");
  const inquiry = Array.isArray(bid?.inquiry) ? bid.inquiry[0] : bid?.inquiry;
  if (!bid || !inquiry || !uuid.test(inquiry.user_id || "") || bid.inquiry_id !== metadata.inquiry_id ||
      inquiry.id !== metadata.inquiry_id || bid.provider_id !== metadata.provider_id ||
      (!selected && inquiry.user_id !== metadata.buyer_id)) {
    throw new BookingVerificationError("verification_failed");
  }
  const amount = Number(bid.amount);
  const legacy = metadata.fee_version === undefined;
  const rate = Number(metadata.rate_bps);
  const connection = Number(metadata.connection_cents);
  const waived = metadata.connection_waived === "true";
  if (!legacy && (metadata.fee_version !== "ie1" || !Number.isSafeInteger(rate) || rate < 1 || rate > 10000 ||
      !metadata.connection_cents || !Number.isSafeInteger(connection) || connection < 0 || connection > 99999999 ||
      (!waived && metadata.connection_waived !== "false") || (waived && connection !== 0))) {
    throw new BookingVerificationError("verification_failed");
  }
  const expectedMinor = legacy ? Math.round(Math.max(amount * 0.2, 20) * 100)
    : Math.round(Math.round(amount * 100) * rate / 10000) + connection;
  if (!Number.isFinite(amount) || amount <= 0 || Number(metadata.seller_quote) !== amount ||
      !Number.isSafeInteger(expectedMinor) || expectedMinor <= 0 || session.amount_total !== expectedMinor ||
      Math.round(Number(metadata.anyjob_fee) * 100) !== expectedMinor || session.currency?.toUpperCase() !== "EUR") {
    throw new BookingVerificationError("verification_failed");
  }
  if (selected) {
    const { data: selection, error: selectionError } = await admin.from("admin_select_quote_acceptances")
      .select("id,inquiry_id,bid_id,token,recipient_email").eq("id", metadata.selection_id).maybeSingle();
    if (selectionError) throw new Error("Selected booking verification temporarily unavailable");
    if (!selection || selection.bid_id !== bid.id || selection.inquiry_id !== inquiry.id ||
        selection.token !== metadata.token || selection.recipient_email !== metadata.buyer_email) {
      throw new BookingVerificationError("verification_failed");
    }
  }
  const { data: result, error: fulfillmentError } = await admin.rpc(legacy ? "fulfill_booking_checkout" : "fulfill_booking_checkout_ie1", {
    ...(legacy ? {} : { p_rate_bps: rate, p_connection_cents: connection, p_waived: waived }),
    p_bid_id: bid.id, p_inquiry_id: inquiry.id, p_buyer_id: inquiry.user_id, p_provider_id: bid.provider_id,
    p_session_id: session.id, p_amount_minor: expectedMinor, p_currency: "EUR", p_quote_amount: amount,
    p_visit_code: String(randomInt(0, 10000)).padStart(4, "0"),
    p_payment_intent_id: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null,
    p_selection_id: selected ? metadata.selection_id : null, p_selection_token: selected ? metadata.token : null,
  });
  if (fulfillmentError) {
    console.error("Booking fulfillment requires attention", fulfillmentError.code);
    const conflicts = ["BOOKING_NO_LONGER_OPEN", "BOOKING_PROVIDER_NOT_ACCEPTED", "BOOKING_SELECTION_CLOSED", "BOOKING_PARTICIPANT_BLOCKED", "BOOKING_CONVERSATION_CONFLICT", "BOOKING_RECONCILIATION_REQUIRED"];
    if (fulfillmentError.code === "P0001" && conflicts.includes(fulfillmentError.message)) {
      // Money was received but the job changed during checkout. Keep it visible
      // for reconciliation without reviving the job or overwriting a refund.
      const { error: receiptError } = await admin.from("payment_transactions").upsert({
        kind: selected ? "anyjob_select_booking_token" : "booking_token", source_id: bid.id,
        user_id: inquiry.user_id, counterparty_user_id: bid.provider_id,
        amount: session.amount_total / 100, currency: "EUR", status: "paid",
        description: `Booking fee received; booking requires review: ${fulfillmentError.message}`,
        stripe_checkout_session_id: session.id,
        stripe_payment_intent_id: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null,
        metadata: { inquiry_id: inquiry.id, selection_id: selected ? metadata.selection_id : null,
          booking_fulfilled: false, reconciliation_required: true, reason: fulfillmentError.message },
        reconciled_at: null,
      }, { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true });
      if (receiptError) throw new Error("Unfulfilled booking receipt could not be saved");
    }
    throw new BookingVerificationError("reconciliation_required");
  }
  if (!result?.transactionId) throw new Error("Booking fulfillment did not return a receipt");
  // Replay also wakes a retained notification; the durable event is deduplicated.
  schedulePaymentNotifications(result.transactionId);
  return { inquiryId: inquiry.id as string, changed: result.changed === true };
}
