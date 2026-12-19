import { History } from "lucide-react";

import { MOBILE_CONTENT_CATALOG } from "@/lib/mobile-content/catalog";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AdminMobileContentPanel } from "../_components/AdminMobileContentPanel";
import { AdminButtonLink } from "../_components/AdminPrimitives";
import { AdminShell } from "../_components/AdminShell";

export const dynamic = "force-dynamic";

async function getSavedEntries() {
  const supabase = createAdminSupabaseClient() as never as {
    from(table: string): {
      select(columns: string): Promise<{
        data: Array<{ content_key: string; value: string; updated_at: string | null }> | null;
      }>;
    };
  };
  const { data } = await supabase.from("app_content_entries").select("content_key,value,updated_at");
  return (data || []).map((item) => ({
    key: String(item.content_key),
    value: String(item.value || ""),
    updatedAt: item.updated_at,
  }));
}

async function getRevisionBatches() {
  const supabase = createAdminSupabaseClient() as any;
  const { data, error } = await supabase
    .from("app_content_revisions")
    .select("batch_id,status,created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !data) return [];
  const batches = new Map<string, { batchId: string; status: "draft" | "published" | "rolled_back"; createdAt: string; itemCount: number }>();
  for (const row of data) {
    const batchId = String(row.batch_id || "");
    if (!batchId) continue;
    const existing = batches.get(batchId);
    if (existing) existing.itemCount += 1;
    else batches.set(batchId, {
      batchId,
      status: row.status === "draft" || row.status === "rolled_back" ? row.status : "published",
      createdAt: String(row.created_at || ""),
      itemCount: 1,
    });
  }
  return [...batches.values()].slice(0, 12);
}

export default async function AdminMobileContentPage() {
  const [savedEntries, revisionBatches] = await Promise.all([getSavedEntries(), getRevisionBatches()]);
  return (
    <AdminShell
      title="Web & mobile content"
      description="Publish shared category names, buyer-facing headings, banner copy, imagery, request steps, and core screen text without submitting a new native build."
      actions={
        <><AdminButtonLink href="/admin/service-categories">Service icons</AdminButtonLink>
        <AdminButtonLink href="/admin/history">
          <History className="h-4 w-4" />
          Audit changes
        </AdminButtonLink></>
      }
    >
      <AdminMobileContentPanel catalog={MOBILE_CONTENT_CATALOG} savedEntries={savedEntries} revisionBatches={revisionBatches} />
    </AdminShell>
  );
}
