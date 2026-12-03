"use server";

import { redirect } from "next/navigation";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function updatePublicEmailPreferences(formData: FormData) {
  const token = String(formData.get("token") || "");
  if (!/^[0-9a-f-]{36}$/i.test(token)) redirect("/email-preferences?error=invalid");

  const marketingEmails = formData.get("marketing_emails") === "on";
  const admin = createAdminSupabaseClient() as never as { from(table: string): any };
  const { error } = await admin
    .from("user_notification_preferences")
    .update({
      message_emails: formData.get("message_emails") === "on",
      activity_digest_emails: formData.get("activity_digest_emails") === "on",
      marketing_emails: marketingEmails,
      marketing_consent_at: marketingEmails ? new Date().toISOString() : null,
    })
    .eq("unsubscribe_token", token);

  redirect(`/email-preferences?token=${encodeURIComponent(token)}&${error ? "error=save" : "saved=1"}`);
}
