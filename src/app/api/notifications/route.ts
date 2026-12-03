import { NextRequest, NextResponse } from "next/server";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getFastAuthUser } from "@/lib/auth/fast-user";

type NotificationRow = {
  id: string;
  title: string;
  message: string | null;
  type: string | null;
  action_url: string | null;
  is_read: boolean | null;
  created_at: string | null;
};

function normalize(row: NotificationRow) {
  return {
    id: row.id,
    title: row.title,
    message: row.message || "",
    type: row.type || "system",
    actionUrl: row.action_url,
    isRead: row.is_read === true,
    createdAt: row.created_at,
  };
}

async function currentUserId() {
  const supabase = await createServerSupabaseClient();
  return (await getFastAuthUser(supabase))?.id || null;
}

async function notificationsClient() {
  try {
    return createAdminSupabaseClient();
  } catch {
    return createServerSupabaseClient();
  }
}

export async function GET(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ notifications: [], unreadCount: 0 }, { status: 401 });
  }

  const limitParam = Number(request.nextUrl.searchParams.get("limit") || 100);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.floor(limitParam), 1), 100) : 100;
  const supabase = await notificationsClient();

  const [{ data, error }, { count, error: countError }] = await Promise.all([
    supabase
      .from("eloo_notifications")
      .select("id,title,message,type,action_url,is_read,created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit),
    supabase
      .from("eloo_notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .or("is_read.eq.false,is_read.is.null"),
  ]);

  if (error || countError || !data) {
    return NextResponse.json({ error: "Notifications are temporarily unavailable. Please retry." }, { status: 503 });
  }

  return NextResponse.json({
    notifications: data.map(normalize),
    unreadCount: count || 0,
  });
}

export async function PATCH(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid notification update" }, { status: 400 });
  }
  const id = typeof body.id === "string" ? body.id : "";
  const markAll = body.markAll === true;

  if (!id && !markAll) {
    return NextResponse.json({ error: "Notification id or markAll is required" }, { status: 400 });
  }
  if (!markAll && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid notification id" }, { status: 400 });
  }

  const supabase = await notificationsClient();
  const query = supabase
    .from("eloo_notifications")
    .update({ is_read: true })
    .eq("user_id", userId);

  const { data, error } = markAll
    ? await query.or("is_read.eq.false,is_read.is.null").select("id")
    : await query.eq("id", id).select("id").maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!markAll && !data) return NextResponse.json({ error: "Notification not found" }, { status: 404 });

  return NextResponse.json({ ok: true });
}
