import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { getProviderProfileById } from "@/lib/real-providers";
import { countryCodeFromName, viewerCountryCode } from "@/lib/location/market-location";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getFastAuthUser } from "@/lib/auth/fast-user";
import { getSellerServiceAreas, serviceAreaMatches, serviceAreasForDisplay, viewerServiceLocation } from "@/lib/location/service-areas";
import { blockedParticipantIds, usersHaveBlockedEachOther } from "@/lib/safety/blocks";
import { recordListingImpressions } from "@/lib/analytics/listing-impressions";

const getCachedProviderProfile = unstable_cache(
  (providerId: string) => getProviderProfileById(providerId),
  ["public-provider-profile-v2-no-contact"],
  { revalidate: 60 },
);

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: profileId } = await params;

  // Use service role key to bypass RLS
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  );

  try {
    const auth = await createServerSupabaseClient();
    const viewer = await getFastAuthUser(auth);
    if (viewer && await usersHaveBlockedEachOther(viewer.id, profileId)) {
      return NextResponse.json({ error: "Profile not available" }, { status: 404 });
    }
    const marketCountry = await viewerCountryCode(request, viewer?.id);
    const viewerLocation = await viewerServiceLocation(request, viewer?.id);
    const preferProvider =
      new URL(request.url).searchParams.get("role") === "provider";
    const loadProvider = async () => {
      const { data: seller } = await supabase
        .from("sellers")
        .select("id,country,country_code")
        .eq("id", profileId)
        .eq("status", "approved")
        .single();

      if (!seller || (seller.country_code || countryCodeFromName(seller.country)) !== marketCountry) return null;
      const { data: services } = await supabase
        .from("eloo_provider_services")
        .select(
          "id,title,description,hourly_rate,min_hours,max_radius_km,tags,gig_details,created_at",
        )
        .eq("provider_id", profileId)
        .eq("is_active", true)
        .order("created_at", { ascending: false });
      const provider = await getCachedProviderProfile(profileId);
      const blockedIds = viewer
        ? await blockedParticipantIds(viewer.id, provider.relatedProviders.map((related) => related.id))
        : new Set<string>();
      const serviceAreaMap = await getSellerServiceAreas([profileId]);
      const serviceAreas = serviceAreaMap.get(profileId) || [];
      const visibleProvider = {
        ...provider,
        serviceAreas: serviceAreasForDisplay(serviceAreas),
        worksInViewerArea: serviceAreaMatches(serviceAreas, viewerLocation),
        relatedProviders: provider.relatedProviders.filter(
          (related) => countryCodeFromName(related.country) === marketCountry && !blockedIds.has(related.id),
        ),
      };
      try {
        await recordListingImpressions([
          { listingType: "provider", listingId: profileId, ownerUserId: profileId },
        ], viewer?.id);
      } catch (trackingError) {
        console.error("Provider profile impression tracking failed:", trackingError);
      }
      return NextResponse.json({ provider: visibleProvider, gigs: services || [] });
    };

    if (preferProvider) {
      const providerResponse = await loadProvider();
      return providerResponse || NextResponse.json({ error: "Profile not available" }, { status: 404 });
    }

    // Try to get from buyers table first
    const { data: buyer } = await supabase
      .from("buyers")
      .select(
        "id,first_name,last_name,profile_image_url,city,rating,review_count,kyc_status,created_at",
      )
      .eq("id", profileId)
      .single();

    if (buyer) {
      return NextResponse.json(buyer);
    }

    // Try sellers table
    const providerResponse = await loadProvider();
    if (providerResponse) return providerResponse;

    // A hidden seller must not reappear through the generic profile fallback.
    const { data: hiddenSeller, error: sellerError } = await supabase.from("sellers").select("id").eq("id", profileId).maybeSingle();
    if (sellerError) throw sellerError;
    if (hiddenSeller) return NextResponse.json({ error: "Profile not available" }, { status: 404 });

    // Try eloo_profiles
    const { data: profile } = await supabase
      .from("eloo_profiles")
      .select(
        "id,first_name,last_name,avatar_url,bio,city,is_verified,rating,review_count,created_at",
      )
      .eq("id", profileId)
      .single();

    if (profile) {
      return NextResponse.json(profile);
    }

    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  } catch (error) {
    console.error("Error fetching profile:", error);
    return NextResponse.json(
      { error: "Failed to fetch profile" },
      { status: 500 },
    );
  }
}
