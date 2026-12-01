import { calculateShiftAgreedAmount } from "@/lib/shift-payments";
import { getFastAuthUser } from "@/lib/auth/fast-user";
import { notifyJobEvent } from "@/lib/notifications/email-functions";
import { getStripe, getStripeSecretKey } from "@/lib/stripe/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { viewerCountryCode } from "@/lib/location/market-location";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function money(value: unknown) {
  const numeric = Number(value || 0);
  return Math.round(numeric * 100) / 100;
}

type LooseAdminClient = {
  from: (table: string) => any;
};

type LooseRow = Record<string, any>;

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

    const post = application.post;
    if (post?.country_code !== marketCountry) {
      return NextResponse.json({ error: "This application is outside your marketplace country" }, { status: 403 });
    }

    if (action === "reject") {
      const { data, error } = await admin
        .from("shift_applications")
        .update({ status: "rejected" })
        .eq("id", applicationId)
        .select("*")
        .single();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      void notifyJobEvent({
        action: "shift_application_rejected",
        tenantSlug: "default",
        applicationId,
        postId: application.business_work_post_id,
        ownerUserId: application.owner_user_id,
        providerUserId: application.provider_user_id,
        message: `${post?.role_title || "Shift"} application was not selected.`,
      }).then((result) => {
        if (!result.ok) console.error("Shift rejection email failed:", result);
      });
      return NextResponse.json({ application: data });
    }

    if (action === "accept") {
      if (application.status !== "applied" && application.status !== "accepted") {
        return NextResponse.json({ error: "Only applied shifts can be accepted" }, { status: 409 });
      }

      const agreedAmount = calculateShiftAgreedAmount(post, application);
      const platformFee = 0;
      const totalCharged = money(agreedAmount + platformFee);

      const [appResult, paymentResult] = await Promise.all([
        admin
          .from("shift_applications")
          .update({ status: "accepted", accepted_at: new Date().toISOString() })
          .eq("id", applicationId)
          .select("*")
          .single(),
        admin
          .from("shift_escrow_payments")
          .upsert(
            {
              business_work_post_id: application.business_work_post_id,
              shift_application_id: application.id,
              business_id: application.business_id,
              owner_user_id: application.owner_user_id,
              provider_user_id: application.provider_user_id,
              agreed_amount: agreedAmount,
              platform_fee: platformFee,
              total_charged: totalCharged,
              currency: "EUR",
              status: "requires_payment",
            },
            { onConflict: "shift_application_id" }
          )
          .select("*")
          .single(),
      ]);

      if (appResult.error || paymentResult.error) {
        return NextResponse.json({ error: appResult.error?.message || paymentResult.error?.message }, { status: 500 });
      }

      await admin.from("business_work_posts").update({ status: "filled" }).eq("id", application.business_work_post_id);
      void notifyJobEvent({
        action: "shift_application_accepted",
        tenantSlug: "default",
        applicationId,
        postId: application.business_work_post_id,
        ownerUserId: application.owner_user_id,
        providerUserId: application.provider_user_id,
        message: `${post?.role_title || "Shift"} application accepted. Payment is now required to hold the work.`,
      }).then((result) => {
        if (!result.ok) console.error("Shift acceptance email failed:", result);
      });
      return NextResponse.json({ application: appResult.data, payment: paymentResult.data });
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

    if (action === "pay") {
      if (payment.status !== "requires_payment") {
        return NextResponse.json({ error: "Payment is not waiting for business payment" }, { status: 409 });
      }

      if (Number(payment.total_charged || 0) <= 0) {
        return NextResponse.json({ error: "Payment amount is invalid" }, { status: 400 });
      }

      if (process.env.STRIPE_ENABLED !== "true" || !getStripeSecretKey()) {
        const dummyPaymentsAllowed =
          process.env.NODE_ENV !== "production" && process.env.PAYMENTS_DUMMY_MODE === "true";

        if (!dummyPaymentsAllowed) {
          return NextResponse.json(
            { error: "Shift payment is temporarily unavailable. Please try again later." },
            { status: 503 },
          );
        }

        const reference = `ANYJOB-SHIFT-LOCAL-${String(payment.id).slice(0, 8).toUpperCase()}`;
        const [paymentResult, walletResult] = await Promise.all([
          admin
            .from("shift_escrow_payments")
            .update({ status: "held", paid_at: new Date().toISOString(), payment_reference: reference })
            .eq("id", payment.id)
            .select("*")
            .single(),
          admin
            .from("provider_wallet_entries")
            .upsert(
              {
                provider_user_id: payment.provider_user_id,
                source_type: "shift_payment",
                source_id: payment.id,
                amount: payment.agreed_amount,
                currency: payment.currency || "EUR",
                status: "pending",
                description: `${post.role_title || "Shift work"} payment held by AnyJob`,
              },
              { onConflict: "source_type,source_id" }
            )
            .select("*")
            .single(),
        ]);

        if (paymentResult.error || walletResult.error) {
          return NextResponse.json({ error: paymentResult.error?.message || walletResult.error?.message }, { status: 500 });
        }
        void notifyJobEvent({
          action: "shift_payment_received",
          tenantSlug: "default",
          applicationId,
          postId: application.business_work_post_id,
          ownerUserId: application.owner_user_id,
          providerUserId: payment.provider_user_id,
          message: `${post?.role_title || "Shift"} payment is held by AnyJob.`,
        }).then((result) => {
          if (!result.ok) console.error("Shift payment email failed:", result);
        });
        return NextResponse.json({ payment: paymentResult.data, walletEntry: walletResult.data, localPayment: true });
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
        cancel_url: `${origin}/dashboard/business?payment=cancelled`,
      });

      return NextResponse.json({ checkoutUrl: session.url, sessionId: session.id });
    }

    if (action === "mark-paid") {
      const reference = `ANYJOB-SHIFT-${String(payment.id).slice(0, 8).toUpperCase()}`;
      const [paymentResult, walletResult] = await Promise.all([
        admin
          .from("shift_escrow_payments")
          .update({ status: "held", paid_at: new Date().toISOString(), payment_reference: reference })
          .eq("id", payment.id)
          .select("*")
          .single(),
        admin
          .from("provider_wallet_entries")
          .upsert(
            {
              provider_user_id: payment.provider_user_id,
              source_type: "shift_payment",
              source_id: payment.id,
              amount: payment.agreed_amount,
              currency: payment.currency || "EUR",
              status: "pending",
              description: `${post.role_title || "Shift work"} payment held by AnyJob`,
            },
            { onConflict: "source_type,source_id" }
          )
          .select("*")
          .single(),
      ]);

      if (paymentResult.error || walletResult.error) {
        return NextResponse.json({ error: paymentResult.error?.message || walletResult.error?.message }, { status: 500 });
      }
      void notifyJobEvent({
        action: "shift_payment_received",
        tenantSlug: "default",
        applicationId,
        postId: application.business_work_post_id,
        ownerUserId: application.owner_user_id,
        providerUserId: payment.provider_user_id,
        message: `${post?.role_title || "Shift"} payment is held by AnyJob.`,
      }).then((result) => {
        if (!result.ok) console.error("Shift payment email failed:", result);
      });
      return NextResponse.json({ payment: paymentResult.data, walletEntry: walletResult.data });
    }

    if (action === "complete") {
      if (payment.status !== "held" && payment.status !== "released") {
        return NextResponse.json({ error: "Business must pay AnyJob before completing the shift" }, { status: 409 });
      }

      const now = new Date().toISOString();
      const [appResult, paymentResult, walletResult, postResult] = await Promise.all([
        admin.from("shift_applications").update({ status: "completed", completed_at: now }).eq("id", applicationId).select("*").single(),
        admin.from("shift_escrow_payments").update({ status: "released", released_at: now }).eq("id", payment.id).select("*").single(),
        admin
          .from("provider_wallet_entries")
          .upsert(
            {
              provider_user_id: payment.provider_user_id,
              source_type: "shift_payment",
              source_id: payment.id,
              amount: payment.agreed_amount,
              currency: payment.currency || "EUR",
              status: "available",
              description: `${post.role_title || "Shift work"} credited after completion`,
              available_at: now,
            },
            { onConflict: "source_type,source_id" }
          )
          .select("*")
          .single(),
        admin.from("business_work_posts").update({ status: "completed" }).eq("id", application.business_work_post_id).select("*").single(),
      ]);

      if (appResult.error || paymentResult.error || walletResult.error || postResult.error) {
        return NextResponse.json(
          { error: appResult.error?.message || paymentResult.error?.message || walletResult.error?.message || postResult.error?.message },
          { status: 500 }
        );
      }

      void notifyJobEvent({
        action: "shift_completed",
        tenantSlug: "default",
        applicationId,
        postId: application.business_work_post_id,
        ownerUserId: application.owner_user_id,
        providerUserId: payment.provider_user_id,
        message: `${post?.role_title || "Shift"} is completed and payment has been released.`,
      }).then((result) => {
        if (!result.ok) console.error("Shift completion email failed:", result);
      });
      return NextResponse.json({ application: appResult.data, payment: paymentResult.data, walletEntry: walletResult.data });
    }

    return NextResponse.json({ error: "Unsupported shift action" }, { status: 400 });
  } catch (error) {
    console.error("Business shift action failed:", error);
    return NextResponse.json({ error: "Failed to update shift application" }, { status: 500 });
  }
}
