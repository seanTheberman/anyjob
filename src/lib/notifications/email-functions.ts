import "server-only";
import { checkExpoReceipts } from "@/lib/notifications/expo-push";
import { after } from "next/server";

import { notificationFunctionByAction } from "@/lib/notifications/event-catalog";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

type NotificationResult = { ok: boolean; body?: Record<string, any>; error?: string; status?: number };

type InvokeOptions = {
  functionName: string;
  payload: Record<string, unknown>;
  useServiceRole?: boolean;
};

export async function invokeEmailFunction({ functionName, payload, useServiceRole = true }: InvokeOptions) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const apiKey = useServiceRole ? serviceRoleKey : anonKey;

  if (!supabaseUrl || !apiKey) {
    return { ok: false, error: "Missing Supabase function environment variables" };
  }

  try {
    const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/functions/v1/${functionName}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(payload.action === "process_pending_email_outbox" ? 25000 : 8000),
      cache: "no-store",
    });

    const body = await response.json();
    if (!response.ok || !body || typeof body !== "object" || body.error || body.ok === false || Number(body.failed) > 0) {
      return { ok: false, status: response.status, error: body?.error || "Function call failed", body };
    }

    return { ok: true, body };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Function call failed",
    };
  }
}

export async function notifyJobEvent(payload: Record<string, unknown>): Promise<NotificationResult> {
  const action = typeof payload.action === "string" ? payload.action : "";
  const functionName = notificationFunctionByAction[action];
  if (!functionName) return { ok: false, error: "Unknown notification event" };
  // Workers are execution commands, not new user events to enqueue recursively.
  if (action.startsWith("process_")) {
    return invokeEmailFunction({ functionName, payload: { tenantSlug: "default", ...payload } });
  }
  try {
    const id = await enqueueNotification(payload);
    // Persistence is the acknowledgement. A failed fast path must not cause
    // callers to undo a successful business action or enqueue it again.
    try {
      const result = await dispatchNotificationEvents(id);
      return { ok: true, body: { queued: true, dispatchId: id, ...result } };
    } catch {
      return { ok: true, body: { queued: true, dispatchId: id, pending: 1 } };
    }
  } catch (error) {
    // Callers must distinguish enqueue failure from an accepted durable event.
    return { ok: false, error: error instanceof Error ? error.message : "Notification could not be queued" };
  }
}

async function enqueueNotification(payload: Record<string, unknown>) {
  const action = typeof payload.action === "string" ? payload.action : "";
  if (!notificationFunctionByAction[action]) throw new Error("Unknown notification event");
  const admin = createAdminSupabaseClient() as any;
  // Keep the timestamp fixed across worker retries, including handlers whose
  // original key used the current minute/day when a timestamp was omitted.
  const event = { tenantSlug: "default", changedAt: new Date().toISOString(), ...payload };
  const { data, error } = await admin.from("notification_dispatch_events")
    .insert({ action, payload: event }).select("id").single();
  if (error || !data?.id) throw new Error("Notification could not be durably queued");
  return String(data.id);
}

export async function dispatchNotificationEvents(id?: string) {
  const admin = createAdminSupabaseClient() as any;
  const { data, error } = await admin.rpc("claim_notification_dispatch", { p_id: id || null, p_limit: id ? 1 : 50 });
  if (error) throw new Error("Notification work could not be claimed");
  const claimed = (data || []) as any[];
  const results: boolean[] = [];
  // Bound concurrent Edge requests while draining a useful batch each cron run.
  for (let offset = 0; offset < claimed.length; offset += 25) {
    results.push(...await Promise.all(claimed.slice(offset, offset + 25).map(async (event: any) => {
      if (event.action === "expo_receipts") {
        const summary=await checkExpoReceipts(event.payload?.tickets);
        if (summary) {
          const saved=await admin.from("notification_dispatch_events").update({
            status:"accepted",accepted_at:new Date().toISOString(),lease_token:null,
            payload:summary,last_error:null,
          }).eq("id",event.id).eq("status","processing").eq("lease_token",event.lease_token).select("id").maybeSingle();
          if (saved.error || !saved.data) throw new Error("Receipt acknowledgement lease lost");
          return true;
        }
        const retry=await admin.rpc("finish_notification_dispatch",{
          p_id:event.id,p_lease:event.lease_token,p_error:"Expo receipts not available",
        });
        if (retry.error || !retry.data) throw new Error("Receipt lease lost");
        return false;
      }
      const functionName = notificationFunctionByAction[event.action];
      const result = functionName ? await invokeEmailFunction({ functionName, payload: event.payload })
        : { ok: false, error: "Unknown notification event" };
      const failure = result.ok ? null : "Notification handler did not acknowledge durable delivery";
      const saved = await admin.rpc("finish_notification_dispatch", {
        p_id: event.id, p_lease: event.lease_token, p_error: failure,
      });
      if (saved.error || saved.data !== true) throw new Error("Notification acknowledgement lease was lost");
      return !failure;
    })));
  }
  return { processed: results.length, accepted: results.filter(Boolean).length, pending: results.filter(value => !value).length };
}

export async function scheduleJobEvent(payload: Record<string, unknown>) {
  // Await persistence BEFORE returning the business response. `after` is only
  // the fast path; cron recovers an event if that callback never runs.
  const id = await enqueueNotification(payload);
  wakeNotification(id);
  return id;
}

export function wakeNotification(id: string) {
  after(async () => {
    try { await dispatchNotificationEvents(id); }
    catch { console.error("Notification retained for scheduled retry:", id); }
  });
}
