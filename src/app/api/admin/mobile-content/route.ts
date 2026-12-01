import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminForbidden, getAdminApiUser, logAdminAction } from "@/lib/auth/admin-api";
import {
  MOBILE_CONTENT_CATALOG,
  MOBILE_CONTENT_KEYS,
  customMobileContentDefinition,
  isCustomMobileContentKey,
} from "@/lib/mobile-content/catalog";
import { SERVICE_ICON_OPTIONS } from "@/lib/mobile-content/service-categories";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

type ContentAction = "draft" | "publish" | "rollback";
type ContentRow = Record<string, unknown>;

function validatedRows(entries: unknown[], adminId: string) {
  const catalog = new Map(MOBILE_CONTENT_CATALOG.map((item) => [item.key, item]));
  const now = new Date().toISOString();
  const rows: ContentRow[] = [];

  for (const input of entries) {
    if (!input || typeof input !== "object") continue;
    const record = input as Record<string, unknown>;
    const key = typeof record.key === "string" ? record.key : "";
    const value = typeof record.value === "string" ? record.value.trim() : "";
    const definition = catalog.get(key) || (isCustomMobileContentKey(key) ? customMobileContentDefinition(key) : null);
    if (!definition || (!MOBILE_CONTENT_KEYS.has(key) && !isCustomMobileContentKey(key))) continue;
    if (value.length > 4000) throw new Error(`${definition.label} is too long.`);
    if (definition.type === "url" && value) {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        throw new Error(`${definition.label} must be a valid HTTPS URL.`);
      }
      if (url.protocol !== "https:") throw new Error(`${definition.label} must use HTTPS.`);
    }
    if (definition.control === "icon" && !SERVICE_ICON_OPTIONS.some((option) => option.value === value)) {
      throw new Error(`${definition.label} has an unsupported icon.`);
    }
    rows.push({
      content_key: key,
      section: definition.section,
      label: definition.label,
      value,
      default_value: definition.defaultValue,
      description: definition.description,
      content_type: definition.type,
      is_active: true,
      updated_by: adminId,
      updated_at: now,
    });
  }
  return rows;
}

export async function POST(request: Request) {
  try {
    const admin = await getAdminApiUser();
    if (!admin) return adminForbidden();

    const body = (await request.json().catch(() => ({}))) as {
      action?: ContentAction;
      entries?: unknown;
      batchId?: unknown;
    };
    const action: ContentAction = body.action === "draft" || body.action === "rollback" ? body.action : "publish";
    const supabase = createAdminSupabaseClient() as any;

    if (action === "rollback") {
      const batchId = typeof body.batchId === "string" ? body.batchId : "";
      if (!batchId) return NextResponse.json({ error: "Revision batch is required." }, { status: 400 });
      const { data: revisions, error: revisionError } = await supabase
        .from("app_content_revisions")
        .select("*")
        .eq("batch_id", batchId)
        .eq("status", "published");
      if (revisionError) return NextResponse.json({ error: revisionError.message }, { status: 500 });
      if (!revisions?.length) return NextResponse.json({ error: "Published revision not found." }, { status: 404 });

      const now = new Date().toISOString();
      const restoredRows = revisions.map((item: any) => ({
        content_key: item.content_key,
        section: item.section,
        label: item.label,
        value: item.previous_value ?? item.default_value ?? "",
        default_value: item.default_value ?? "",
        description: item.description ?? "",
        content_type: item.content_type ?? "text",
        is_active: true,
        updated_by: admin.id,
        updated_at: now,
      }));
      const { error: restoreError } = await supabase.from("app_content_entries").upsert(restoredRows, { onConflict: "content_key" });
      if (restoreError) return NextResponse.json({ error: restoreError.message }, { status: 500 });
      await supabase.from("app_content_revisions").update({ status: "rolled_back", rolled_back_at: now }).eq("batch_id", batchId);
      await logAdminAction({
        actorId: admin.id,
        action: "mobile_content.rollback",
        targetType: "app_content_revisions",
        targetId: batchId,
        metadata: { keys: restoredRows.map((row: any) => row.content_key) },
      });
      return NextResponse.json({ ok: true, message: `Rolled back ${restoredRows.length} content entries.` });
    }

    const entries = Array.isArray(body.entries) ? body.entries : [];
    let rows: ContentRow[];
    try {
      rows = validatedRows(entries, admin.id);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid content." }, { status: 400 });
    }
    if (!rows.length) return NextResponse.json({ error: "No valid content entries provided." }, { status: 400 });

    const keys = rows.map((row) => String(row.content_key));
    const { data: currentEntries } = await supabase.from("app_content_entries").select("content_key,value").in("content_key", keys);
    const current = new Map((currentEntries || []).map((item: any) => [String(item.content_key), String(item.value || "")]));
    const batchId = randomUUID();
    const now = new Date().toISOString();
    const revisions = rows.map((row) => ({
      batch_id: batchId,
      content_key: row.content_key,
      section: row.section,
      label: row.label,
      value: row.value,
      previous_value: current.has(String(row.content_key)) ? current.get(String(row.content_key)) : null,
      default_value: row.default_value,
      description: row.description,
      content_type: row.content_type,
      status: action === "publish" ? "published" : "draft",
      created_by: admin.id,
      created_at: now,
      published_at: action === "publish" ? now : null,
    }));
    const { error: revisionError } = await supabase.from("app_content_revisions").insert(revisions);
    if (revisionError) return NextResponse.json({ error: revisionError.message }, { status: 500 });

    if (action === "publish") {
      const { error } = await supabase.from("app_content_entries").upsert(rows, { onConflict: "content_key" });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    await logAdminAction({
      actorId: admin.id,
      action: `mobile_content.${action}`,
      targetType: "app_content_revisions",
      targetId: batchId,
      metadata: { keys },
    });
    return NextResponse.json({
      ok: true,
      batchId,
      message: action === "draft" ? `Saved ${rows.length} entries as a draft.` : `Published ${rows.length} content updates.`,
    });
  } catch (error) {
    console.error("Mobile content save failed:", error);
    return NextResponse.json({ error: "Failed to save mobile content" }, { status: 500 });
  }
}
