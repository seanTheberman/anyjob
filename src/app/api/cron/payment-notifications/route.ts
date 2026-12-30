import { NextRequest, NextResponse } from "next/server";
import { dispatchPaymentNotifications } from "@/lib/payments/notification-outbox";
import { dispatchNotificationEvents, notifyJobEvent } from "@/lib/notifications/email-functions";

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "Payment notification cron is not configured" }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const [events, notifications, email] = await Promise.all([
      dispatchPaymentNotifications(), dispatchNotificationEvents(), notifyJobEvent({ action: "process_pending_email_outbox", limit: 100 }),
    ]);
    const counts = email.body;
    const ok = events.pending === 0 && notifications.pending === 0 && email.ok && !counts?.error
      && counts?.failed === 0 && Number.isSafeInteger(counts.processed)
      && counts.processed === counts.sent + counts.skipped;
    const emailSummary = counts ? {processed:counts.processed, sent:counts.sent, failed:counts.failed,
      skipped:counts.skipped, morePossible:counts.morePossible === true} : null;
    return NextResponse.json({ ok, events, notifications, email:emailSummary }, { status: ok ? 200 : 502 });
  } catch { return NextResponse.json({ error: "Payment notification processing failed" }, { status: 502 }); }
}
