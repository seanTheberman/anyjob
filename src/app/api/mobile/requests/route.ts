import { publicationCandidate } from "@/lib/safety/job-publication";
import { getMarketplaceRuntimeSettings } from "@/lib/settings/marketplace-runtime-server";
import { readServiceCatalogue } from "@/lib/service-catalogue/server";
import { allowsOnline, isAvailableService } from "@/lib/service-catalogue/model";
import { questionsForServices, validateAnswers } from "@/lib/questionnaire/questions";
import { createHash, randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  MarketLocationError,
  addressForMarket,
  persistUserMarketLocation,
  reviewMarketLocationForUser,
  verifyMarketLocationToken,
} from "@/lib/location/market-location";
import { wakeNotification } from "@/lib/notifications/email-functions";
import { usersHaveBlockedEachOther } from "@/lib/safety/blocks";
import { privateRequestMessage } from "@/lib/private-requests";

const BUDGETS: Record<string, { min: number; max: number }> = {
  "0-50": { min: 0, max: 50 },
  "50-100": { min: 50, max: 100 },
  "100-200": { min: 100, max: 200 },
  "200-500": { min: 200, max: 500 },
  "500+": { min: 500, max: 999999 },
};

function value(body: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    if (body[key] !== undefined) return body[key];
  }
  return undefined;
}

function text(input: unknown) {
  return typeof input === "string" ? input.trim() : "";
}

function number(input: unknown, fallback = 0) {
  const parsed = Number(input);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function meaningfulLength(input: string) {
  return input.replace(/[^a-zA-Z0-9]/g, "").length;
}

function validDate(input: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(input) &&
    !Number.isNaN(Date.parse(`${input}T00:00:00`))
  );
}

export async function POST(request: NextRequest) {
  try {
  const auth = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await auth.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const submissionKey = text(body.submission_key);
  if (body.submission_key !== undefined && !/^[a-zA-Z0-9_-]{16,100}$/.test(submissionKey)) {
    return NextResponse.json({ error: "Invalid request identifier." }, { status: 400 });
  }
  const reviewLocation = reviewMarketLocationForUser(user);
  const location = reviewLocation || verifyMarketLocationToken(
    request,
    value(body, "location_token", "locationToken") || request.cookies.get("anyjob_market_location")?.value,
  );
  const addressDetails = addressForMarket(location, body.addressDetails);
  await persistUserMarketLocation(user.id, location);
  const category = text(value(body, "category_slug", "category"));
  const legacySubcategory = text(value(body, "subcategory_slug", "subcategory"));
  if (body.subcategory_slugs !== undefined && (!Array.isArray(body.subcategory_slugs) || body.subcategory_slugs.length < 1 || body.subcategory_slugs.length > 64 || body.subcategory_slugs.some(item => typeof item !== "string" || !/^[a-z0-9-]{1,100}$/.test(item)))) {
    return NextResponse.json({error:"Choose between 1 and 64 valid services."},{status:400});
  }
  const subcategories: string[] = Array.from(new Set(body.subcategory_slugs as string[] | undefined ?? [legacySubcategory]));
  const subcategory = subcategories[0];
  const serviceType = text(value(body, "service_type", "serviceType"));
  const urgency = text(value(body, "job_urgency", "urgency"));
  const title = text(value(body, "job_title", "title"));
  const description = text(value(body, "job_description", "description"));
  const preferredDate = text(value(body, "preferred_date", "preferredDate"));
  const mode = text(body.fulfillment_mode) || "in_person";
  const address = mode === "online" ? "Online" : text(body.address);
  const city = addressDetails.city;
  const duration = number(
    value(body, "estimated_duration_hours", "durationHours"),
  );
  const budgetRange = text(value(body, "budget_range", "budgetRange"));
  const budget = BUDGETS[budgetRange];
  const requestedVisibility = text(value(body, "request_visibility", "requestVisibility"));
  const requestVisibility = requestedVisibility === "private" ? "private" : "public";
  const preferredProviderId = text(value(body, "preferredProviderId", "target_provider_id"));
  const preferredServiceId = text(value(body, "preferredServiceId", "preferred_service_id"));
  const preferredPackageTier = text(value(body, "preferredPackageTier", "preferred_package_tier"));

  const catalogue = await readServiceCatalogue();
  const validationError =
    (!subcategories.every(service => isAvailableService(catalogue, category, service)) && "This service is no longer available. Please choose a category and service again.") ||
    (!["online", "in_person"].includes(mode) && "Choose online or at-location work.") ||
    (mode === "online" && !subcategories.every(service => allowsOnline(catalogue,category,service)) && "This service requires a provider at the job location.") ||
    (!category && "Choose a service category.") ||
    (!subcategory && "Choose a service within the selected category.") ||
    (!serviceType && "Choose a service type.") ||
    (!urgency && "Choose the job urgency.") ||
    (meaningfulLength(title) < 3 &&
      "Enter a clear job title of at least 3 characters.") ||
    (meaningfulLength(description) < 10 &&
      "Describe the work in at least 10 meaningful characters.") ||
    (!validDate(preferredDate) && "Choose a valid preferred date.") ||
    ((!address || !city) && "Enter both the service address and city.") ||
    (duration === 0 && "Choose the estimated duration.") ||
    (!budget && "Choose a valid budget range.") ||
    (requestVisibility === "private" && !preferredProviderId && "Choose a provider for a private request.");

  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 });
  }

  const admin = createAdminSupabaseClient() as never as {
    // The generated database type does not yet include these legacy marketplace tables.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    from(table: string): any;
    rpc(name: string, args: Record<string, unknown>): Promise<{data: any; error?: {message:string;code?:string}}>;
  };
  const [{ data: profile }, { data: buyer }] = await Promise.all([
    admin
      .from("eloo_profiles")
      .select("first_name,last_name,email,phone")
      .eq("id", user.id)
      .maybeSingle(),
    admin
      .from("buyers")
      .select("first_name,last_name,email,phone")
      .eq("id", user.id)
      .maybeSingle(),
  ]);
  const { data: targetProvider, error: targetProviderError } = preferredProviderId
    ? await admin
        .from("sellers")
        .select("id,email,first_name,last_name,status,country_code")
        .eq("id", preferredProviderId)
        .eq("status", "approved")
        .maybeSingle()
    : { data: null, error: null };
  const { data: preferredService, error: preferredServiceError } =
    requestVisibility === "private" && preferredServiceId
      ? await admin
          .from("eloo_provider_services")
          .select("id,provider_id,title,is_active")
          .eq("id", preferredServiceId)
          .eq("provider_id", preferredProviderId)
          .eq("is_active", true)
          .maybeSingle()
      : { data: null, error: null };
  if (requestVisibility === "private") {
    if (targetProviderError || !targetProvider) {
      return NextResponse.json({ error: "The selected provider is no longer available." }, { status: 404 });
    }
    if (targetProvider.id === user.id) {
      return NextResponse.json({ error: "You cannot send a private request to yourself." }, { status: 403 });
    }
    if (await usersHaveBlockedEachOther(user.id, targetProvider.id)) {
      return NextResponse.json({ error: "The selected provider is not available." }, { status: 403 });
    }
    if (targetProvider.country_code !== location.countryCode) {
      return NextResponse.json({ error: "The selected provider is outside your marketplace country." }, { status: 403 });
    }
    if (preferredServiceId && (preferredServiceError || !preferredService)) {
      return NextResponse.json({ error: "The selected provider package is no longer available." }, { status: 404 });
    }
  }
  const person = buyer || profile || {};
  const postalCode = addressDetails.postalCode;
  const customTags = value(body, "custom_tags", "tags");
  const packageLabel = preferredService
    ? [text(preferredService.title), preferredPackageTier ? `${preferredPackageTier} package` : ""]
        .filter(Boolean)
        .join(" - ")
    : "";
  let serviceAnswers: { questionId: string; label: string; answer: string | boolean }[] = [];
  if (body.questionnaire_version === 1 || subcategories.length > 1) {
    const {data: questions, error: questionError} = await admin.from("service_questions").select("*").eq("category_slug", category).eq("is_active",true).order("display_order");
    if (questionError) return NextResponse.json({error:"Could not validate service questions. Please retry."},{status:503});
    const validated = validateAnswers(questionsForServices(questions || [], subcategories).map(q => ({...q, label: subcategories.length > 1 && q.subcategory_slug ? `${catalogue.subcategories[category]?.find(s => s.slug === q.subcategory_slug)?.name || q.subcategory_slug} — ${q.label}` : q.label})),body.service_answers);
    if (validated.error) return NextResponse.json({error:validated.error},{status:400});
    serviceAnswers = validated.snapshot;
  }
  const storedDescription = [
    title,
    description,
    packageLabel ? `Selected provider package: ${packageLabel}` : "",
    subcategories.length > 1 ? `Selected services: ${subcategories.map(slug => catalogue.subcategories[category]?.find(service => service.slug === slug)?.name || (slug.startsWith("other-") ? "Other" : slug)).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const defaultCoarseLabel = [
    city,
    postalCode ? `${postalCode.slice(0, 3)} area` : "",
  ]
    .filter(Boolean)
    .join(", ");

  let candidate = false;
  let alertsEnabled = false;
  if (process.env.ANYJOB_AUTO_PUBLISH_VERIFIED === "true" && publicationCandidate({
    category, services: subcategories, serviceType, urgency, visibility: requestVisibility, mode,
    version: body.questionnaire_version, imageCount: body.work_image_count, tags: customTags,
    hasTarget: !!(preferredProviderId || preferredServiceId || preferredPackageTier),
    description: storedDescription, equipment: text(body.equipment_needed || body.equipmentNeeded),
    city, answers: serviceAnswers, date: preferredDate, duration,
    reviewAccount: !!reviewLocation, emailConfirmed: !!user.email_confirmed_at,
  })) {
    try {
      alertsEnabled = (await getMarketplaceRuntimeSettings(admin)).providerJobAlertsEnabled;
      candidate = true;
    } catch {
      console.error("Publication settings unavailable. Holding request for review.");
    }
  }
  const job = {
      user_id: user.id,
      email: user.email || person.email,
      phone: text(body.phone) || person.phone || "",
      first_name:
        person.first_name || user.user_metadata?.first_name || "AnyJob",
      last_name: person.last_name || user.user_metadata?.last_name || "Buyer",
      category_slug: category,
      subcategory_slug: subcategory,
      subcategory_slugs: subcategories,
      custom_tags: Array.isArray(customTags)
        ? customTags
            .filter((tag): tag is string => typeof tag === "string")
            .slice(0, 8)
        : [],
      service_type: serviceType,
      fulfillment_mode: mode,
      service_answers: serviceAnswers,
      job_description: storedDescription,
      job_urgency: urgency,
      preferred_date: preferredDate,
      preferred_time_start:
        text(value(body, "preferred_time_start", "startTime")) || null,
      preferred_time_end:
        text(value(body, "preferred_time_end", "endTime")) || null,
      flexible_timing:
        value(body, "flexible_timing", "flexibleTiming") === true,
      address,
      city,
      postal_code: postalCode,
      country: location.country,
      country_code: location.countryCode,
      region: addressDetails.region || null,
      latitude: null,
      longitude: null,
      coarse_latitude: location.coarseLatitude,
      coarse_longitude: location.coarseLongitude,
      location_accuracy_meters: location.accuracyMeters,
      location_verified_at: new Date().toISOString(),
      coarse_location_label: defaultCoarseLabel,
      estimated_duration_hours: duration,
      number_of_people_needed: Math.max(
        1,
        number(value(body, "number_of_people_needed", "peopleNeeded"), 1),
      ),
      budget_range_min: budget.min,
      budget_range_max: budget.max,
      materials_provided:
        value(body, "materials_provided", "materialsProvided") === true,
      equipment_needed:
        text(value(body, "equipment_needed", "equipmentNeeded")) || null,
      request_visibility: requestVisibility,
      target_provider_id: requestVisibility === "private" ? preferredProviderId : null,
      provider_decision_status: requestVisibility === "private" ? "pending" : "not_required",
      // The database can promote this insert only after checking identity and risk.
      status: "pending",
      ...(candidate ? { auto_published: true } : {}),
      session_id: text(body.session_id) || randomUUID(),
      submitted_at: new Date().toISOString(),
  };
  // Ignore refreshed location credentials, server timestamps and profile defaults on retry.
  const fingerprint = createHash("sha256").update(JSON.stringify({
    ...job, submitted_at: undefined, location_verified_at: undefined, session_id: undefined,
    first_name: undefined, last_name: undefined, email: undefined, phone: text(body.phone),
    auto_published: undefined, coarse_latitude: undefined, coarse_longitude: undefined,
    location_accuracy_meters: undefined, imageCount: body.work_image_count, preferredServiceId,
  })).digest("hex");
  const { data, error } = await admin.rpc("submit_market_request", {
    p_job: job, p_key: submissionKey || null, p_hash: fingerprint, p_alert: alertsEnabled,
    p_message: requestVisibility === "private" ? privateRequestMessage(job) : null,
    p_provider: targetProvider ? {email: targetProvider.email,
      name: [targetProvider.first_name,targetProvider.last_name].filter(Boolean).join(" ")} : null,
  });
  if (error?.message === "SUBMISSION_CONFLICT" || error?.code === "23505") {
    return NextResponse.json({error:"This request was already submitted. Check My requests before starting another."},{status:409});
  }
  if (error || !data?.inquiry?.id) {
    return NextResponse.json({error:"Could not confirm submission. Retry this request."},{status:503});
  }
  if (data.dispatchId) {
    try { wakeNotification(data.dispatchId); } catch { /* already durable, picked up by cron */ }
  }
  return NextResponse.json({ inquiry: data.inquiry, conversation: data.conversation ?? null, replayed: data.replayed },
    {status: data.replayed ? 200 : 201});
  } catch (error) {
    if (error instanceof MarketLocationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Mobile request creation failed:", error);
    return NextResponse.json({ error: "Could not create request" }, { status: 500 });
  }
}
