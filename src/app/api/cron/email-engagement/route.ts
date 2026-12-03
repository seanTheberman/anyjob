import { NextRequest, NextResponse } from "next/server";

import { notifyJobEvent } from "@/lib/notifications/email-functions";

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: "Email cron is not configured" }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [outbox, activity] = await Promise.all([
    notifyJobEvent({ action: "process_pending_email_outbox", limit: 100 }),
    notifyJobEvent({ action: "process_weekly_activity", days: 7 }),
  ]);

  if (!outbox.ok || !activity.ok) {
    return NextResponse.json({
      error: "Email engagement processing failed",
      outbox,
      activity,
    }, { status: 502 });
  }

  return NextResponse.json({ ok: true, outbox: outbox.body, activity: activity.body });
}
