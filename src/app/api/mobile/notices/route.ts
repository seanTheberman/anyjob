import { NextResponse } from "next/server";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  PLATFORM_WARNING_MESSAGES_KEY,
  parsePlatformWarningMessages,
} from "@/lib/safety/insurance-notice-copy";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = createAdminSupabaseClient() as never as {
      from(table: string): {
        select(columns: string): {
          eq(column: string, value: string): {
            maybeSingle(): Promise<{ data: { value: string | null } | null; error: { message: string } | null }>;
          };
        };
      };
    };
    const { data, error } = await supabase
      .from("admin_settings")
      .select("value")
      .eq("key", PLATFORM_WARNING_MESSAGES_KEY)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const notices = parsePlatformWarningMessages(data?.value)
      .filter((notice) => notice.enabled)
      .map(({ id, surface, severity, title, message }) => ({ id, surface, severity, title, message }));

    return NextResponse.json({ notices }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Mobile notices fetch failed:", error);
    return NextResponse.json({ error: "Failed to load notices" }, { status: 500 });
  }
}
