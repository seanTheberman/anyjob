import { calculateShiftAgreedAmount } from "@/lib/shift-payments";
import { getFastAuthUser } from "@/lib/auth/fast-user";
import { scheduleJobEvent } from "@/lib/notifications/email-functions";
import { getStripe, getStripeSecretKey } from "@/lib/stripe/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { viewerCountryCode } from "@/lib/location/market-location";
import { usersHaveBlockedEachOther } from "@/lib/safety/blocks";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

type LooseAdminClient = {
  from: (table: string) => any;
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { code?: string; message?: string } | null }>;
};

type LooseRow = Record<string, any>;

function transitionFailure(error: { code?: string }) {
  const status = error.code === "PGRST202" ? 503 : error.code === "P0002" ? 404 : error.code === "22023" ? 400 : error.code === "P0001" ? 409 : 500;
  return NextResponse.json({ error: status === 503 ? "Shift processing is temporarily unavailable. Please retry later."
    : "This shift could not be updated safely. Refresh its status or contact support." }, { status });
}

async function getUser() {
  const supabase = await createServerSupabaseClient();
  return getFastAuthUser(supabase);
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const marketCountry = await viewerCountryCode(request, user.id);

    const admin = createAdminSupabaseClient() as never as LooseAdminClient;
    const { data: applications, error } = await admin
      .from("shift_applications")
      .select("*, post:business_work_posts(*), payment:shift_escrow_payments(*)")
      .eq("owner_user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const applicationRows = ((applications || []) as LooseRow[]).filter(
      (application) => application.post?.country_code === marketCountry,
    );
    const providerIds = Array.from(new Set(applicationRows.map((item: LooseRow) => item.provider_user_id).filter(Boolean)));
    const [profilesResult, sellersResult] = providerIds.length
      ? await Promise.all([
          admin.from("eloo_profiles").select("id,first_name,last_name,email,city,phone,is_verified").in("id", providerIds),
          admin.from("sellers").select("id,first_name,last_name,email,city,service_category,rating,total_jobs,status,country_code").eq("country_code", marketCountry).in("id", providerIds),
        ])
      : [{ data: [], error: null }, { data: [], error: null }];

    if (profilesResult.error || sellersResult.error) {
      return NextResponse.json(
        { error: profilesResult.error?.message || sellersResult.error?.message || "Failed to load provider profiles" },
        { status: 500 }
      );
    }

    const profiles = new Map(((profilesResult.data || []) as LooseRow[]).map((profile: LooseRow) => [profile.id, profile]));
    const sellers = new Map(((sellersResult.data || []) as LooseRow[]).map((seller: LooseRow) => [seller.id, seller]));
    const applicationIds = applicationRows.map((application: LooseRow) => String(application.id)).filter(Boolean);
    const { data: reviews, error: reviewsError } = applicationIds.length
      ? await admin
          .from("eloo_reviews")
          .select("id,shift_application_id,review_type,reviewer_id,reviewee_id,rating,title,comment,created_at")
          .in("shift_application_id", applicationIds)
      : { data: [], error: null };

    if (reviewsError) {
      return NextResponse.json({ error: reviewsError.message }, { status: 500 });
    }

    const reviewsByApplication = new Map<string, LooseRow[]>();
    ((reviews || []) as LooseRow[]).forEach((review) => {
      const applicationId = String(review.shift_application_id || "");
      if (!applicationId) return;
      const current = reviewsByApplication.get(applicationId) || [];
      current.push(review);
      reviewsByApplication.set(applicationId, current);
    });

    const enriched = applicationRows.map((application: LooseRow) => ({
      ...application,
      provider: profiles.get(application.provider_user_id) || sellers.get(application.provider_user_id) || null,
      seller: sellers.get(application.provider_user_id) || null,
      payment: Array.isArray(application.payment) ? application.payment[0] || null : application.payment || null,
      reviews: reviewsByApplication.get(String(application.id)) || [],
    }));

    return NextResponse.json({ applications: enriched });
  } catch (error) {
    console.error("Business shift applications lookup failed:", error);
    return NextResponse.json({ error: "Failed to load shift applications" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const marketCountry = await viewerCountryCode(request, user.id);

    const body = await request.json();
    const applicationId = text(body.applicationId);
    const action = text(body.action);
    if (!applicationId || !action) {
      return NextResponse.json({ error: "Application and action are required" }, { status: 400 });
    }
    if (!["accept", "reject", "pay", "complete"].includes(action)) {
      return NextResponse.json({ error: "Unsupported shift action" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient() as never as LooseAdminClient;
    const { data: application, error: appError } = await admin
      .from("shift_applications")
      .select("*, post:business_work_posts(*)")
      .eq("id", applicationId)
      .maybeSingle();

    if (appError) {
      return NextResponse.json({ error: appError.message }, { status: 500 });
    }

    if (!application || application.owner_user_id !== user.id) {
      return NextResponse.json({ error: "Shift application not found" }, { status: 404 });
    }

    const post = Array.isArray(application.post) ? application.post[0] : application.post;
    if (post?.country_code !== marketCountry) {
      return NextResponse.json({ error: "This application is outside your marketplace country" }, { status: 403 });
    }

    if (action === "reject") {
      if (application.status !== "applied") {
        return NextResponse.json({ error: "Only pending applications can be rejected" }, { status: 409 });
      }
      const { data, error } = await admin
        .from("shift_applications")
        .update({ status: "rejected" })
        .eq("id", applicationId)
        .eq("status", "applied")
        .select("*")
        .maybeSingle();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      if (!data) return NextResponse.json({ error: "This application has changed. Refresh and retry." }, { status: 409 });
      await scheduleJobEvent({
        action: "shift_application_rejected",
        tenantSlug: "default",
        applicationId,
        postId: application.business_work_post_id,
        ownerUserId: application.owner_user_id,
        providerUserId: application.provider_user_id,
        message: `${post?.role_title || "Shift"} application was not selected.`,
      });
      return NextResponse.json({ application: data });
    }

    if (action === "accept") {
      if (await usersHaveBlockedEachOther(user.id, application.provider_user_id)) {
        return NextResponse.json({ error: "This account is blocked." }, { status: 403 });
      }
      if (application.status !== "applied" && application.status !== "accepted") {
        return NextResponse.json({ error: "Only applied shifts can be accepted" }, { status: 409 });
      }
      if (application.status === "applied" && !["approved", "submitted"].includes(post?.status)) {
        return NextResponse.json({ error: "This shift is no longer open for acceptance" }, { status: 409 });
      }

      const agreedAmount = calculateShiftAgreedAmount(post, application);
      if (application.status === "applied" && (agreedAmount === null || !Number.isFinite(agreedAmount) || agreedAmount <= 0)) {
        return NextResponse.json({ error: "Agree a valid rate and schedule before accepting this shift" }, { status: 400 });
      }
      const { data: result, error } = await admin.rpc("transition_shift_payment", {
        p_application_id: applicationId, p_owner_user_id: user.id, p_action: "accept", p_amount: agreedAmount, p_currency: "EUR",
      });
      if (error) return transitionFailure(error);
      if (result.changed) await scheduleJobEvent({
        action: "shift_application_accepted",
        tenantSlug: "default",
        applicationId,
        postId: application.business_work_post_id,
        ownerUserId: application.owner_user_id,
        providerUserId: application.provider_user_id,
        message: `${post?.role_title || "Shift"} application accepted. Payment is now required to hold the work.`,
      });
      return NextResponse.json(result);
    }

    const { data: payment, error: paymentLookupError } = await admin
      .from("shift_escrow_payments")
      .select("*")
      .eq("shift_application_id", applicationId)
      .maybeSingle();

    if (paymentLookupError) {
      return NextResponse.json({ error: paymentLookupError.message }, { status: 500 });
    }

    if (!payment) {
      return NextResponse.json({ error: "Accept the provider before payment actions" }, { status: 409 });
    }
    if (application.status !== "accepted" && !(action === "complete" && application.status === "completed" && payment.status === "released")) {
      return NextResponse.json({ error: "Only accepted shifts can be paid or completed" }, { status: 409 });
    }

    if (action === "pay") {
      if (!["submitted", "approved", "filled"].includes(post?.status)) {
        return NextResponse.json({ error: "This shift is no longer available for payment" }, { status: 409 });
      }
      if (payment.status !== "requires_payment") {
        return NextResponse.json({ error: "Payment is not waiting for business payment" }, { status: 409 });
      }

      if (!Number.isFinite(Number(payment.total_charged)) || Number(payment.total_charged) <= 0) {
        return NextResponse.json({ error: "Payment amount is invalid" }, { status: 400 });
      }

      if (process.env.STRIPE_ENABLED !== "true" || !getStripeSecretKey()) {
        return NextResponse.json(
          { error: "Shift payment is temporarily unavailable. Please try again later." },
          { status: 503 },
        );
      }

      const stripe = getStripe();
      const origin = request.nextUrl.origin;
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        payment_method_types: ["card"],
        customer_email: user.email || undefined,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: String(payment.currency || "EUR").toLowerCase(),
              unit_amount: Math.round(Number(payment.total_charged || 0) * 100),
              product_data: {
                name: `AnyJob shift payment: ${post.role_title || "Shift work"}`,
                description: "AnyJob holds this payment and credits the provider after completed work is confirmed.",
              },
            },
          },
        ],
        metadata: {
          type: "shift_escrow_payment",
          payment_id: payment.id,
          shift_application_id: application.id,
          business_work_post_id: application.business_work_post_id,
          business_id: application.business_id,
          owner_user_id: application.owner_user_id,
          provider_user_id: application.provider_user_id,
        },
        success_url: `${origin}/api/payments/shift-escrow-checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/dashboard/business?payment=cancelled&application=${encodeURIComponent(application.id)}`,
      }, { idempotencyKey: `shift-payment-${payment.id}` });

      return NextResponse.json({ checkoutUrl: session.url, sessionId: session.id });
    }

    if (action === "complete") {
      if (application.status === "completed" && payment.status === "released") {
        return NextResponse.json({ application, payment });
      }
      if (payment.status !== "held") {
        return NextResponse.json({ error: "Business must pay AnyJob before completing the shift" }, { status: 409 });
      }

      const { data: result, error } = await admin.rpc("transition_shift_payment", {
        p_application_id: applicationId, p_owner_user_id: user.id, p_action: "complete",
      });
      if (error) return transitionFailure(error);
      if (result.changed) await scheduleJobEvent({
        action: "shift_completed",
        tenantSlug: "default",
        applicationId,
        postId: application.business_work_post_id,
        ownerUserId: application.owner_user_id,
        providerUserId: payment.provider_user_id,
        message: `${post?.role_title || "Shift"} is completed and payment has been released.`,
      });
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: "Unsupported shift action" }, { status: 400 });
  } catch (error) {
    console.error("Business shift action failed:", error);
    return NextResponse.json({ error: "Failed to update shift application" }, { status: 500 });
  }
}
