import { cleanText } from "../tokens.ts";
import type { EmailCategory, TenantContext } from "../tenant-email.ts";
import { escapeHtml, fullAppUrl, sendNotificationEmail } from "./core.ts";

// Called only through the service-role-protected notification function. The
// snapshot is written by a database trigger in the notification transaction.
export async function notifyNotificationEmail(context: TenantContext, body: Record<string, any>) {
  const notificationId = cleanText(body.notificationId);
  const userId = cleanText(body.userId);
  if (!notificationId || (!userId && !cleanText(body.email))) throw new Error("Notification identity is required");
  const allowedCategories = ["transactional", "messages", "activity", "marketing"];
  const category = allowedCategories.includes(body.category) ? body.category as EmailCategory : "transactional";
  const title = cleanText(body.notificationTitle, "AnyJob update");
  const base = new URL(fullAppUrl(context, "/"));
  let actionUrl = fullAppUrl(context, "/dashboard/notifications");
  try {
    const candidate = new URL(cleanText(body.actionPath), base);
    if (candidate.origin === base.origin && ["https:", "http:"].includes(candidate.protocol)) actionUrl = candidate.href;
  } catch { /* Invalid destinations fall back to the authenticated notification list. */ }
  return sendNotificationEmail(context, {
    eventKey: `notifications.${cleanText(body.notificationType, "update")}`,
    dedupeKey: cleanText(body.dedupeKey, `notification:${notificationId}`),
    userId: userId || null, email: cleanText(body.email), category,
    subject: title, title, body: `<p>${escapeHtml(body.message || title)}</p>`,
    actionLabel: "View update", actionUrl,
    sourceTable: body.domainEvent ? cleanText(body.sourceTable) : "eloo_notifications", sourceId: notificationId,
    metadata: { notification_id: notificationId, fallback: !body.domainEvent, source_record_id: body.domainEvent ? cleanText(body.sourceRecordId) : undefined },
  });
}
