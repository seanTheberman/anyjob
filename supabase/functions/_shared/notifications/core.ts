import { createAdminClient } from "../supabase-admin.ts";
import { cleanText } from "../tokens.ts";
import {
  brandedEmail,
  emailPreferenceForUser,
  queueAndSendEmail,
  type EmailCategory,
  type TenantContext,
} from "../tenant-email.ts";

export type AnyRow = Record<string, any>;

export function emailResultCounts(results: unknown[]) {
  const has = (result: unknown, field: string) => Boolean(result && typeof result === "object" && (result as AnyRow)[field] === true);
  return {
    processed: results.length,
    sent: results.filter((result) => has(result, "sent")).length,
    queued: results.filter((result) => has(result, "queued")).length,
    skipped: results.filter((result) => has(result, "skipped")).length,
  };
}

export const LIVE_STATUSES = ["submitted", "approved"];
export const CLOSED_STATUSES = [
  "accepted",
  "bid_accepted",
  "in_progress",
  "completed",
  "cancelled",
  "expired",
  "rejected",
  "filled",
];

export function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function label(value: unknown, fallback = "job") {
  const text = String(value || fallback).replaceAll("-", " ").replaceAll("_", " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : fallback;
}

export function compactDescription(value: unknown) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > 180 ? `${text.slice(0, 177)}...` : text;
}

export function fullTermsUrl(context: TenantContext, value: unknown) {
  const text = cleanText(value, "/pricing#terms");
  if (/^https?:\/\//i.test(text)) return text;
  return fullAppUrl(context, text);
}

export function fullAppUrl(context: TenantContext, path: string) {
  const baseUrl = cleanText(context.tenant.app_url, "https://www.anyjob.ie").replace(/\/$/, "");
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

export function escapeHtml(value: unknown) {
  return cleanText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatAcceptedAt(value: unknown) {
  const date = new Date(cleanText(value) || new Date().toISOString());
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "full",
    timeStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

export async function profileForUser(userId?: string | null) {
  if (!userId) return null;
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("eloo_profiles")
    .select("id,email,first_name,last_name,role")
    .eq("id", userId)
    .maybeSingle();
  return data;
}

export async function adminRecipients() {
  const supabase = createAdminClient();
  const [profiles, customUsers] = await Promise.all([
    supabase.from("eloo_profiles").select("id,email").eq("role", "admin"),
    supabase.from("custom_auth_users").select("supabase_user_id,email").eq("role", "admin").eq("status", "active"),
  ]);
  const recipients = new Map<string, { userId: string | null; email: string }>();

  for (const row of profiles.data || []) {
    const email = cleanText(row.email).toLowerCase();
    if (email) recipients.set(email, { userId: cleanText(row.id) || null, email });
  }
  for (const row of customUsers.data || []) {
    const email = cleanText(row.email).toLowerCase();
    if (email && !recipients.has(email)) {
      recipients.set(email, { userId: cleanText(row.supabase_user_id) || null, email });
    }
  }

  return [...recipients.values()];
}

export async function createInAppNotification(input: {
  userId?: string | null;
  title: string;
  message: string;
  type: string;
  actionUrl?: string | null;
  data?: Record<string, unknown>;
  dedupeKey?: string;
  emailDedupeKey?: string;
  emailCategory?: EmailCategory;
}) {
  if (!input.userId) return;
  const supabase = createAdminClient();
  // A stable primary key makes a retried durable event safe without resetting read state.
  let id: string | undefined;
  const notificationKey = input.dedupeKey || input.emailDedupeKey;
  if (notificationKey) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${input.userId}:${notificationKey}`));
    const hex = Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, "0")).join("");
    id = `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
  }
  const result = await supabase.from("eloo_notifications").insert({
    ...(id ? { id } : {}),
    user_id: input.userId,
    title: input.title,
    message: input.message,
    type: input.type,
    action_url: input.actionUrl || null,
    is_read: false,
    data: { ...input.data, ...(input.emailDedupeKey ? { email_dedupe_key: input.emailDedupeKey } : {}), email_category: input.emailCategory || "transactional" },
  });
  if (result?.error && !(id && result.error.code === "23505")) throw result.error;
}

export async function emailForUser(userId?: string | null, fallback?: string | null) {
  if (fallback) return fallback;
  const profile = await profileForUser(userId);
  return profile?.email || null;
}

export async function sendNotificationEmail(
  context: TenantContext,
  input: {
    eventKey: string;
    dedupeKey: string;
    userId?: string | null;
    email?: string | null;
    subject: string;
    title: string;
    body: string;
    actionLabel?: string;
    actionUrl?: string;
    sourceTable?: string;
    sourceId?: string;
    metadata?: Record<string, unknown>;
    category?: EmailCategory;
  }
) {
  const recipientEmail = await emailForUser(input.userId, input.email);
  if (!recipientEmail) throw new Error("Notification recipient email is missing");
  const category = input.category || "transactional";
  const preference = await emailPreferenceForUser(input.userId, category);
  if (!preference.allowed) return { skipped: true, reason: `${category}_email_disabled` };
  const preferencesUrl = preference.token
    ? fullAppUrl(context, `/email-preferences?token=${preference.token}`)
    : null;

  return queueAndSendEmail(context, {
    eventKey: input.eventKey,
    dedupeKey: input.dedupeKey,
    recipientUserId: input.userId || null,
    recipientEmail,
    subject: input.subject,
    html: brandedEmail(
      input.title,
      input.body,
      input.actionUrl && input.actionLabel ? { label: input.actionLabel, url: input.actionUrl } : undefined,
      { preferencesUrl, category },
    ),
    sourceTable: input.sourceTable || null,
    sourceId: input.sourceId || null,
    metadata: input.metadata || {},
  }, { background: true });
}

export async function getServiceInquiry(jobId: string) {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("service_inquiries")
    .select("id,user_id,email,first_name,last_name,category_slug,subcategory_slug,job_description,city,status,submitted_at,created_at,request_visibility,target_provider_id,provider_decision_status")
    .eq("id", jobId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function getBusinessPost(jobId: string) {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("business_work_posts")
    .select("id,owner_user_id,business_id,work_type,industry,niche,role_title,description,city,status,created_at")
    .eq("id", jobId)
    .maybeSingle();
  if (error) throw error;
  return data;
}
