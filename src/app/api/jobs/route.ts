import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isAnyJobSelectInquiry } from "@/lib/anyjob-select";
import { getBuyerTrustForUsers } from "@/lib/badges/buyer-trust";
import { viewerCountryCode } from "@/lib/location/market-location";
import { NextRequest, NextResponse } from "next/server";
import { recordListingImpressions } from "@/lib/analytics/listing-impressions";

// Provider feeds are available before checkout. Do not expose new columns by default.
const listingFields = [
  "id", "first_name", "last_name", "category_slug", "subcategory_slug", "subcategory_slugs",
  "custom_tags", "service_type", "fulfillment_mode", "job_description", "job_urgency",
  "preferred_date", "preferred_time_start", "preferred_time_end", "flexible_timing",
  "estimated_duration_hours", "number_of_people_needed", "budget_range_min", "budget_range_max",
  "materials_provided", "equipment_needed", "request_visibility", "provider_decision_status",
  "status", "submitted_at", "created_at", "country_code", "country", "region",
];

function coarsePostalCode(postalCode?: string | null) {
  const prefix = postalCode?.trim().slice(0, 3);
  return prefix ? `${prefix} area` : "";
}

function distanceKm(fromLat?: number | null, fromLng?: number | null, toLat?: number | null, toLng?: number | null) {
  if (fromLat == null || fromLng == null || toLat == null || toLng == null) return null;
  const radiusKm = 6371;
  const latDelta = ((toLat - fromLat) * Math.PI) / 180;
  const lngDelta = ((toLng - fromLng) * Math.PI) / 180;
  const a =
    Math.sin(latDelta / 2) * Math.sin(latDelta / 2) +
    Math.cos((fromLat * Math.PI) / 180) *
      Math.cos((toLat * Math.PI) / 180) *
      Math.sin(lngDelta / 2) *
      Math.sin(lngDelta / 2);
  return Math.round(radiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function averageRating(rows: Array<{ rating?: number | null }>) {
  const values = rows.map((row) => Number(row.rating || 0)).filter((value) => Number.isFinite(value) && value > 0);
  if (!values.length) return 0;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

// GET: Fetch available jobs for providers to browse and bid on
export async function GET(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const admin = createAdminSupabaseClient() as never as { from(table: string): any };
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category");
    const city = searchParams.get("city");
    const marketCountry = await viewerCountryCode(request, user.id);

    // Fetch approved/open inquiries for bidding. In the current Supabase enum,
    // "submitted" is the live/admin-approved value and "pending" is review.
    let publicQuery = admin
      .from("service_inquiries")
      .select("*")
      .eq("status", "submitted")
      .eq("request_visibility", "public")
      .eq("country_code", marketCountry)
      .neq("user_id", user.id)
      .order("submitted_at", { ascending: false })
      .limit(100);

    let privateQuery = admin
      .from("service_inquiries")
      .select("*")
      .eq("request_visibility", "private")
      .eq("target_provider_id", user.id)
      .in("provider_decision_status", ["pending", "accepted"])
      .eq("country_code", marketCountry)
      .order("submitted_at", { ascending: false })
      .limit(100);

    if (category) {
      publicQuery = publicQuery.eq("category_slug", category);
      privateQuery = privateQuery.eq("category_slug", category);
    }
    if (city) {
      // Online work remains visible regardless of the provider's city.
      const cityTerm = city.replace(/[^\p{L}\p{N} -]/gu, "").slice(0,100);
      if (cityTerm) {
        publicQuery = publicQuery.or(`fulfillment_mode.eq.online,city.ilike.%${cityTerm}%`);
        privateQuery = privateQuery.or(`fulfillment_mode.eq.online,city.ilike.%${cityTerm}%`);
      }
    }

    const [publicResult, privateResult] = await Promise.all([publicQuery, privateQuery]);
    if (publicResult.error) throw publicResult.error;
    if (privateResult.error) throw privateResult.error;
    const jobs = [...(privateResult.data || []), ...(publicResult.data || [])];

    const { data: providerProfile } = await supabase
      .from("eloo_profiles")
      .select("latitude, longitude")
      .eq("id", user.id)
      .maybeSingle();

    const buyerIds = Array.from(new Set((jobs || []).map((job) => String(job.user_id || "")).filter(Boolean)));
    const buyerTrustByUser = await getBuyerTrustForUsers(admin, buyerIds);
    const visibleJobs = (jobs || []).filter((job) => {
      if (job.request_visibility === "private") return true;
      if (isAnyJobSelectInquiry(job)) return true;
      return buyerTrustByUser.get(String(job.user_id || ""))?.kycVerified;
    });
    const jobIds = visibleJobs.map((job) => String(job.id));
    const [buyerRatingsResult, bidsResult, workImagesResult] = await Promise.all([
      buyerIds.length
        ? admin
            .from("eloo_reviews")
            .select("reviewee_id,rating")
            .in("reviewee_id", buyerIds)
            .eq("review_type", "seller_to_buyer")
            .eq("is_public", true)
        : Promise.resolve({ data: [], error: null }),
      jobIds.length
        ? admin
            .from("bids")
            .select("id,inquiry_id,provider_id,amount,status")
            .in("inquiry_id", jobIds)
        : Promise.resolve({ data: [], error: null }),
      jobIds.length
        ? admin
            .from("user_images")
            .select("id,inquiry_id,image_url,created_at")
            .in("inquiry_id", jobIds)
            .eq("image_type", "work_image")
            .order("created_at", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
    ]);
    const buyerRatingRows = buyerRatingsResult.error ? [] : buyerRatingsResult.data || [];
    const bidRows = bidsResult.error ? [] : bidsResult.data || [];
    const workImageRows = workImagesResult.error ? [] : workImagesResult.data || [];
    const buyerRatingsByUser = new Map<string, { rating: number; reviewCount: number }>();
    for (const buyerId of buyerIds) {
      const rows = ((buyerRatingRows || []) as Array<{ reviewee_id?: string | null; rating?: number | null }>)
        .filter((row) => row.reviewee_id === buyerId);
      buyerRatingsByUser.set(buyerId, {
        rating: averageRating(rows),
        reviewCount: rows.length,
      });
    }

    const bidsByJob = new Map<string, Array<Record<string, any>>>();
    for (const bid of bidRows as Array<Record<string, any>>) {
      const inquiryId = String(bid.inquiry_id || "");
      bidsByJob.set(inquiryId, [...(bidsByJob.get(inquiryId) || []), bid]);
    }

    const imagesByJob = new Map<string, Array<Record<string, any>>>();
    for (const image of workImageRows as Array<Record<string, any>>) {
      const inquiryId = String(image.inquiry_id || "");
      imagesByJob.set(inquiryId, [...(imagesByJob.get(inquiryId) || []), image]);
    }

    const jobsWithBidInfo = visibleJobs.map((job) => {
      const jobBids = bidsByJob.get(String(job.id)) || [];
      const myBid = jobBids.find((bid) => String(bid.provider_id || "") === user.id) || null;
      const workImages = imagesByJob.get(String(job.id)) || [];

      const coarseLabel = job.coarse_location_label || [job.city, coarsePostalCode(job.postal_code)].filter(Boolean).join(", ");
      const safeJob = Object.fromEntries(listingFields.map(key => [key, job[key]]));
      const buyerRating = buyerRatingsByUser.get(String(job.user_id || ""));
      const isAnyJobSelect = isAnyJobSelectInquiry(job);

        return {
          ...safeJob,
          city: job.fulfillment_mode === "online" ? "Online" : job.city,
          anyjob_select: isAnyJobSelect,
          admin_posted: job.admin_posted === true,
          address: coarseLabel || "Approximate location shared after quote",
          postal_code: coarsePostalCode(job.postal_code),
          coarse_location_label: coarseLabel,
          coarse_latitude: job.coarse_latitude,
          coarse_longitude: job.coarse_longitude,
          distance_km: distanceKm(
            providerProfile?.latitude ? Number(providerProfile.latitude) : null,
            providerProfile?.longitude ? Number(providerProfile.longitude) : null,
            job.coarse_latitude ? Number(job.coarse_latitude) : null,
            job.coarse_longitude ? Number(job.coarse_longitude) : null
          ),
          bid_count: jobBids.length,
          my_bid: myBid
            ? { id: myBid.id, amount: myBid.amount, status: myBid.status }
            : null,
          work_image_count: workImages.length,
          work_images: workImages.map((image) => ({
            id: String(image.id),
            image_url: String(image.image_url),
          })),
          buyer_rating: buyerRating?.reviewCount ? buyerRating.rating : undefined,
          buyer_review_count: buyerRating?.reviewCount || undefined,
          buyerTrust: isAnyJobSelect
            ? {
                jobsPosted: 0,
                hires: 0,
                hireRate: 0,
                paidJobs: 0,
                totalSpent: 0,
                totalSpentLabel: "AnyJob Select",
                paymentStatus: "verified",
                isNewClient: false,
                kycVerified: true,
                badges: [{ label: "AnyJob Select", tone: "red", source: "system" }],
              }
            : buyerTrustByUser.get(String(job.user_id || "")) || null,
      };
    });

    try {
      await recordListingImpressions(
        visibleJobs.map((job) => ({
          listingType: "job" as const,
          listingId: String(job.id),
          ownerUserId: String(job.user_id),
        })),
        user.id,
      );
    } catch (trackingError) {
      console.error("Job impression tracking failed:", trackingError);
    }

    return NextResponse.json({ jobs: jobsWithBidInfo });
  } catch (error) {
    console.error("Error fetching jobs:", error);
    return NextResponse.json({ error: "Failed to fetch jobs" }, { status: 500 });
  }
}
