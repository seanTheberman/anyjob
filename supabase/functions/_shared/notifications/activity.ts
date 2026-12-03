import { createAdminClient } from "../supabase-admin.ts";
import { cleanText } from "../tokens.ts";
import { retryPendingEmailOutbox, type TenantContext } from "../tenant-email.ts";
import { escapeHtml, fullAppUrl, sendNotificationEmail } from "./core.ts";

type DailyAnalyticsRow = {
  listing_type: string;
  listing_id: string;
  owner_user_id: string;
  impressions: number | null;
  unique_authenticated_viewers: number | null;
};

type UserSummary = {
  impressions: number;
  people: number;
  providerImpressions: number;
  jobImpressions: number;
  listingIds: Set<string>;
};

function weekKey() {
  const now = new Date();
  const day = now.getUTCDay() || 7;
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day + 1));
  return monday.toISOString().slice(0, 10);
}

function summaryFor(groups: Map<string, UserSummary>, userId: string) {
  const existing = groups.get(userId);
  if (existing) return existing;
  const created: UserSummary = {
    impressions: 0,
    people: 0,
    providerImpressions: 0,
    jobImpressions: 0,
    listingIds: new Set(),
  };
  groups.set(userId, created);
  return created;
}

export async function processWeeklyActivityEmails(
  context: TenantContext,
  body: Record<string, unknown> = {},
) {
  const supabase = createAdminClient();
  const days = Math.min(Math.max(Number(body.days || 7), 1), 31);
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const currentWeek = weekKey();
  const { data: analytics, error: analyticsError } = await supabase
    .from("listing_analytics_daily")
    .select("listing_type,listing_id,owner_user_id,impressions,unique_authenticated_viewers")
    .gte("event_date", since)
    .order("event_date", { ascending: false })
    .limit(5000);
  if (analyticsError) throw analyticsError;

  const groups = new Map<string, UserSummary>();
  for (const row of (analytics || []) as DailyAnalyticsRow[]) {
    if (!row.owner_user_id) continue;
    const summary = summaryFor(groups, row.owner_user_id);
    const impressions = Number(row.impressions || 0);
    summary.impressions += impressions;
    summary.people += Number(row.unique_authenticated_viewers || 0);
    summary.listingIds.add(row.listing_id);
    if (row.listing_type === "provider") summary.providerImpressions += impressions;
    else summary.jobImpressions += impressions;
  }

  const userIds = Array.from(groups.keys());
  const { data: profiles, error: profileError } = userIds.length
    ? await supabase.from("eloo_profiles").select("id,email,first_name,role").in("id", userIds)
    : { data: [], error: null };
  if (profileError) throw profileError;
  const profilesById = new Map((profiles || []).map((profile) => [profile.id, profile]));
  const digestResults = [];

  for (const [userId, summary] of groups) {
    const profile = profilesById.get(userId);
    const provider = ["provider", "seller", "contractor"].includes(cleanText(profile?.role).toLowerCase());
    const actionPath = provider ? "/pro" : "/dashboard/requests";
    digestResults.push(await sendNotificationEmail(context, {
      eventKey: "engagement.weekly_activity",
      dedupeKey: `weekly-activity:${userId}:${currentWeek}`,
      userId,
      email: cleanText(profile?.email),
      subject: `Your AnyJob activity: ${summary.impressions} listing views this week`,
      title: "Your weekly AnyJob activity",
      body: [
        `<p>Hi ${escapeHtml(cleanText(profile?.first_name, "there"))},</p>`,
        `<p>Your listings appeared <strong>${summary.impressions} times</strong> and reached at least <strong>${summary.people} signed-in people</strong> during the last ${days} days.</p>`,
        summary.providerImpressions ? `<p>Provider profile views: <strong>${summary.providerImpressions}</strong></p>` : "",
        summary.jobImpressions ? `<p>Job listing views: <strong>${summary.jobImpressions}</strong></p>` : "",
        `<p>These figures exclude your own views and may include anonymous visitors in the total impression count.</p>`,
      ].join(""),
      actionLabel: provider ? "Open provider dashboard" : "Open job dashboard",
      actionUrl: fullAppUrl(context, actionPath),
      sourceTable: "listing_analytics_daily",
      metadata: {
        period_start: since,
        impressions: summary.impressions,
        unique_authenticated_viewers: summary.people,
        listing_count: summary.listingIds.size,
      },
      category: "activity",
    }));
  }

  const { data: sellers, error: sellerError } = await supabase
    .from("sellers")
    .select("id,email,first_name,status")
    .eq("status", "approved")
    .limit(Math.min(Math.max(Number(body.sellerLimit || 250), 1), 1000));
  if (sellerError) throw sellerError;

  const boostResults = [];
  for (const seller of sellers || []) {
    const summary = groups.get(seller.id);
    const providerImpressions = summary?.providerImpressions || 0;
    if (providerImpressions > 20) continue;
    boostResults.push(await sendNotificationEmail(context, {
      eventKey: "marketing.boost_listing_prompt",
      dedupeKey: `boost-listing:${seller.id}:${currentWeek}`,
      userId: seller.id,
      email: cleanText(seller.email),
      subject: "Help more local customers find your AnyJob profile",
      title: "Boost your listing visibility",
      body: [
        `<p>Hi ${escapeHtml(cleanText(seller.first_name, "there"))},</p>`,
        `<p>Your provider profile appeared <strong>${providerImpressions} times</strong> during the last ${days} days.</p>`,
        `<p>Complete your profile, add recent work photos, and review the available plans to improve your position in matching and marketplace results.</p>`,
      ].join(""),
      actionLabel: "Review plans and visibility",
      actionUrl: fullAppUrl(context, "/pricing"),
      sourceTable: "sellers",
      sourceId: seller.id,
      metadata: { period_start: since, provider_impressions: providerImpressions },
      category: "marketing",
    }));
  }

  return {
    periodStart: since,
    digests: {
      processed: digestResults.length,
      sent: digestResults.filter((result) => (result as Record<string, unknown>).sent === true).length,
    },
    boostPrompts: {
      processed: boostResults.length,
      sent: boostResults.filter((result) => (result as Record<string, unknown>).sent === true).length,
    },
  };
}

export async function processPendingEmailOutbox(context: TenantContext, body: Record<string, unknown> = {}) {
  return retryPendingEmailOutbox(context, Number(body.limit || 50));
}
