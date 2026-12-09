import { NextRequest, NextResponse } from "next/server";

import { adminForbidden, getAdminApiUser, logAdminAction } from "@/lib/auth/admin-api";
import { scheduleJobEvent } from "@/lib/notifications/email-functions";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const STATUSES = new Set(["open", "reviewing", "actioned", "dismissed"]);

export async function PATCH(request: NextRequest) {
  try {
    const adminUser = await getAdminApiUser();
    if (!adminUser) return adminForbidden();
    const body = await request.json().catch(() => ({}));
    const reportId = typeof body.reportId === "string" ? body.reportId : "";
    const status = typeof body.status === "string" ? body.status.toLowerCase() : "";
    if (!reportId || !STATUSES.has(status)) {
      return NextResponse.json({ error: "A report and valid status are required." }, { status: 400 });
    }

    const admin = createAdminSupabaseClient() as any;
    const { data: report, error: reportError } = await admin
      .from("user_safety_reports")
      .select("*")
      .eq("id", reportId)
      .maybeSingle();
    if (reportError || !report) return NextResponse.json({ error: "Safety report not found." }, { status: 404 });

    const changedAt = new Date().toISOString();
    const { data: updated, error: updateError } = await admin
      .from("user_safety_reports")
      .update({ status, updated_at: changedAt })
      .eq("id", reportId)
      .select("*")
      .single();
    if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });

    await logAdminAction({
      actorId: adminUser.id,
      action: "safety.report_status_changed",
      targetType: "user_safety_reports",
      targetId: reportId,
      metadata: { previousStatus: report.status, status },
    });

    if (status !== report.status && report.reporter_id) {
      await scheduleJobEvent({
        action: "safety_report_status_changed",
        userId: report.reporter_id,
        reportId,
        eventId: reportId,
        status,
        changedAt,
        message: status === "actioned"
          ? "AnyJob reviewed your report and took appropriate action."
          : status === "dismissed"
            ? "AnyJob completed its review of your report."
            : "Your safety report is being reviewed by AnyJob.",
        sourceTable: "user_safety_reports",
      });
    }

    return NextResponse.json({ report: updated });
  } catch (error) {
    console.error("Safety report update failed:", error);
    return NextResponse.json({ error: "Failed to update the safety report." }, { status: 500 });
  }
}
