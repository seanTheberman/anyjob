import "server-only";
import { after } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { wakeNotification } from "@/lib/notifications/email-functions";

export async function dispatchPaymentNotifications(transactionId?: string) {
  const admin = createAdminSupabaseClient() as any;
  const transfer = await admin.rpc("queue_due_payment_notifications", {p_transaction_id: transactionId || null});
  if (!transfer.error) {
    if (!Array.isArray(transfer.data)) throw new Error("Invalid payment handoff result");
    // General cron already drains this queue. Only wake the fast path on checkout.
    if (transactionId) for (const row of transfer.data) wakeNotification(row.dispatch_id);
    return {processed:transfer.data.length, queued:transfer.data.length, pending:0};
  }
  throw new Error("Payment handoff unavailable");
}

export function schedulePaymentNotifications(transactionId: string) {
  after(async () => {
    try { await dispatchPaymentNotifications(transactionId); }
    catch (error) { console.error("Payment notification retained for retry:", error); }
  });
}
