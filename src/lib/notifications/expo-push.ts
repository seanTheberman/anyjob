import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";

type PushResult = { requested: number; delivered: number; failed: number };

export async function sendExpoPushNotifications(input: {
  userIds: string[];
  title: string;
  body: string;
  actionUrl?: string | null;
  broadcastId: string;
}): Promise<PushResult> {
  if (!input.userIds.length) return { requested: 0, delivered: 0, failed: 0 };
  const admin = createAdminSupabaseClient() as any;
  const { data: tokens, error } = await admin
    .from("user_push_tokens")
    .select("expo_push_token")
    .in("user_id", input.userIds)
    .eq("is_active", true);
  if (error || !tokens?.length) return { requested: 0, delivered: 0, failed: 0 };

  const messages = tokens.map((row: any) => ({
    to: row.expo_push_token,
    sound: "default",
    title: input.title,
    body: input.body,
    data: { actionUrl: input.actionUrl || "/", broadcastId: input.broadcastId },
  }));
  let delivered = 0;
  let failed = 0;
  for (let index = 0; index < messages.length; index += 100) {
    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(messages.slice(index, index + 100)),
    });
    const payload = await response.json().catch(() => ({})) as { data?: Array<{ status?: string }> };
    if (!response.ok) {
      failed += messages.slice(index, index + 100).length;
      continue;
    }
    for (const ticket of payload.data || []) {
      if (ticket.status === "ok") delivered += 1;
      else failed += 1;
    }
  }
  return { requested: messages.length, delivered, failed };
}
