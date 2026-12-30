import "server-only";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth/admin";
import { logAdminAction } from "@/lib/auth/admin-api";
import { notifyJobEvent } from "@/lib/notifications/email-functions";
import { sendExpoPushNotifications } from "@/lib/notifications/expo-push";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export type AdminNotification = {
  id: string;
  title: string;
  message: string;
  type: string;
  actionUrl: string | null;
  isRead: boolean;
  createdAt: string | null;
  recipientCount?: number;
  audience?: string;
  broadcastId?: string;
};

export type EmailDeliveryHealth = {
  configured: boolean | null;
  fromEmail: string;
  smtpHost: string;
  pending: number | null;
  failed: number | null;
  sentLastSevenDays: number | null;
  outbox: {push:{accepted:number;rejected:number}; sending:number; uncertain:number; exhausted:number; due:number} | null;
  latestSentAt: string | null;
  captureEnabled: boolean | null;
  dispatchPending: number | null;
  dispatchFailed: number | null;
  deadLetters: { id: string; action: string; event_type: string | null; attempts: number; created_at: string }[];
};

type AnyRecord = Record<string, unknown>;
type BroadcastAudience = "all" | "buyers" | "providers" | "businesses";

const broadcastAudiences = new Set(["all", "buyers", "providers", "businesses"]);

function formatType(value: string) {
  return value
    .split(/[_-]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ") || "Notification";
}

export function formatNotificationType(value: string) {
  return formatType(value);
}

export function notificationTime(value: string | null) {
  if (!value) return "Unknown";
  const diff = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(diff) || diff < 0) return "Recently";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${Math.max(minutes, 1)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

async function fetchAllRows(table: string, select: string, limit = 10000): Promise<AnyRecord[]> {
  const supabase = createAdminSupabaseClient() as never as {
    from(name: string): {
      select(columns: string): {
        range(from: number, to: number): Promise<{ data: AnyRecord[] | null; error: { message: string } | null }>;
      };
    };
  };
  const batchSize = 1000;
  const rows: AnyRecord[] = [];

  for (let from = 0; from < limit; from += batchSize) {
    const { data, error } = await supabase.from(table).select(select).range(from, Math.min(from + batchSize - 1, limit - 1));
    if (error || !data?.length) break;
    rows.push(...data);
    if (data.length < batchSize) break;
  }

  return rows;
}

async function getBroadcastRecipients(audience: BroadcastAudience) {
  const [profiles, sellers, businesses] = await Promise.all([
    fetchAllRows("eloo_profiles", "id,role,email"),
    audience === "providers" ? fetchAllRows("sellers", "id") : Promise.resolve([]),
    audience === "businesses" ? fetchAllRows("business_profiles", "owner_user_id,status") : Promise.resolve([]),
  ]);

  const profileIds = new Set(profiles.map((profile) => String(profile.id || "")).filter(Boolean));
  const recipients = new Set<string>();

  if (audience === "all") {
    for (const profile of profiles) {
      const role = String(profile.role || "").toLowerCase();
      const id = String(profile.id || "");
      if (id && role !== "admin") recipients.add(id);
    }
  }

  if (audience === "buyers") {
    for (const profile of profiles) {
      const role = String(profile.role || "").toLowerCase();
      const id = String(profile.id || "");
      if (id && ["client", "buyer"].includes(role)) recipients.add(id);
    }
  }

  if (audience === "providers") {
    const sellerIds = new Set(sellers.map((seller) => String(seller.id || "")).filter(Boolean));
    for (const profile of profiles) {
      const role = String(profile.role || "").toLowerCase();
      const id = String(profile.id || "");
      if (id && (["provider", "seller"].includes(role) || sellerIds.has(id))) recipients.add(id);
    }
  }

  if (audience === "businesses") {
    for (const business of businesses) {
      const ownerId = String(business.owner_user_id || "");
      if (ownerId && profileIds.has(ownerId)) recipients.add(ownerId);
    }
  }

  return Array.from(recipients);
}

function normalizeActionUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") || trimmed.startsWith("https://") || trimmed.startsWith("http://")) return trimmed;
  return `/${trimmed}`;
}

function audienceLabel(value: string) {
  if (value === "buyers") return "Buyers";
  if (value === "providers") return "Providers";
  if (value === "businesses") return "Businesses";
  return "Everyone";
}

export async function getUnreadAdminNotificationCount() {
  const supabase = createAdminSupabaseClient();
  const { count, error } = await supabase
    .from("eloo_notifications")
    .select("id", { count: "exact", head: true })
    .is("user_id", null)
    .eq("is_read", false);

  if (error) return 0;
  return count || 0;
}

export async function getAdminNotifications() {
  const supabase = createAdminSupabaseClient();
  const client = supabase as never as {
    from(table: string): {
      select(columns: string): {
        order(column: string, options?: { ascending?: boolean }): {
          limit(count: number): Promise<{ data: AnyRecord[] | null; error: { message: string } | null }>;
        };
      };
    };
  };
  const { data, error } = await client
    .from("eloo_notifications")
    .select("id,user_id,title,message,type,action_url,is_read,created_at,data")
    .order("created_at", { ascending: false })
    .limit(500);

  if (error || !data) {
    return {
      notifications: [] as AdminNotification[],
      unreadCount: 0,
    };
  }

  const grouped = new Map<string, AdminNotification>();
  for (const row of data) {
    const dataValue = (row.data || {}) as AnyRecord;
    const broadcastId = typeof dataValue.broadcast_id === "string" ? dataValue.broadcast_id : "";
    const groupKey = broadcastId ? `broadcast:${broadcastId}` : String(row.id);
    const existing = grouped.get(groupKey);
    if (existing) {
      existing.recipientCount = (existing.recipientCount || 1) + 1;
      existing.isRead = existing.isRead && row.is_read === true;
      continue;
    }

    grouped.set(groupKey, {
      id: String(row.id || groupKey),
      title: String(row.title || "Notification"),
      message: String(row.message || ""),
      type: String(row.type || "system"),
      actionUrl: typeof row.action_url === "string" ? row.action_url : null,
      isRead: row.is_read === true,
      createdAt: typeof row.created_at === "string" ? row.created_at : null,
      recipientCount: broadcastId ? 1 : undefined,
      audience: typeof dataValue.audience === "string" ? dataValue.audience : undefined,
      broadcastId: broadcastId || undefined,
    });
  }

  const notifications = Array.from(grouped.values()).slice(0, 100);

  return {
    notifications,
    unreadCount: notifications.filter((notification) => !notification.isRead && !notification.broadcastId).length,
  };
}

export async function getEmailDeliveryHealth(): Promise<EmailDeliveryHealth> {
  await requireAdmin();
  const supabase = createAdminSupabaseClient() as never as { from(table: string): any };
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [configResult, pendingResult, failedResult, sentResult, latestResult, dispatchPending, dispatchFailed, review, captureResult] = await Promise.all([
    supabase.from("tenant_email_configs").select("from_email,smtp_host,smtp_password,is_active").eq("is_active", true).limit(1).maybeSingle(),
    supabase.from("email_outbox").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("email_outbox").select("id", { count: "exact", head: true }).eq("status", "failed"),
    supabase.from("email_outbox").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", since),
    supabase.from("email_outbox").select("sent_at").eq("status", "sent").order("sent_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("notification_dispatch_events").select("id", { count: "exact", head: true }).in("status", ["pending", "processing"]),
    supabase.from("notification_dispatch_events").select("id,action,event_type:payload->>notificationType,attempts,created_at", { count: "exact" }).eq("status", "dead_letter").order("created_at", { ascending: false }).limit(20),
    (supabase as any).rpc("outbox_review_summary"),
    supabase.from("notification_capture_settings").select("enabled").eq("singleton", true).maybeSingle(),
  ]);
  const config = configResult.data;
  return {
    configured: configResult.error ? null : Boolean(config?.is_active && config?.smtp_host && config?.smtp_password),
    fromEmail: String(config?.from_email || "Not configured"),
    smtpHost: String(config?.smtp_host || "Not configured"),
    outbox: review.error ? null : review.data,
    pending: pendingResult.error ? null : pendingResult.count ?? null,
    failed: failedResult.error ? null : failedResult.count ?? null,
    sentLastSevenDays: sentResult.error ? null : sentResult.count ?? null,
    latestSentAt: latestResult.data?.sent_at || null,
    captureEnabled: captureResult.error || !captureResult.data ? null : captureResult.data.enabled === true,
    dispatchPending: dispatchPending.error ? null : dispatchPending.count ?? null,
    dispatchFailed: dispatchFailed.error ? null : dispatchFailed.count ?? null,
    deadLetters: dispatchFailed.data || [],
  };
}

export async function sendAdminBroadcastNotification(formData: FormData) {
  "use server";

  const admin = await requireAdmin();
  const title = String(formData.get("title") || "").trim().slice(0, 120);
  const message = String(formData.get("message") || "").trim().slice(0, 800);
  const rawAudience = String(formData.get("audience") || "all");
  const audience = (broadcastAudiences.has(rawAudience) ? rawAudience : "all") as BroadcastAudience;
  const actionUrl = normalizeActionUrl(String(formData.get("action_url") || ""));
  const sendEmail = true;
  const sendPush = formData.get("send_push") === "on";

  if (!title || !message) {
    redirect("/admin/notifications?broadcast_error=missing_fields");
  }

  const recipientIds = await getBroadcastRecipients(audience);
  if (!recipientIds.length) {
    redirect(`/admin/notifications?broadcast_error=no_recipients&audience=${encodeURIComponent(audience)}`);
  }

  const supabase = createAdminSupabaseClient();
  const broadcastId = randomUUID();
  const now = new Date().toISOString();
  const rows = recipientIds.map((userId) => ({
    user_id: userId,
    title,
    message,
    type: "admin_broadcast",
    action_url: actionUrl,
    is_read: false,
    created_at: now,
    data: {
      broadcast_id: broadcastId,
      audience,
      audience_label: audienceLabel(audience),
      sent_by: admin.id,
      email_dedupe_key: `promo:${broadcastId}:${userId}`,
      email_category: "marketing",
    },
  }));

  for (let index = 0; index < rows.length; index += 500) {
    const { error } = await supabase.from("eloo_notifications").insert(rows.slice(index, index + 500));
    if (error) {
      redirect(`/admin/notifications?broadcast_error=${encodeURIComponent(error.message)}`);
    }
  }

  const { data: recipientProfiles } = await supabase
    .from("eloo_profiles")
    .select("id,email")
    .in("id", recipientIds);

  const emailResults = sendEmail ? await Promise.allSettled(
    (recipientProfiles || []).filter((profile: { email?: string | null }) => Boolean(profile.email)).map((profile: { id: string; email?: string | null }) =>
      notifyJobEvent({
        action: "admin_broadcast_email",
        tenantSlug: "default",
        userId: profile.id,
        email: profile.email || undefined,
        campaignId: broadcastId,
        audience,
        title,
        subject: title,
        message,
        actionLabel: "Open AnyJob",
        actionPath: actionUrl || "/",
      })
    )
  ) : [];
  const emailDelivered = emailResults.filter((result) => (
    result.status === "fulfilled" && result.value?.ok === true && (result.value?.body as AnyRecord | undefined)?.sent === true
  )).length;
  const emailQueued = emailResults.filter((result) => (
    result.status === "fulfilled" && result.value?.ok === true && (result.value?.body as AnyRecord | undefined)?.queued === true
  )).length;
  const emailSkipped = emailResults.filter((result) => (
    result.status === "fulfilled" && result.value?.ok === true && (result.value?.body as AnyRecord | undefined)?.skipped === true
  )).length;
  const emailFailed = emailResults.length - emailDelivered - emailQueued - emailSkipped;
  const pushResult = sendPush
    ? await sendExpoPushNotifications({ userIds: recipientIds, title, body: message, actionUrl, broadcastId })
    : { requested: 0, delivered: 0, failed: 0 };

  await logAdminAction({
    actorId: admin.id,
    action: "notifications.broadcast",
    targetType: "notification_broadcast",
    targetId: broadcastId,
    metadata: {
      audience,
      recipientCount: recipientIds.length,
      title,
      actionUrl,
      channels: { inApp: recipientIds.length, emailDelivered, emailQueued, emailSkipped, emailFailed, push: pushResult },
    },
  });

  revalidatePath("/admin");
  revalidatePath("/admin/notifications");
  revalidatePath("/dashboard/notifications");
  revalidatePath("/pro/notifications");
  redirect(`/admin/notifications?broadcast_sent=${recipientIds.length}&audience=${encodeURIComponent(audience)}&email_sent=${emailDelivered}&email_queued=${emailQueued}&email_skipped=${emailSkipped}&email_failed=${emailFailed}&push_untracked=${pushResult.untracked ?? 0}&push_sent=${pushResult.delivered}&push_failed=${pushResult.failed}`);
}

export async function markAdminNotificationRead(formData: FormData) {
  "use server";

  const id = String(formData.get("id") || "");
  if (!id) return;

  const supabase = createAdminSupabaseClient();
  await supabase.from("eloo_notifications").update({ is_read: true }).eq("id", id);
  revalidatePath("/admin");
  revalidatePath("/admin/notifications");
}

export async function markAllAdminNotificationsRead() {
  "use server";

  const supabase = createAdminSupabaseClient();
  await supabase.from("eloo_notifications").update({ is_read: true }).eq("is_read", false);
  revalidatePath("/admin");
  revalidatePath("/admin/notifications");
}

export async function queueFailedNotification(id: string, actorId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error("Invalid notification identifier");
  const client = createAdminSupabaseClient() as never as { from(table: string): any };
  const { data, error } = await client.from("notification_dispatch_events")
    .update({ status: "pending", attempts: 0, available_at: new Date().toISOString(), lease_token: null, last_error: null })
    .eq("id", id).eq("status", "dead_letter").select("id").maybeSingle();
  if (error) throw new Error("The notification could not be queued for retry");
  if (data) await logAdminAction({ actorId, action: "notifications.retry", targetType: "notification_dispatch_events", targetId: id });
  return Boolean(data);
}

export async function retryFailedNotification(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  await queueFailedNotification(String(formData.get("dispatch_id") || ""), admin.id);
  revalidatePath("/admin/notifications");
}
