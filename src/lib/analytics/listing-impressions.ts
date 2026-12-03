import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export type ListingImpression = {
  listingType: "provider" | "job" | "business_shift";
  listingId: string;
  ownerUserId: string;
};

export async function recordListingImpressions(
  items: ListingImpression[],
  viewerUserId?: string | null,
) {
  const unique = Array.from(new Map(
    items
      .filter((item) => item.listingId && item.ownerUserId)
      .map((item) => [`${item.listingType}:${item.listingId}`, item]),
  ).values()).slice(0, 100);
  if (!unique.length) return;

  const supabase = createAdminSupabaseClient() as never as { rpc(name: string, args: Record<string, unknown>): Promise<{ error: { message: string } | null }> };
  const { error } = await supabase.rpc("record_listing_impressions", {
    p_items: unique.map((item) => ({
      listing_type: item.listingType,
      listing_id: item.listingId,
      owner_user_id: item.ownerUserId,
    })),
    p_viewer_user_id: viewerUserId || null,
  });
  if (error) throw error;
}
