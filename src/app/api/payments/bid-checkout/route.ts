import { feesFor, checkoutAccount } from "@/lib/payments/fees";
import { calculateBookingTokenBreakdown, feeMetadata } from "@/lib/booking-token";
import { getStripe, getStripeSecretKey } from "@/lib/stripe/server";
import { getBuyerKycStatus } from "@/lib/kyc/buyer-kyc";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { getMarketplaceRuntimeSettings } from "@/lib/settings/marketplace-runtime-server";
import { usersHaveBlockedEachOther } from "@/lib/safety/blocks";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { bid_id: bidId, client: requestedClient, expectedFeeCents } = await request.json();
    const client = requestedClient === "mobile" ? "mobile" : "web";
    if (!bidId) {
      return NextResponse.json({ error: "bid_id is required" }, { status: 400 });
    }

    const { data: bid, error: bidError } = await supabase
      .from("bids")
      .select("*, inquiry:service_inquiries!bids_inquiry_id_fkey(*)")
      .eq("id", bidId)
      .single();

    if (bidError || !bid) {
      return NextResponse.json({ error: "Bid not found" }, { status: 404 });
    }

    const inquiry = Array.isArray(bid.inquiry) ? bid.inquiry[0] : bid.inquiry;
    if (!inquiry || inquiry.user_id !== user.id) {
      return NextResponse.json({ error: "Only the buyer can accept this bid" }, { status: 403 });
    }

    if (bid.status !== "pending") {
      return NextResponse.json({ error: "Only pending bids can be accepted" }, { status: 409 });
    }

    const bookableStatuses = inquiry.request_visibility === "private" ? ["approved", "submitted", "pending"] : ["approved", "submitted"];
    if (!bookableStatuses.includes(String(inquiry.status || "").toLowerCase())) {
      return NextResponse.json({ error: "This request is no longer open for booking." }, { status: 409 });
    }
    if (await usersHaveBlockedEachOther(user.id, bid.provider_id)) {
      return NextResponse.json({ error: "This provider is not available for booking." }, { status: 403 });
    }
    if (
      inquiry?.request_visibility === "private" &&
      (inquiry.provider_decision_status !== "accepted" || inquiry.target_provider_id !== bid.provider_id)
    ) {
      return NextResponse.json(
        { error: "Payment is available only after the selected provider accepts this request" },
        { status: 409 },
      );
    }

    const admin = createAdminSupabaseClient() as never as { from(table: string): any };
    const runtimeSettings = await getMarketplaceRuntimeSettings(admin);
    const buyerKyc = runtimeSettings.buyerKycRequiredBeforeQuoteAcceptance
      ? await getBuyerKycStatus(admin, user.id)
      : { isComplete: true, missing: [] as string[] };
    if (!buyerKyc.isComplete) {
      return NextResponse.json(
        {
          error: `Complete buyer KYC before accepting a quote. Upload ${buyerKyc.missing.join(", ")} from Account.`,
          missingKyc: buyerKyc.missing,
        },
        { status: 403 }
      );
    }

    const fees = await feesFor(user.id);
    if ((!inquiry.country_code || inquiry.country_code === "IE")) await checkoutAccount();
    const breakdown = calculateBookingTokenBreakdown(Number(bid.amount), { ...fees, country: inquiry.country_code });
    if (expectedFeeCents !== undefined && expectedFeeCents !== Math.round(breakdown.bookingToken * 100)) {
      return NextResponse.json({ error: "Fees changed. Refresh your quotes and review the updated price." }, { status: 409 });
    }
    if (!Number.isFinite(Number(bid.amount)) || Number(bid.amount) <= 0 || !Number.isFinite(breakdown.bookingToken) || breakdown.bookingToken <= 0) {
      return NextResponse.json({ error: "Invalid bid amount" }, { status: 400 });
    }

    const origin = request.nextUrl.origin;
    if (!getStripeSecretKey()) {
      return NextResponse.json(
        { error: "Payments are temporarily unavailable. Please try again later." },
        { status: 503 },
      );
    }

    if (breakdown.bookingToken < 0.50) {
      return NextResponse.json({ error: "The online fee is below the €0.50 payment minimum. Please contact support." }, { status: 422 });
    }
    const stripe = getStripe();
    // Bound rapid retries without storing a checkout intent in the database.
    // Stripe rejects conflicting parameters (including a different client URL).
    const window = Math.floor(Date.now() / 300_000);
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: user.email || undefined,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "eur",
            unit_amount: Math.round(breakdown.bookingToken * 100),
            product_data: {
              name: "AnyJob booking confirmation",
              description: `Platform €${breakdown.platformFee.toFixed(2)} + connection €${breakdown.connectionFee.toFixed(2)}. Pay the provider €${breakdown.sellerQuote.toFixed(2)} separately in cash/on-site.`,
            },
          },
        },
      ],
      metadata: {
        type: "bid_acceptance_fee",
        bid_id: bid.id,
        inquiry_id: bid.inquiry_id,
        buyer_id: user.id,
        provider_id: bid.provider_id,
        ...feeMetadata(breakdown),
        seller_quote: String(breakdown.sellerQuote),
        anyjob_fee: String(breakdown.bookingToken),
        buyer_total: String(breakdown.buyerTotal),
        client,
      },
      success_url: `${origin}/api/payments/bid-checkout/success?session_id={CHECKOUT_SESSION_ID}&client=${client}`,
      cancel_url:
        client === "mobile"
          ? `${origin}/api/payments/bid-checkout/return?inquiry_id=${encodeURIComponent(bid.inquiry_id)}&payment=cancelled`
          : `${origin}/dashboard/requests/${bid.inquiry_id}?payment=cancelled`,
    }, { idempotencyKey: `bid-checkout-${bid.id}-${window}` });

    return NextResponse.json({ checkoutUrl: session.url, sessionId: session.id });
  } catch (error) {
    if ((error as { type?: string })?.type === "StripeIdempotencyError") {
      return NextResponse.json({ error: "A checkout is already open for this quote. Check it before retrying." }, { status: 409 });
    }
    return NextResponse.json({ error: "Could not confirm checkout. Please retry shortly." }, { status: 503 });
  }
}
