"use server";

import { redirect } from "next/navigation";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function updatePublicEmailPreferences(formData: FormData) {
  const token = String(formData.get("token") || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) redirect("/email-preferences?error=invalid");

  const marketingEmails = formData.get("marketing_emails") === "on";
  const admin = createAdminSupabaseClient() as never as { from(table: string): any };
  const { data: current, error: lookupError } = await admin.from("user_notification_preferences")
    .select("marketing_emails,marketing_consent_at").eq("unsubscribe_token", token).maybeSingle();
  if (lookupError) redirect(`/email-preferences?token=${encodeURIComponent(token)}&error=save`);
  if (!current) redirect("/email-preferences?error=invalid");
  const { data, error } = await admin
    .from("user_notification_preferences")
    .update({
      message_emails: formData.get("message_emails") === "on",
      activity_digest_emails: formData.get("activity_digest_emails") === "on",
      marketing_emails: marketingEmails,
      marketing_consent_at: marketingEmails ? current.marketing_consent_at || new Date().toISOString() : null,
    })
    .eq("unsubscribe_token", token)
    .select("user_id").maybeSingle();

  redirect(`/email-preferences?token=${encodeURIComponent(token)}&${error || !data ? "error=save" : "saved=1"}`);
}
