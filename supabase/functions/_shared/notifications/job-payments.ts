import type { TenantContext } from "../tenant-email.ts";
import {
  createInAppNotification,
  escapeHtml,
  fullAppUrl,
  getServiceInquiry,
  profileForUser,
  sendNotificationEmail,
  emailResultCounts,
} from "./core.ts";
import { cleanText } from "../tokens.ts";

export async function notifyPaymentAccepted(context: TenantContext, body: Record<string, any>) {
  const job = await getServiceInquiry(cleanText(body.jobId || body.inquiryId));
  if (!job) return { error: "service_inquiry_not_found" };

  const providerUserId = cleanText(body.providerUserId);
  const buyerUserId = cleanText(body.buyerUserId || job.user_id);
  const providerProfile = await profileForUser(providerUserId);

  if (cleanText(body.action) === "job_status_changed") {
    const status = cleanText(body.status, "updated");
    const statusLabel = status.replaceAll("_", " ");
    const title = status === "completed" ? "Job marked complete" : status === "in_progress" ? "Job started" : status === "cancelled" ? "Job cancelled" : "Job status updated";
    const recipients = [
      { userId: buyerUserId, actionUrl: `/dashboard/requests/${job.id}`, role: "buyer" },
      { userId: providerUserId, actionUrl: `/pro/jobs/${job.id}`, role: "provider" },
    ].filter((recipient) => recipient.userId);

    const results = [];
    for (const recipient of recipients) {
      const notificationEmailKey1 = `job-status:${job.id}:${status}:${recipient.userId}:${cleanText(body.changedAt)}`;
      await createInAppNotification({
        emailDedupeKey: notificationEmailKey1,
        userId: recipient.userId,
        title,
        message: `The job status is now ${statusLabel}.`,
        type: "job_status_changed",
        actionUrl: recipient.actionUrl,
        data: { job_id: job.id, status },
      });
      results.push(await sendNotificationEmail(context, {
        eventKey: "jobs.status_changed",
        dedupeKey: notificationEmailKey1,
        userId: recipient.userId,
        email: recipient.role === "buyer" ? job.email : undefined,
        subject: `${title}: ${job.category_slug || "AnyJob request"}`,
        title,
        body: `<p>The status of <strong>${escapeHtml(job.category_slug || "your AnyJob request")}</strong> is now <strong>${escapeHtml(statusLabel)}</strong>.</p>`,
        actionLabel: "Open job",
        actionUrl: fullAppUrl(context, recipient.actionUrl),
        sourceTable: "service_inquiries",
        sourceId: job.id,
        metadata: { status, recipient_role: recipient.role },
      }));
    }
    return { ok: true, ...emailResultCounts(results) };
  }

  const notificationEmailKey2 = `buyer-payment-accepted:${job.id}:${body.bidId || ""}`;
  await createInAppNotification({
    emailDedupeKey: notificationEmailKey2,
    userId: buyerUserId,
    title: "Booking confirmed",
    message: "Your first payment is complete. Chat and job coordination are now unlocked.",
    type: "booking_payment_confirmed",
    dedupeKey: `booking:${job.id}:${body.bidId || ""}:buyer`,
    actionUrl: `/dashboard/requests/${job.id}`,
    data: { job_id: job.id, provider_user_id: providerUserId },
  });

  const notificationEmailKey3 = `provider-quote-accepted:${job.id}:${body.bidId || ""}`;
  await createInAppNotification({
    emailDedupeKey: notificationEmailKey3,
    userId: providerUserId,
    title: "Your quote was accepted",
    message: "The buyer has paid the booking confirmation. You can now coordinate the job.",
    type: "provider_quote_accepted",
    dedupeKey: `booking:${job.id}:${body.bidId || ""}:provider`,
    actionUrl: `/pro/jobs/${job.id}`,
    data: { job_id: job.id, buyer_user_id: buyerUserId },
  });

  await sendNotificationEmail(context, {
    eventKey: "jobs.buyer_payment_accepted",
    dedupeKey: notificationEmailKey2,
    userId: buyerUserId,
    email: job.email,
    subject: "Your AnyJob booking is confirmed",
    title: "Booking confirmed",
    body: `<p>Your first payment is complete and the provider can now coordinate the job with you.</p><p>${providerProfile?.first_name ? `Provider: ${providerProfile.first_name}` : ""}</p>`,
    actionLabel: "Open request",
    actionUrl: fullAppUrl(context, `/dashboard/requests/${job.id}`),
    sourceTable: "service_inquiries",
    sourceId: job.id,
  });

  await sendNotificationEmail(context, {
    eventKey: "jobs.provider_quote_accepted",
    dedupeKey: notificationEmailKey3,
    userId: providerUserId,
    subject: "Your AnyJob quote was accepted",
    title: "Quote accepted",
    body: "<p>The buyer has paid the booking confirmation. Chat and coordination are now unlocked.</p>",
    actionLabel: "Open job",
    actionUrl: fullAppUrl(context, `/pro/jobs/${job.id}`),
    sourceTable: "service_inquiries",
    sourceId: job.id,
  });

  return { ok: true };
}
