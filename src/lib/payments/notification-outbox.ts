import "server-only";
import { after } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { notifyJobEvent } from "@/lib/notifications/email-functions";

export async function dispatchPaymentNotifications(transactionId?: string) {
  const admin = createAdminSupabaseClient() as any;
  const { data: events, error } = await admin.rpc("claim_payment_notification_events", {
    p_transaction_id: transactionId || null, p_limit: transactionId ? 1 : 20,
  });
  if (error) throw new Error("Payment notifications could not be claimed");
  const results = await Promise.all((events || []).map(async (event: any) => {
    let failure: string | null = null;
    try {
      const result = await notifyJobEvent(event.payload);
      if (!result.ok || result.body?.error) failure = "Notification dispatch was not acknowledged";
    } catch { failure = "Notification dispatch failed"; }
    const { error: saveError } = await admin.from("payment_notification_events").update(failure ? {
      status: "pending", last_error: failure,
      available_at: new Date(Date.now() + Math.min(3600, 30 * 2 ** Math.min(event.attempts, 7)) * 1000).toISOString(),
      lease_token: null,
    } : { status: "delivered", delivered_at: new Date().toISOString(), last_error: null, lease_token: null })
      .eq("id", event.id).eq("lease_token", event.lease_token);
    if (saveError) throw new Error("Payment notification result could not be saved");
    return !failure;
  }));
  return { processed: results.length, delivered: results.filter(Boolean).length, pending: results.filter(value => !value).length };
}

export function schedulePaymentNotifications(transactionId: string) {
  after(async () => {
    try { await dispatchPaymentNotifications(transactionId); }
    catch (error) { console.error("Payment notification retained for retry:", error); }
  });
}
