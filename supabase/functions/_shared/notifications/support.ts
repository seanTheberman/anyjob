import { cleanText } from "../tokens.ts";
import type { TenantContext } from "../tenant-email.ts";
import {
  adminRecipients,
  createInAppNotification,
  escapeHtml,
  fullAppUrl,
  sendNotificationEmail,
  emailResultCounts,
} from "./core.ts";

type Recipient = { userId: string | null; email: string };

async function deliver(
  context: TenantContext,
  body: Record<string, any>,
  recipient: Recipient,
  input: { eventKey: string; title: string; message: string; actionPath: string; dedupeSuffix: string },
) {
  const ticketId = cleanText(body.ticketId);
  const notificationEmailKey1 = `${input.eventKey}:${ticketId}:${input.dedupeSuffix}:${recipient.email}`;
  if (recipient.userId) {
    await createInAppNotification({
      emailDedupeKey: notificationEmailKey1,
      userId: recipient.userId,
      title: input.title,
      message: input.message,
      type: cleanText(body.action),
      actionUrl: input.actionPath,
      data: { ticket_id: ticketId, status: cleanText(body.status, "open") },
    });
  }
  return sendNotificationEmail(context, {
    eventKey: input.eventKey,
    dedupeKey: notificationEmailKey1,
    userId: recipient.userId,
    email: recipient.email,
    subject: input.title,
    title: input.title,
    body: [
      `<p><strong>${escapeHtml(cleanText(body.title, "Support ticket"))}</strong></p>`,
      `<p>${escapeHtml(input.message)}</p>`,
      body.message ? `<p>${escapeHtml(body.message)}</p>` : "",
      `<p>Status: <strong>${escapeHtml(cleanText(body.status, "open").replaceAll("_", " "))}</strong></p>`,
    ].join(""),
    actionLabel: "Open support",
    actionUrl: fullAppUrl(context, input.actionPath),
    sourceTable: "support_tickets",
    sourceId: ticketId,
    metadata: {
      status: cleanText(body.status),
      category: cleanText(body.category),
      priority: cleanText(body.priority),
    },
  });
}

export async function notifySupportTicket(context: TenantContext, body: Record<string, any>) {
  const action = cleanText(body.action);
  const ticketId = cleanText(body.ticketId);
  if (!ticketId) return { error: "ticketId is required" };

  const user: Recipient = { userId: cleanText(body.userId) || null, email: cleanText(body.email) };
  const adminPath = `/admin/support?ticket=${encodeURIComponent(ticketId)}`;
  const userPath = cleanText(body.actionPath, "/dashboard/help");
  const messageId = cleanText(body.messageId) || cleanText(body.changedAt) || cleanText(body.status) || new Date().toISOString().slice(0, 16);

  if (action === "support_ticket_created" || action === "support_ticket_created_admin") {
    const results: unknown[] = [];
    if (action === "support_ticket_created" && (user.userId || user.email)) {
      results.push(await deliver(context, body, user, {
        eventKey: "support.ticket_created",
        title: "We received your support ticket",
        message: "AnyJob support has received your request and will respond in the support centre.",
        actionPath: userPath,
        dedupeSuffix: "requester",
      }));
    }
    for (const admin of await adminRecipients()) {
      results.push(await deliver(context, body, admin, {
        eventKey: "support.ticket_created_admin",
        title: "New AnyJob support ticket",
        message: "A user submitted a new support request.",
        actionPath: adminPath,
        dedupeSuffix: "admin",
      }));
    }
    return { ...emailResultCounts(results), results };
  }

  if (action === "support_user_replied" || action === "support_ticket_reopened") {
    const results = [];
    for (const admin of await adminRecipients()) {
      results.push(await deliver(context, body, admin, {
        eventKey: action === "support_ticket_reopened" ? "support.ticket_reopened" : "support.user_replied",
        title: action === "support_ticket_reopened" ? "Support ticket reopened" : "User replied to a support ticket",
        message: action === "support_ticket_reopened" ? "A user reply reopened a closed or resolved support ticket." : "A user added a reply that needs support attention.",
        actionPath: adminPath,
        dedupeSuffix: messageId,
      }));
    }
    return { ...emailResultCounts(results), results };
  }

  if (!user.userId && !user.email) return { error: "userId or email is required" };
  const isAdminReply = action === "support_admin_replied";
  return deliver(context, body, user, {
    eventKey: isAdminReply ? "support.admin_replied" : "support.status_changed",
    title: isAdminReply ? "AnyJob support replied" : "Your support ticket was updated",
    message: isAdminReply
      ? "AnyJob support added a reply to your ticket."
      : `Your support ticket status is now ${cleanText(body.status, "updated").replaceAll("_", " ")}.`,
    actionPath: userPath,
    dedupeSuffix: messageId,
  });
}
