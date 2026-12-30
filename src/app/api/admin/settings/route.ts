import { FEE_KEY, parseFees } from "@/lib/booking-token";
import { SOCIAL_LINKS, validSocialLink } from "@/lib/cms/footer";
import { getPolicySettingKeys } from "@/lib/cms/policy-definitions";
import { NextResponse } from "next/server";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { adminForbidden, getAdminApiUser, logAdminAction } from "@/lib/auth/admin-api";
import {
  MARKETPLACE_RUNTIME_KEYS,
  validateMarketplaceRuntimeSetting,
} from "@/lib/settings/marketplace-runtime-config";

export async function POST(request: Request) {
  try {
    const admin = await getAdminApiUser();
    if (!admin) return adminForbidden();

    const body = await request.json();
    const settings: unknown[] = Array.isArray(body.settings) ? body.settings : [];
    const now = new Date().toISOString();
    const rows = settings
      .filter((item: unknown): item is { key: string; value: string; groupTitle: string } => {
        if (!item || typeof item !== "object") return false;
        const record = item as Record<string, unknown>;
        return typeof record.key === "string" && typeof record.value === "string";
      })
      .map((item) => ({
        key: item.key,
        value: item.value,
        group_title: item.groupTitle || "General",
        updated_by: admin.id,
        updated_at: now,
      }));

    if (!rows.length) {
      return NextResponse.json({ error: "No settings provided" }, { status: 400 });
    }
    const policyKeys = new Set(getPolicySettingKeys());
    for (const row of rows) {
      if (row.key === FEE_KEY) {
        try { row.value = JSON.stringify(parseFees(row.value)); }
        catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
      }
      const link = SOCIAL_LINKS.find(link => link.key === row.key);
      if (link) {
        row.value = row.value.trim();
        if (!validSocialLink(link, row.value)) {
          return NextResponse.json({ error: `Enter an HTTPS link for ${link.label} or leave it blank.` }, { status: 400 });
        }
      }
      if (policyKeys.has(row.key) && !row.key.endsWith("_updated_label") && !row.value.trim()) {
        return NextResponse.json({ error: "Policy titles, introductions, headings and content cannot be blank." }, { status: 400 });
      }
      if (String(row.value).length > 100_000) {
        return NextResponse.json({ error: `${row.key} is too large` }, { status: 400 });
      }
      if (MARKETPLACE_RUNTIME_KEYS.has(row.key)) {
        const validationError = validateMarketplaceRuntimeSetting(row.key, row.value);
        if (validationError) {
          return NextResponse.json({ error: `${row.key} ${validationError}` }, { status: 400 });
        }
      }
    }

    const supabase = createAdminSupabaseClient() as never as {
      from(table: string): {
        upsert(values: Record<string, unknown>[], options?: { onConflict?: string }): Promise<{ error: { message: string } | null }>;
      };
    };
    const { error } = await supabase.from("admin_settings").upsert(rows, { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await logAdminAction({
      actorId: admin.id,
      action: "settings.save",
      targetType: "admin_settings",
      metadata: { keys: rows.map((row) => row.key) },
    });

    return NextResponse.json({ ok: true, message: `Saved ${rows.length} setting${rows.length === 1 ? "" : "s"}.` });
  } catch (error) {
    console.error("Admin settings save failed:", error);
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }
}
