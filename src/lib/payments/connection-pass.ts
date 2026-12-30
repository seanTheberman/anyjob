import "server-only";
import type Stripe from "stripe";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

// Called only with a verified webhook or a Stripe-retrieved session.
export async function fulfillPass(session: Stripe.Checkout.Session) {
  const m = session.metadata;
  const cents = Number(m?.annual_cents);
  if (
    session.mode !== "payment" ||
    session.payment_status !== "paid" ||
    session.currency !== "eur" ||
    m?.type !== "connection_pass" ||
    !m.buyer_id ||
    m.buyer_id !== session.client_reference_id ||
    !Number.isSafeInteger(cents) ||
    cents < 50 ||
    session.amount_total !== cents
  ) {
    throw new Error("Invalid membership payment");
  }
  const expires = new Date(session.created * 1000);
  const month = expires.getUTCMonth();
  expires.setUTCFullYear(expires.getUTCFullYear() + 1);
  if (expires.getUTCMonth() !== month) expires.setUTCDate(0);
  // Ignore replays including after a refund. A retry must never extend membership.
  const { error } = await (createAdminSupabaseClient() as any).from("payment_transactions").upsert(
    {
      kind: "connection_pass",
      user_id: m.buyer_id,
      amount: cents / 100,
      currency: "EUR",
      status: "paid",
      description: "Ireland annual connection pass",
      stripe_checkout_session_id: session.id,
      stripe_payment_intent_id:
        typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id,
      metadata: { expires_at: expires.toISOString() },
      reconciled_at: new Date().toISOString(),
    },
    { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true },
  );
  if (error) throw new Error("Could not record connection pass");
}
