import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const SETTINGS_BATCH_SIZE = 40;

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
  const uniqueKeys = [...new Set(keys)];
  if (!uniqueKeys.length) return new Map<string, string>();

  const db = createAdminSupabaseClient() as unknown as SettingsReader;
  const batches: string[][] = [];
  for (let i = 0; i < uniqueKeys.length; i += SETTINGS_BATCH_SIZE) {
    batches.push(uniqueKeys.slice(i, i + SETTINGS_BATCH_SIZE));
  }

  const results = await Promise.all(
    batches.map((batch) => db.from("admin_settings").select("key,value").in("key", batch)),
  );

  const settings = new Map<string, string>();
  for (const { data, error } of results) {
    if (error) throw new Error(error.message);
    for (const row of data || []) {
      settings.set(row.key, row.value ?? "");
    }
  }
  return settings;
}
