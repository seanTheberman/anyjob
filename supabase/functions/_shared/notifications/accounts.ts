import { cleanText } from "../tokens.ts";
import type { TenantContext } from "../tenant-email.ts";
import { createInAppNotification, escapeHtml, fullAppUrl, profileForUser, sendNotificationEmail } from "./core.ts";

function statusCopy(status: string) {
  if (status === "approved") return "approved";
  if (status === "rejected") return "not approved";
  if (status === "suspended") return "suspended";
  if (status === "pending" || status === "submitted") return "under review";
  return status.replaceAll("_", " ") || "updated";
}

export async function notifyAccountEvent(context: TenantContext, body: Record<string, any>) {
  const action = cleanText(body.action);
  const userId = cleanText(body.userId || body.ownerUserId || body.providerUserId);
  const email = cleanText(body.email);
  if (!userId && !email) return { error: "userId or email is required" };
  const profile = await profileForUser(userId);
  const name = escapeHtml(cleanText(body.name || profile?.first_name, "there"));
  const status = cleanText(body.status, "updated").toLowerCase();
  const reason = cleanText(body.reason || body.message);
  const eventId = cleanText(body.eventId || body.businessId || body.jobId || body.providerUserId || userId || email);

  let title = "Your AnyJob account was updated";
  let message = "There is a new update on your AnyJob account.";
  let actionPath = "/dashboard/account";

  if (action === "provider_kyc_status_changed") {
    title = `Provider verification ${statusCopy(status)}`;
    message = status === "approved"
      ? "Your provider verification is approved and your verified profile can operate on AnyJob."
      : `Your provider verification is ${statusCopy(status)}.${reason ? ` ${reason}` : ""}`;
    actionPath = "/pro/profile#kyc";
  } else if (action === "business_status_changed") {
    title = `Business registration ${statusCopy(status)}`;
    message = status === "approved"
      ? "Your AnyJob business registration is approved."
      : `Your business registration is ${statusCopy(status)}.${reason ? ` ${reason}` : ""}`;
    actionPath = "/dashboard/business";
  } else if (action === "job_moderation_update") {
    title = `Job status: ${statusCopy(status)}`;
    message = reason || `Your job status changed to ${statusCopy(status)}.`;
    actionPath = cleanText(body.actionPath, `/dashboard/requests/${cleanText(body.jobId)}`);
  } else if (action === "password_changed") {
    title = "Your AnyJob password was changed";
    message = "Your password was changed successfully. If you did not make this change, reset it immediately and contact AnyJob support.";
    actionPath = "/dashboard/account?tab=security";
  }

  const notificationEmailKey1 = `${action}:${eventId}:${status}:${cleanText(body.changedAt) || new Date().toISOString().slice(0, 16)}`;
  if (userId) {
    await createInAppNotification({
    emailDedupeKey: notificationEmailKey1,
      userId,
      title,
      message,
      type: action,
      actionUrl: actionPath,
      data: { status, reason: reason || null, event_id: eventId },
    });
  }

  return sendNotificationEmail(context, {
    eventKey: `accounts.${action}`,
    dedupeKey: notificationEmailKey1,
    userId,
    email: email || cleanText(profile?.email),
    subject: title,
    title,
    body: `<p>Hi ${name},</p><p>${escapeHtml(message)}</p>${reason && !message.includes(reason) ? `<p><strong>Details:</strong> ${escapeHtml(reason)}</p>` : ""}`,
    actionLabel: action === "password_changed" ? "Secure my account" : "View update",
    actionUrl: fullAppUrl(context, actionPath),
    sourceTable: cleanText(body.sourceTable) || undefined,
    sourceId: /^[0-9a-f-]{36}$/i.test(eventId) ? eventId : undefined,
    metadata: { status, reason: reason || null },
  });
}
