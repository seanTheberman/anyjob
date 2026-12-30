import { feesFor, originalFee, paidFees } from "@/lib/payments/fees";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isAnyJobSelectInquiry } from "@/lib/anyjob-select";
import { calculateBookingTokenBreakdown } from "@/lib/booking-token";
import { getBuyerTrustForUsers } from "@/lib/badges/buyer-trust";
import { getProviderStatsMap } from "@/lib/provider-stats";
import { NextRequest, NextResponse } from "next/server";
import { countryCodeFromName, viewerCountryCode } from "@/lib/location/market-location";
import { recordListingImpressions } from "@/lib/analytics/listing-impressions";

function coarsePostalCode(postalCode?: string | null) {
  const prefix = postalCode?.trim().slice(0, 3);
  return prefix ? `${prefix} area` : "";
}

type LooseRow = Record<string, any>;

function average(rows: LooseRow[], field = "rating") {
  const values = rows.map((row) => Number(row[field] || 0)).filter((value) => Number.isFinite(value) && value > 0);
  if (!values.length) return 0;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

const categoryLabels: Record<string, string> = {
  menage: "Cleaning",
  bricolage: "Handyman",
  jardinage: "Gardening",
  demenagement: "Moving",
  enfants: "Childcare",
  animaux: "Pet Care",
  informatique: "IT Support",
  "aide-domicile": "Home Help",
  "cours-particuliers": "Private Tutoring",
  hiver: "Winter Services",
  custom: "Custom job request",
};

function readableSlug(slug?: string | null) {
  if (!slug) return "";
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function hasMeaningfulText(value?: string | null) {
  return /[\p{L}\p{N}]/u.test(value || "");
}

function jobTitleFromInquiry(job: LooseRow) {
  const description = String(job.job_description || "").trim();
  if (hasMeaningfulText(description)) {
    const [firstBlock] = description.split(/\n\s*\n/);
    const titleBlock = firstBlock.replace(/^Title:\s*/i, "").trim();
    return titleBlock.split(/[.!?]/).find((part) => hasMeaningfulText(part))?.trim().slice(0, 90) || titleBlock.slice(0, 90);
  }

  return (
    readableSlug(job.subcategory_slug) ||
    categoryLabels[String(job.category_slug || "")] ||
    readableSlug(job.category_slug) ||
    "Service request"
  );
}

function jobDescriptionFromInquiry(job: LooseRow) {
  const description = String(job.job_description || "").trim();
  if (!hasMeaningfulText(description)) return "No description provided";

  const blocks = description.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  if (blocks.length > 1 && blocks[0].length <= 120) {
    const details = blocks.slice(1).join("\n\n").trim();
    if (hasMeaningfulText(details)) return details;
  }

  return description;
}

// GET: Fetch details for a specific job
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createServerSupabaseClient();
    
    // For debugging, let's try to get the user but also allow the query to work without authentication for now
    let user = null;
    try {
      const { data: userData } = await supabase.auth.getUser();
      user = userData.user;
    } catch (authError) {
      console.log('Auth error, proceeding without user:', authError);
    }

    // Await params since Next.js 15
    const resolvedParams = await params;
    const jobId = resolvedParams.id;
    const marketCountry = await viewerCountryCode(request, user?.id);

    const adminSupabase = createAdminSupabaseClient() as any;

    const { data: job, error } = await adminSupabase
      .from('service_inquiries')
      .select('*')
      .eq('id', jobId)
      .eq('country_code', marketCountry)
      .maybeSingle();

    if (error) {
      console.error('Job fetch error:', error);
    }

    if (!job) {
      return NextResponse.json({ error: "Job not found", details: error?.message }, { status: 404 });
    }

    const isPrivateRequest = job.request_visibility === "private";
    const canViewPrivateRequest = Boolean(
      user && (job.user_id === user.id || job.target_provider_id === user.id)
    );
    const held = ["pending","draft","pending_for_review","more_info_needed","needs_more_info","rejected"].includes(job.status);
    if ((isPrivateRequest && !canViewPrivateRequest) || (!isPrivateRequest && held && (!user || user.id !== job.user_id))) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    try {
      await recordListingImpressions([
        { listingType: "job", listingId: String(job.id), ownerUserId: String(job.user_id) },
      ], user?.id);
    } catch (trackingError) {
      console.error("Job detail impression tracking failed:", trackingError);
    }

    const [
      { data: bids },
      { data: images, error: imagesError },
      { data: buyerJobs },
      { data: buyerReviewsGiven },
      { data: buyerReviewsReceived },
      buyerTrustByUser,
    ] = await Promise.all([
      adminSupabase
        .from("bids")
        .select("id,inquiry_id,provider_id,amount,message,estimated_duration_hours,available_date,status,created_at,visit_verification_code,visit_verification_code_created_at")
        .eq("inquiry_id", jobId)
        .order("created_at", { ascending: false }),
      adminSupabase
        .from('user_images')
        .select('id, image_url, public_id, created_at')
        .eq('inquiry_id', jobId)
        .eq('image_type', 'work_image')
        .order('created_at', { ascending: true }),
      job.user_id
        ? adminSupabase
            .from("service_inquiries")
            .select("id,status")
            .eq("user_id", job.user_id)
            .limit(1000)
        : Promise.resolve({ data: [] }),
      job.user_id
        ? adminSupabase
            .from("eloo_reviews")
            .select("rating")
            .eq("reviewer_id", job.user_id)
            .limit(1000)
        : Promise.resolve({ data: [] }),
      job.user_id
        ? adminSupabase
            .from("eloo_reviews")
            .select("rating")
            .eq("reviewee_id", job.user_id)
            .eq("review_type", "seller_to_buyer")
            .eq("is_public", true)
            .limit(1000)
        : Promise.resolve({ data: [] }),
      job.user_id
        ? getBuyerTrustForUsers(adminSupabase, [String(job.user_id)])
        : Promise.resolve(new Map()),
    ]);

    if (imagesError) {
      console.error('Work image fetch error:', imagesError);
    }

    const imageCount = images?.length || 0;
    let myBid = null;

    if (user) {
      const ownBid = ((bids || []) as LooseRow[]).find((bid) => String(bid.provider_id || "") === user.id);
      myBid = ownBid ? {
        id: ownBid.id,
        amount: ownBid.amount,
        status: ownBid.status,
        created_at: ownBid.created_at,
        visit_verification_code: ownBid.status === "accepted" ? ownBid.visit_verification_code || null : null,
        visit_verification_code_created_at: ownBid.status === "accepted" ? ownBid.visit_verification_code_created_at || null : null,
      } : null;
    }

    const providerIds = Array.from(new Set(((bids || []) as LooseRow[]).map((bid) => String(bid.provider_id || "")).filter(Boolean)));
    const [{ data: providerProfiles }, { data: providerSellers }, providerStatsById] = providerIds.length
      ? await Promise.all([
          adminSupabase
            .from("eloo_profiles")
            .select("id,first_name,last_name,avatar_url")
            .in("id", providerIds),
          adminSupabase
            .from("sellers")
            .select("id,first_name,last_name,profile_image_url,service_category,experience_level,country,country_code")
            .in("id", providerIds),
          getProviderStatsMap(adminSupabase, providerIds),
        ])
      : [{ data: [] }, { data: [] }, new Map()];

    const owner = user?.id === job.user_id;
    const [context, receipts] = await Promise.all([
      feesFor(owner ? user?.id : undefined),
      paidFees(((bids || []) as LooseRow[]).filter(b => b.status === "accepted" && (owner || b.provider_id === user?.id)).map(b => b.id)),
    ]);
    const fees = { ...context, country: marketCountry };
    const profilesById = new Map(((providerProfiles || []) as LooseRow[]).map((profile) => [String(profile.id), profile]));
    const sellersById = new Map(((providerSellers || []) as LooseRow[]).map((seller) => [String(seller.id), seller]));

    const canViewVisitCode = Boolean(user && user.id === job.user_id);
    const offerDetails = ((bids || []) as LooseRow[]).filter((bid) => {
      const seller = sellersById.get(String(bid.provider_id || ""));
      return seller && (seller.country_code || countryCodeFromName(seller.country)) === marketCountry;
    }).map((bid) => {
      const providerId = String(bid.provider_id || "");
      const profile = profilesById.get(providerId) || {};
      const seller = sellersById.get(providerId) || {};
      const providerStats = providerStatsById.get(providerId) || { rating: 0, reviewCount: 0, completedJobs: 0, assignedJobs: 0, completionRate: 0 };

      return {
        id: String(bid.id),
        providerId,
        amount: Number(bid.amount || 0),
        buyerTotal: receipts.has(bid.id) ? originalFee(Number(bid.amount), receipts.get(bid.id)).buyerTotal
          : calculateBookingTokenBreakdown(Number(bid.amount || 0), fees).buyerTotal,
        message: String(bid.message || ""),
        estimatedDurationHours: bid.estimated_duration_hours ? Number(bid.estimated_duration_hours) : null,
        availableDate: bid.available_date || null,
        status: String(bid.status || "pending"),
        createdAt: bid.created_at,
        visitVerificationCode: canViewVisitCode && bid.status === "accepted" ? bid.visit_verification_code || null : null,
        visitVerificationCodeCreatedAt: canViewVisitCode && bid.status === "accepted" ? bid.visit_verification_code_created_at || null : null,
        provider: {
          name: [seller.first_name || profile.first_name, seller.last_name || profile.last_name].filter(Boolean).join(" ") || "Provider",
          avatar: seller.profile_image_url || profile.avatar_url || null,
          rating: providerStats.rating,
          reviewCount: providerStats.reviewCount,
          totalJobs: providerStats.completedJobs,
          completionRate: providerStats.completionRate,
          serviceCategory: seller.service_category || null,
          experienceLevel: seller.experience_level || null,
        },
      };
    });

    const buyerRows = (buyerJobs || []) as LooseRow[];
    const hiredStatuses = new Set(["bid_accepted", "confirmed", "in_progress", "completed", "converted"]);
    const buyerPostedJobs = buyerRows.length;
    const buyerHiredJobs = buyerRows.filter((row) => hiredStatuses.has(String(row.status || "").toLowerCase())).length;
    const buyerStats = {
      jobsPosted: buyerPostedJobs,
      hires: buyerHiredJobs,
      hireRate: buyerPostedJobs ? Math.round((buyerHiredJobs / buyerPostedJobs) * 100) : 0,
      averageRatingGiven: average((buyerReviewsGiven || []) as LooseRow[]),
      ratingsGiven: ((buyerReviewsGiven || []) as LooseRow[]).length,
    };
    const buyerReceivedReviewRows = (buyerReviewsReceived || []) as LooseRow[];
    const buyerReceivedReviewCount = buyerReceivedReviewRows.length;
    const buyerReceivedRating = average(buyerReceivedReviewRows);
    const buyerTrust = job.user_id
      ? buyerTrustByUser.get(String(job.user_id)) || null
      : null;

    const showContact = myBid?.status === 'accepted';
    const coarseLabel = job.coarse_location_label || [job.city, coarsePostalCode(job.postal_code)].filter(Boolean).join(', ');
    const isAnyJobSelect = isAnyJobSelectInquiry(job);

    let serviceAnswers = job.service_answers || [];
    if (user && (showContact || job.user_id === user.id)) {
      const {data: record, error: answerError} = await adminSupabase.from("inquiry_service_answers").select("answers").eq("inquiry_id",jobId).maybeSingle();
      if (answerError) throw answerError;
      serviceAnswers = record?.answers || serviceAnswers;
    }
    // Transform the data to match the expected format
    const transformedJob = {
      id: job.id,
      title: jobTitleFromInquiry(job),
      description: jobDescriptionFromInquiry(job),
      fulfillmentMode: job.fulfillment_mode || "in_person",
      serviceAnswers,
      client: {
        name: isAnyJobSelect ? "AnyJob Select" : `${job.first_name} ${job.last_name}`,
        email: user && showContact ? job.email : undefined, // Only after bid accepted
        phone: user && showContact ? job.phone : undefined, // Only after bid accepted
        photo: undefined,
        rating: buyerReceivedReviewCount ? buyerReceivedRating : undefined,
        reviewCount: buyerReceivedReviewCount || undefined
      },
      budget: {
        min: parseFloat(job.budget_range_min) || 0,
        max: parseFloat(job.budget_range_max) || 0,
        currency: "€"
      },
      location: {
        address: showContact ? (job.address || 'Address not provided') : (coarseLabel || 'Approximate location only'),
        city: job.fulfillment_mode === 'online' ? 'Online' : job.city || 'Unknown',
        postalCode: showContact ? (job.postal_code || '') : coarsePostalCode(job.postal_code),
        coarseLabel,
        latitude: showContact ? job.latitude : job.coarse_latitude,
        longitude: showContact ? job.longitude : job.coarse_longitude,
        exactAddressVisible: showContact
      },
      category: job.category_slug || 'general',
      customTags: job.custom_tags || [],
      serviceType: job.service_type || 'One time',
      urgency: job.job_urgency || 'medium',
      duration: job.estimated_duration_hours ? `${job.estimated_duration_hours} hours` : 'Not specified',
      peopleNeeded: job.number_of_people_needed || 1,
      date: job.preferred_date ? new Date(job.preferred_date).toLocaleDateString() : 'Flexible',
      startTime: job.preferred_time_start ? job.preferred_time_start.slice(0, 5) : 'Not specified',
      endTime: job.preferred_time_end ? job.preferred_time_end.slice(0, 5) : 'Not specified',
      materials: job.materials_provided ? 'Client provides materials' : 'Provider should bring materials',
      equipment: job.equipment_needed || 'No specific equipment needed',
      postedAt: new Date(job.submitted_at).toLocaleDateString(),
      status: job.status || 'submitted',
      requestVisibility: job.request_visibility || 'public',
      providerDecisionStatus: job.provider_decision_status || 'not_required',
      providerRejectionReason: job.provider_rejection_reason || null,
      targetProviderId: job.target_provider_id || null,
      isTargetedProvider: Boolean(user && job.target_provider_id === user.id),
      anyjobSelect: isAnyJobSelect,
      adminPosted: job.admin_posted === true,
      bid_count: (bids || []).length,
      my_bid: myBid,
      work_image_count: imageCount,
      work_images: images || [],
      offers: offerDetails,
      buyerStats,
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
        : buyerTrust,
      quoteTermsVersion: "provider_quote_terms_v1",
    };

    return NextResponse.json({ job: transformedJob });
  } catch (error) {
    console.error('Error fetching job details:', error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: "Failed to fetch job details", details: message }, { status: 500 });
  }
}
