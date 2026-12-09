import "server-only";
import domainEvents from "./domain-events.json";
import { notifyJobEvent } from "./email-functions";

type AdminDatabase = { from(table: string): any };
const ownerFields: Record<string, string[]> = {
  eloo_profiles: ["id"], sellers: ["id"], buyers: ["id"],
  service_inquiries: ["user_id", "target_provider_id"], bids: ["provider_id"],
  business_profiles: ["owner_user_id"], business_work_posts: ["owner_user_id"],
  shift_applications: ["owner_user_id", "provider_user_id"],
  eloo_reviews: ["reviewer_id", "reviewee_id"], support_tickets: ["user_id"],
  user_badges: ["user_id"], shift_worker_profiles: ["user_id"],
};

// The admin assistant can edit fields outside the normal UI routes. Persist
// their notification before returning, while DB-covered changes already have
// transactional events. Never copy the raw change values into email.
export async function notifyAdminRecordChange(
  admin: AdminDatabase, table: string, recordId: string, values: Record<string, unknown>, operation: "INSERT" | "UPDATE",
) {
  if (!Object.keys(values).length) return;
  const covered = domainEvents.filter(rule => rule.table === table && rule.operations.includes(operation)
    && !("canonicalProfile" in rule) && !("where" in rule) && !("excludeWhere" in rule));
  if (covered.some(rule => operation === "INSERT") || (Object.keys(values).length > 0
    && Object.keys(values).every(field => covered.some(rule => rule.fields.some(watched => watched === field))))) return;

  const recipients = new Set<string>();
  const emailRecipients = new Set<string>();
  const fields = ownerFields[table];
  let record: Record<string, any> | null = null;
  if (fields || table === "support_ticket_messages") {
    const result = await admin.from(table).select("*").eq("id", recordId).maybeSingle();
    if (result.error || !result.data) throw new Error("Updated record recipients could not be resolved");
    record = result.data;
    for (const field of fields || []) if (record?.[field]) recipients.add(String(record[field]));
  }
  if (table === "support_tickets" && record && !record.user_id && record.requester_email) emailRecipients.add(String(record.requester_email));
  if (table === "service_inquiries" || table === "business_work_posts") {
    const isJob = table === "service_inquiries";
    const { data, error } = await admin.from(isJob ? "bids" : "shift_applications")
      .select(isJob ? "provider_id" : "provider_user_id")
      .eq(isJob ? "inquiry_id" : "business_work_post_id", recordId)
      .in("status", ["pending", "accepted", "completed"]);
    if (error) throw new Error("Job participants could not be resolved");
    for (const participant of data || []) {
      const id = participant[isJob ? "provider_id" : "provider_user_id"];
      if (id) recipients.add(String(id));
    }
  }
  if (table === "bids" && record?.inquiry_id) {
    const { data: job, error } = await admin.from("service_inquiries").select("user_id").eq("id", record.inquiry_id).maybeSingle();
    if (error) throw new Error("Quote recipient could not be resolved");
    if (job?.user_id) recipients.add(String(job.user_id));
  }
  if (table === "support_ticket_messages" && record && !record.internal_note) {
    const { data: ticket, error } = await admin.from("support_tickets").select("user_id,requester_email").eq("id", record.ticket_id).maybeSingle();
    if (error) throw new Error("Support recipient could not be resolved");
    if (record.sender_role === "admin" && ticket?.user_id) recipients.add(String(ticket.user_id));
    else if (record.sender_role === "admin" && ticket?.requester_email) emailRecipients.add(String(ticket.requester_email));
  }
  const labels: Record<string, string> = {
    eloo_profiles: "your profile", sellers: "your provider account", buyers: "your buyer account",
    service_inquiries: "your job request", bids: "a job quote", business_profiles: "your business profile",
    business_work_posts: "a business work post", shift_applications: "a shift application",
    eloo_reviews: "a review", support_tickets: "your support ticket", support_ticket_messages: "a support message",
    tenants: "workspace settings", tenant_email_configs: "email settings", email_outbox: "email delivery settings",
  };
  const label = labels[table] || "a platform record";
  const payload = {
    eventId: recordId, sourceTable: table,
    notificationTitle: "An AnyJob administrator updated a record",
    message: `An administrator updated ${label} connected to your account. Open AnyJob to review the change.`,
  };
  const pathFor = (userId: string) => {
    if (table === "service_inquiries") return record?.user_id === userId ? `/dashboard/requests/${recordId}` : `/pro/jobs/${recordId}`;
    if (table === "bids") return record?.provider_id === userId ? `/pro/jobs/${record.inquiry_id}` : `/dashboard/requests/${record?.inquiry_id}`;
    if (table === "business_work_posts" || table === "shift_applications") return record?.owner_user_id === userId ? "/dashboard/business" : "/pro/shifts";
    return "/dashboard/notifications";
  };
  const results = recipients.size || emailRecipients.size
    ? await Promise.all([
      ...[...recipients].map(userId => notifyJobEvent({ ...payload, action: "admin_record_updated", userId, actionPath: pathFor(userId) })),
      ...[...emailRecipients].map(email => notifyJobEvent({ ...payload, action: "admin_record_updated", email })),
    ])
    : [await notifyJobEvent({ ...payload, action: "admin_operations_updated", message: `An administrator updated ${label}. Review the admin history for details.` })];
  if (results.some(result => !result.ok)) throw new Error("Record saved, but its notification could not be queued. Check notification processing.");
}
