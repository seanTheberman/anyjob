import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

// "delivered" is the legacy field name for Expo ticket acceptance, not a device receipt.
type PushResult = { requested: number; delivered: number; failed: number; untracked?: number };

export async function sendExpoPushNotifications(input: {
  userIds: string[]; title: string; body: string; actionUrl?: string | null; broadcastId: string;
}): Promise<PushResult> {
  if (!input.userIds.length) return { requested: 0, delivered: 0, failed: 0 };
  const admin = createAdminSupabaseClient() as any;
  const { data: preferences, error: preferenceError } = await admin.from("user_notification_preferences")
    .select("user_id,push_notifications").in("user_id", input.userIds);
  if (preferenceError) throw new Error("Push preferences could not be checked");
  const optedOut = new Set((preferences || []).filter((row: any) => row.push_notifications === false).map((row: any) => row.user_id));
  const eligible = input.userIds.filter(id => !optedOut.has(id));
  if (!eligible.length) return { requested: 0, delivered: 0, failed: 0 };
  const { data: tokens, error } = await admin.from("user_push_tokens").select("expo_push_token").in("user_id", eligible).eq("is_active", true);
  if (error) throw new Error("Push devices could not be loaded");
  const uniqueTokens = [...new Set<string>((tokens || []).map((row: any) => row.expo_push_token))];
  const messages = uniqueTokens.map(token => ({ to: token, sound: "default", channelId: "default",
    title: input.title, body: input.body, data: { actionUrl: input.actionUrl || "/", broadcastId: input.broadcastId } }));
  let delivered = 0, failed = 0, untracked = 0;
  const tickets:string[] = [];
  const send = (batch:typeof messages) => fetch("https://exp.host/--/api/v2/push/send", {
    method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify(batch),signal:AbortSignal.timeout(10000),
  });
  for (let index = 0; index < messages.length; index += 100) {
    const batch = messages.slice(index, index + 100);
    try {
      let response = await send(batch);
      // Retry a refused request once. Timeout/5xx may follow acceptance.
      if (response.status === 429) {
        const wait = Number(response.headers?.get("retry-after") || 1);
        if (Number.isFinite(wait) && wait >= 0 && wait <= 3) {
          await new Promise(resolve=>setTimeout(resolve, Math.max(250,wait*1000)));
          response=await send(batch);
        }
      }
      const payload = await response.json().catch(() => ({})) as { data?: Array<{ id?:string; status?: string; details?: { error?: string } }> };
      if (!response.ok || !Array.isArray(payload.data)) { failed += batch.length; continue; }
      for (let offset = 0; offset < batch.length; offset++) {
        const ticket = payload.data[offset];
        if (ticket?.status === "ok" && ticket.id) {
          delivered++;
          tickets.push(ticket.id);
        }
        else {
          failed++;
          if (ticket?.details?.error === "DeviceNotRegistered") {
            try {
            const { error: deactivateError } = await admin.from("user_push_tokens").update({ is_active: false }).eq("expo_push_token", batch[offset].to);
            if (deactivateError) console.error("Expired push token could not be disabled");
            } catch { console.error("Push token update unavailable"); }
          }
        }
      }
    } catch { failed += batch.length; }
  }
  // Receipt checks share the existing leased queue. No new scheduler or idle polling.
  if (tickets.length) {
    const checks = [];
    for (let i=0; i<tickets.length; i+=100) checks.push({
      action:"expo_receipts", payload:{tickets:tickets.slice(i,i+100)},
      available_at:new Date(Date.now()+15*60000).toISOString(),
    });
    try {
      const {error} = await admin.from("notification_dispatch_events").insert(checks);
      if (error) untracked=tickets.length;
    } catch { untracked=tickets.length; }
  }
  return { requested: messages.length, delivered, failed, ...(untracked ? {untracked} : {}) };
}

// A receipt acknowledges the push provider, not display on the device.
// A retry of this work item can only read receipts, never resend a push.
export async function checkExpoReceipts(tickets: string[]) {
  if (!Array.isArray(tickets) || !tickets.length || tickets.length>100) return null;
  try {
    const response=await fetch("https://exp.host/--/api/v2/push/getReceipts", {
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids:tickets}),
      signal:AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const {data}=await response.json();
    if (!tickets.every(id=>["ok","error"].includes(data?.[id]?.status))) return null;
    const rejected=tickets.filter(id=>data[id].status==="error").length;
    return {accepted:tickets.length-rejected,rejected};
  } catch { return null; }
}
