import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

type SettingsReader = {
  from(table: "admin_settings"): {
    select(columns: "key,value"): {
      in(column: "key", keys: string[]): Promise<{
        data: Array<{ key: string; value: string | null }> | null;
        error: { message: string } | null;
      }>;
    };
  };
};

export async function readSettings(keys: string[]) {
  const db = createAdminSupabaseClient() as unknown as SettingsReader;
  const { data, error } = await db.from("admin_settings").select("key,value").in("key", keys);
  if (error) throw new Error(error.message);
  return new Map((data || []).map(row => [row.key, row.value ?? ""]));
}
