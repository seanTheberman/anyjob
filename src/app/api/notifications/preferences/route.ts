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
    .select("message_emails,activity_digest_emails,marketing_emails,push_notifications")
    .eq("user_id", userId)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return existing.data;

  const { data, error } = await admin
    .from("user_notification_preferences")
    .insert({ user_id: userId })
    .select("message_emails,activity_digest_emails,marketing_emails,push_notifications")
    .single();

  if (error) throw error;
  return data;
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

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const current = await ensurePreferences(userId);
  const marketingEmails = typeof body.marketingEmails === "boolean"
    ? body.marketingEmails
    : current.marketing_emails;
  const updates = {
    message_emails: typeof body.messageEmails === "boolean" ? body.messageEmails : current.message_emails,
    activity_digest_emails: typeof body.activityDigestEmails === "boolean"
      ? body.activityDigestEmails
      : current.activity_digest_emails,
    marketing_emails: marketingEmails,
    push_notifications: typeof body.pushNotifications === "boolean"
      ? body.pushNotifications
      : current.push_notifications,
    marketing_consent_at: marketingEmails ? new Date().toISOString() : null,
  };

  const admin = createAdminSupabaseClient() as never as { from(table: string): any };
  const { data, error } = await admin
    .from("user_notification_preferences")
    .update(updates)
    .eq("user_id", userId)
    .select("message_emails,activity_digest_emails,marketing_emails,push_notifications")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ preferences: data });
}
