import { NextRequest, NextResponse } from "next/server";

import { getFastAuthUser } from "@/lib/auth/fast-user";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function currentUserId() {
  const supabase = await createServerSupabaseClient();
  return (await getFastAuthUser(supabase))?.id || null;
}

async function ensurePreferences(userId: string) {
  const admin = createAdminSupabaseClient() as never as { from(table: string): any };
  const existing = await admin
    .from("user_notification_preferences")
    .select("message_emails,activity_digest_emails,marketing_emails,push_notifications,marketing_consent_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return existing.data;

  const { error } = await admin
    .from("user_notification_preferences")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });

  if (error) throw error;
  const result = await admin.from("user_notification_preferences")
    .select("message_emails,activity_digest_emails,marketing_emails,push_notifications,marketing_consent_at")
    .eq("user_id", userId).single();
  if (result.error) throw result.error;
  return result.data;
}

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    return NextResponse.json({ preferences: await ensurePreferences(userId) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load preferences" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const fields = { messageEmails: "message_emails", activityDigestEmails: "activity_digest_emails", marketingEmails: "marketing_emails", pushNotifications: "push_notifications" } as const;
  if (!body || typeof body !== "object" || Array.isArray(body) || !Object.keys(body).length ||
    Object.entries(body).some(([key, value]) => !Object.hasOwn(fields, key) || typeof value !== "boolean")) {
    return NextResponse.json({ error: "Provide valid notification preferences." }, { status: 400 });
  }
  try {
    const current = await ensurePreferences(userId);
    const updates: Record<string, boolean | string | null> = {};
    for (const [key, column] of Object.entries(fields)) {
      if (Object.hasOwn(body, key)) updates[column] = body[key];
    }
    if (Object.hasOwn(body, "marketingEmails")) {
      if (!body.marketingEmails) updates.marketing_consent_at = null;
      else if (!current.marketing_emails || !current.marketing_consent_at) updates.marketing_consent_at = new Date().toISOString();
    }

    const admin = createAdminSupabaseClient() as never as { from(table: string): any };
    const { data, error } = await admin
      .from("user_notification_preferences")
      .update(updates)
      .eq("user_id", userId)
      .select("message_emails,activity_digest_emails,marketing_emails,push_notifications")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ preferences: data });
  } catch {
    return NextResponse.json({ error: "Could not save notification preferences. Please retry." }, { status: 503 });
  }
}
