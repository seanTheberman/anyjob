import { NextResponse } from "next/server";
import { getMarketplaceProviders } from "@/lib/real-providers";
import { countryCodeFromName, viewerCountryCode } from "@/lib/location/market-location";
import { getSellerServiceAreas, serviceAreaMatches, serviceAreasForDisplay, viewerServiceLocation } from "@/lib/location/service-areas";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getFastAuthUser } from "@/lib/auth/fast-user";
import { blockedParticipantIds } from "@/lib/safety/blocks";
import { getMarketplaceRuntimeSettings } from "@/lib/settings/marketplace-runtime-server";
import { recordListingImpressions } from "@/lib/analytics/listing-impressions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category") || undefined;
  const auth = await createServerSupabaseClient();
  const viewer = await getFastAuthUser(auth);
  const marketCountry = await viewerCountryCode(request, viewer?.id);
  const viewerLocation = await viewerServiceLocation(request, viewer?.id);
  const runtimeSettings = await getMarketplaceRuntimeSettings();
  const allProviders = await getMarketplaceProviders();
  const blockedIds = viewer
    ? await blockedParticipantIds(viewer.id, allProviders.map((provider) => provider.id))
    : new Set<string>();
  const visibleProviders = allProviders.filter((provider) =>
    countryCodeFromName(provider.country) === marketCountry &&
    !blockedIds.has(provider.id) &&
    (!category || provider.categorySlug === category)
  );
  const areas = await getSellerServiceAreas(visibleProviders.map((provider) => provider.id));
  const providers = visibleProviders.map((provider) => {
    const serviceAreas = areas.get(provider.id) || [];
    const worksInViewerArea = serviceAreaMatches(serviceAreas, viewerLocation, runtimeSettings.autoMatchRadiusKm);
    return {
      ...provider,
      serviceAreas: serviceAreasForDisplay(serviceAreas),
      worksInViewerArea,
      searchText: `${provider.searchText} ${serviceAreas.map((area) => area.label).join(" ")}`.toLowerCase(),
    };
  }).sort((left, right) => Number(right.worksInViewerArea) - Number(left.worksInViewerArea));

  try {
    await recordListingImpressions(
      providers.map((provider) => ({ listingType: "provider", listingId: provider.id, ownerUserId: provider.id })),
      viewer?.id,
    );
  } catch (error) {
    console.error("Provider impression tracking failed:", error);
  }

  return NextResponse.json({ providers });
}
