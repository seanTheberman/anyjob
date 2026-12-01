import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  MARKETPLACE_RUNTIME_KEYS,
  parseMarketplaceRuntimeSettings,
} from "./marketplace-runtime-config";

type LooseAdminClient = { from(table: string): any };

export async function getMarketplaceRuntimeSettings(adminClient?: LooseAdminClient) {
  const admin = adminClient || (createAdminSupabaseClient() as never as LooseAdminClient);
  const { data, error } = await admin
    .from("admin_settings")
    .select("key,value")
    .in("key", [...MARKETPLACE_RUNTIME_KEYS]);
  if (error) throw new Error(error.message);
  return parseMarketplaceRuntimeSettings(
    new Map((data || []).map((row: { key: string; value: string | null }) => [row.key, row.value])),
  );
}
