import { NextResponse } from "next/server";

import { getFastAuthUser } from "@/lib/auth/fast-user";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const auth = await createServerSupabaseClient();
  const fastUser = await getFastAuthUser(auth);
  if (!fastUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { token?: string; platform?: string; deviceName?: string };
  const token = String(body.token || "").trim();
  if (!/^ExponentPushToken\[[^\]]+\]$/.test(token) && !/^ExpoPushToken\[[^\]]+\]$/.test(token)) {
    return NextResponse.json({ error: "Invalid Expo push token." }, { status: 400 });
  }
  const admin = createAdminSupabaseClient() as any;
  const { error } = await admin.from("user_push_tokens").upsert({
    user_id: fastUser.id,
    expo_push_token: token,
    platform: String(body.platform || "unknown").slice(0, 20),
    device_name: String(body.deviceName || "").slice(0, 120) || null,
    is_active: true,
    last_seen_at: new Date().toISOString(),
  }, { onConflict: "expo_push_token" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
