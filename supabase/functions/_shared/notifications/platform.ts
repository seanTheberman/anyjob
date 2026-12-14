import { cleanText } from "../tokens.ts";
import type { TenantContext } from "../tenant-email.ts";
import {
  adminRecipients,
  createInAppNotification,
  escapeHtml,
  fullAppUrl,
  profileForUser,
  sendNotificationEmail,
  emailResultCounts,
} from "./core.ts";

type EventSpec = {
  title: string;
  message: string;
  actionPath: string;
  audience?: "admins";
};

export const platformEventSpecs: Record<string, EventSpec> = {
  job_change_requested: { title: "Job change requested", message: "Review a proposed change to your job.", actionPath: "/dashboard/requests" },
  job_change_resolved: { title: "Job change updated", message: "A job change request has been resolved.", actionPath: "/dashboard/requests" },
  job_alert_subscription_updated: { title: "Job alert settings updated", message: "Your similar-job alert settings changed.", actionPath: "/dashboard/requests" },
  similar_job_available: { title: "A new job matches your alert", message: "View a new job matching your saved service and area.", actionPath: "/tasks" },
  admin_record_updated: { title: "AnyJob account update", message: "An administrator updated a record connected to your account.", actionPath: "/dashboard/notifications" },
  admin_operations_updated: { title: "AnyJob administration update", message: "An administrator updated a platform record.", actionPath: "/admin/history", audience: "admins" },
  user_account_suspended: { title: "Your AnyJob account was suspended", message: "Your account access has been suspended. Open support if you believe this needs review.", actionPath: "/dashboard/account?tab=support" },
  user_account_restored: { title: "Your AnyJob account was restored", message: "Your account access is active again.", actionPath: "/dashboard/account" },
  user_account_message: { title: "A message from AnyJob", message: "AnyJob sent you an account update.", actionPath: "/dashboard/account" },
  account_deletion_requested: { title: "Account deletion request received", message: "We received your account deletion request and will process it according to our retention obligations.", actionPath: "/dashboard/account" },
  verification_documents_submitted: { title: "Verification documents received", message: "Your identity documents were submitted for review.", actionPath: "/pro/profile#kyc" },
  insurance_document_submitted: { title: "Insurance document received", message: "Your insurance document was submitted for review.", actionPath: "/pro/profile#kyc" },
  business_post_submitted: { title: "Work-shift post submitted", message: "Your work-shift post was submitted for review.", actionPath: "/dashboard/business" },
  business_post_approved: { title: "Work-shift post approved", message: "Your work-shift post is approved and visible to eligible workers.", actionPath: "/dashboard/business" },
  business_post_rejected: { title: "Work-shift post needs attention", message: "Your work-shift post was not approved. Review the details before submitting it again.", actionPath: "/dashboard/business" },
  job_request_submitted: { title: "Job request submitted", message: "Your job request was submitted for review.", actionPath: "/dashboard/requests" },
  job_request_cancelled: { title: "Job request cancelled", message: "A job connected to you was cancelled.", actionPath: "/dashboard/requests" },
  payment_reconciled: { title: "Payment status updated", message: "AnyJob reconciled your payment status with Stripe.", actionPath: "/dashboard/account" },
  payment_partially_refunded: { title: "Partial refund issued", message: "A partial refund was issued to your original payment method.", actionPath: "/dashboard/account" },
  payment_refunded: { title: "Payment refunded", message: "Your payment was refunded to the original payment method.", actionPath: "/dashboard/account" },
  buyer_plan_subscription_success: { title: "Buyer plan activated", message: "Your AnyJob buyer plan is now active.", actionPath: "/pricing" },
  business_plan_subscription_success: { title: "Business plan activated", message: "Your AnyJob business plan is now active.", actionPath: "/pricing" },
  plan_subscription_cancelled: { title: "Subscription cancelled", message: "Your AnyJob subscription was cancelled. Access remains subject to the current billing period.", actionPath: "/pricing" },
  shift_application_withdrawn: { title: "Shift application withdrawn", message: "A worker withdrew their application from your shift.", actionPath: "/dashboard/business" },
  shift_post_cancelled: { title: "Shift cancelled", message: "A shift connected to your application was cancelled.", actionPath: "/pro/shifts" },
  review_removed: { title: "Your review was removed", message: "An AnyJob moderator removed your review because it did not meet marketplace guidelines.", actionPath: "/dashboard/reviews" },
  admin_select_job_created: { title: "AnyJob posted your job request", message: "Your request is posted. Provider quotes will arrive by email for you to choose from.", actionPath: "/anyjob-select/thank-you?status=request_posted" },
  safety_report_received: { title: "Safety report received", message: "AnyJob received your safety report. Our team will review it and may contact you for more information.", actionPath: "/dashboard/account?tab=support" },
  safety_report_submitted_admin: { title: "New safety report", message: "A user submitted a safety report that requires review.", actionPath: "/admin/users", audience: "admins" },
  safety_report_status_changed: { title: "Safety report updated", message: "The status of your AnyJob safety report changed.", actionPath: "/dashboard/account?tab=support" },
};

export async function notifyPlatformEvent(context: TenantContext, body: Record<string, any>) {
  const action = cleanText(body.action);
  const spec = platformEventSpecs[action];
  if (!spec) return { error: `Unsupported platform event: ${action}` };

  const userId = cleanText(body.userId || body.ownerUserId || body.recipientUserId) || null;
  const profile = userId ? await profileForUser(userId) : null;
  const directEmail = cleanText(body.email || profile?.email);
  const recipientUserId = action === "account_deletion_requested" ? null : userId;
  const recipients = spec.audience === "admins"
    ? await adminRecipients()
    : (userId || directEmail ? [{ userId: recipientUserId, email: directEmail }] : []);
  if (!recipients.length) return { error: "No notification recipient found" };

  const eventId = cleanText(body.eventId || body.reportId || body.paymentId || body.postId || body.jobId || body.applicationId || userId || directEmail);
  const title = cleanText(body.notificationTitle, spec.title);
  const message = cleanText(body.message, spec.message);
  const actionPath = cleanText(body.actionPath, spec.actionPath);
  const results = [];

  for (const recipient of recipients) {
    const notificationEmailKey1 = `${action}:${eventId}:${cleanText(body.changedAt) || cleanText(body.status) || "created"}:${recipient.email}`;
    if (recipient.userId) {
      await createInAppNotification({
        emailDedupeKey: notificationEmailKey1,
        userId: recipient.userId,
        title,
        message,
        type: action,
        actionUrl: actionPath,
        data: { event_id: eventId, status: cleanText(body.status) || null },
      });
    }
    results.push(await sendNotificationEmail(context, {
      eventKey: `platform.${action}`,
      dedupeKey: notificationEmailKey1,
      userId: recipient.userId,
      email: recipient.email,
      subject: title,
      title,
      body: [
        `<p>${escapeHtml(message)}</p>`,
        body.reason ? `<p><strong>Details:</strong> ${escapeHtml(body.reason)}</p>` : "",
        body.amount ? `<p><strong>Amount:</strong> ${escapeHtml(body.amount)} ${escapeHtml(body.currency || "EUR")}</p>` : "",
      ].join(""),
      actionLabel: cleanText(body.actionLabel, "View update"),
      actionUrl: fullAppUrl(context, actionPath),
      sourceTable: cleanText(body.sourceTable) || undefined,
      sourceId: eventId || undefined,
      metadata: { action, status: cleanText(body.status) || null },
    }));
  }

  return { ...emailResultCounts(results), results };
}
