import "server-only";

import type Stripe from "stripe";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";

type TransactionInput = {
  session: Stripe.Checkout.Session;
  kind: string;
  sourceId?: string | null;
  userId?: string | null;
  counterpartyUserId?: string | null;
  amount?: number;
  currency?: string | null;
  status?: string;
  description?: string;
  metadata?: Record<string, unknown>;
};

function objectId(value: string | { id: string } | null | undefined) {
  return typeof value === "string" ? value : value?.id || null;
}

export async function recordCheckoutTransaction(input: TransactionInput) {
  const session = input.session;
  const admin = createAdminSupabaseClient() as any;
  const row = {
    kind: input.kind,
    source_id: input.sourceId || null,
    user_id: input.userId || null,
    counterparty_user_id: input.counterpartyUserId || null,
    amount: input.amount ?? Number(session.amount_total || 0) / 100,
    currency: String(input.currency || session.currency || "EUR").toUpperCase(),
    status: input.status || (session.payment_status === "paid" ? "paid" : session.status || "pending"),
    description: input.description || null,
    stripe_checkout_session_id: session.id,
    stripe_payment_intent_id: objectId(session.payment_intent as string | { id: string } | null),
    stripe_subscription_id: objectId(session.subscription as string | { id: string } | null),
    metadata: { ...(session.metadata || {}), ...(input.metadata || {}) },
    reconciled_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await admin
    .from("payment_transactions")
    .upsert(row, { onConflict: "stripe_checkout_session_id" })
    .select("*")
    .single();
  if (error) throw new Error(`Payment ledger write failed: ${error.message}`);
  return data;
}
