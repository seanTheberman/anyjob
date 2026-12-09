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
    const ok = events.pending === 0 && notifications.pending === 0 && email.ok && !email.body?.error;
    return NextResponse.json({ ok, events, notifications, email }, { status: ok ? 200 : 502 });
  } catch { return NextResponse.json({ error: "Payment notification processing failed" }, { status: 502 }); }
}
