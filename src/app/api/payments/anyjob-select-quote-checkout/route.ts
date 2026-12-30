import { NextRequest, NextResponse } from "next/server";

import { isAnyJobSelectInquiry, verifyAnyJobSelectToken } from "@/lib/anyjob-select";
import { selectFees } from "@/lib/payments/fees";
import { calculateBookingTokenBreakdown, feeMetadata } from "@/lib/booking-token";
import { getStripe, getStripeSecretKey } from "@/lib/stripe/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { usersHaveBlockedEachOther } from "@/lib/safety/blocks";

async function selectedQuote(token: string) {
  const supabase = createAdminSupabaseClient() as never as { from(table: string): any };
  const { data, error } = await supabase
    .from("admin_select_quote_acceptances")
    .select("*, bid:bids!admin_select_quote_acceptances_bid_id_fkey(*, inquiry:service_inquiries!bids_inquiry_id_fkey(*))")
    .eq("token", token)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function selectedQuoteFromSignedToken(token: string) {
  const payload = verifyAnyJobSelectToken(token);
  if (!payload) return null;
  const supabase = createAdminSupabaseClient() as never as { from(table: string): any };
  const { data: bid, error } = await supabase
    .from("bids")
    .select("*, inquiry:service_inquiries!bids_inquiry_id_fkey(*)")
    .eq("id", payload.bidId)
    .eq("inquiry_id", payload.inquiryId)
    .maybeSingle();
  if (error || !bid) return null;
  const inquiry = Array.isArray(bid.inquiry) ? bid.inquiry[0] : bid.inquiry;
  const recipient = String(inquiry?.select_quote_recipient_email || inquiry?.email || "").toLowerCase();
  if (!inquiry || !isAnyJobSelectInquiry(inquiry) || recipient !== payload.recipientEmail.toLowerCase()) return null;
  // Old signed email links must acquire a durable selection before taking money.
  const { error: persistError } = await supabase.from("admin_select_quote_acceptances").upsert({
    inquiry_id: payload.inquiryId, bid_id: payload.bidId, token,
    recipient_email: payload.recipientEmail, status: "selected", selected_at: new Date().toISOString(),
  }, { onConflict: "token", ignoreDuplicates: true });
  if (persistError) throw persistError;
  return selectedQuote(token);
}

export async function GET(request: NextRequest) {
  const token = String(request.nextUrl.searchParams.get("token") || "");
  const fallbackUrl = new URL("/anyjob-select/thank-you", request.url);
  if (!token) {
    fallbackUrl.searchParams.set("status", "invalid");
    return NextResponse.redirect(fallbackUrl);
  }

  try {
    const selection = await selectedQuote(token) || await selectedQuoteFromSignedToken(token);
    const bid = selection?.bid;
    const inquiry = Array.isArray(bid?.inquiry) ? bid?.inquiry[0] : bid?.inquiry;
    if (!selection || !bid || !inquiry || !["selected", "emailed"].includes(String(selection.status || ""))) {
      fallbackUrl.searchParams.set("status", "unavailable");
      return NextResponse.redirect(fallbackUrl);
    }

    const openStatuses = inquiry.request_visibility === "private" ? ["approved", "submitted", "pending"] : ["approved", "submitted"];
    if (bid.status !== "pending" || !openStatuses.includes(inquiry.status) || !inquiry.user_id ||
        (inquiry.request_visibility === "private" && (inquiry.provider_decision_status !== "accepted" || inquiry.target_provider_id !== bid.provider_id)) ||
        await usersHaveBlockedEachOther(inquiry.user_id, bid.provider_id)) {
      fallbackUrl.searchParams.set("status", "unavailable");
      return NextResponse.redirect(fallbackUrl);
    }

    const breakdown = calculateBookingTokenBreakdown(Number(bid.amount || 0), await selectFees(selection.recipient_email, inquiry.country_code));
    if (!Number.isFinite(Number(bid.amount)) || Number(bid.amount) <= 0 || breakdown.bookingToken <= 0) {
      fallbackUrl.searchParams.set("status", "invalid_amount");
      fallbackUrl.searchParams.set("token", token);
      return NextResponse.redirect(fallbackUrl);
    }

    if (process.env.ANYJOB_SELECT_STRIPE_ENABLED !== "true" || !getStripeSecretKey()) {
      fallbackUrl.searchParams.set("status", "payment_unavailable");
      fallbackUrl.searchParams.set("token", token);
      return NextResponse.redirect(fallbackUrl);
    }

    const origin = request.nextUrl.origin;
    if (breakdown.bookingToken < 0.50) {
      fallbackUrl.searchParams.set("status", "invalid_amount");
      fallbackUrl.searchParams.set("token", token);
      return NextResponse.redirect(fallbackUrl);
    }
    const stripe = getStripe();
    // Bound rapid retries without storing a checkout intent in the database.
    // Stripe rejects conflicting parameters (including a different client URL).
    const window = Math.floor(Date.now() / 300_000);
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: selection.recipient_email || undefined,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "eur",
            unit_amount: Math.round(breakdown.bookingToken * 100),
            product_data: {
              name: "AnyJob Select booking fee",
              description: `Platform €${breakdown.platformFee.toFixed(2)} + connection €${breakdown.connectionFee.toFixed(2)}. Pay the provider €${breakdown.sellerQuote.toFixed(2)} separately in cash/on-site.`,
            },
          },
        },
      ],
      metadata: {
        type: "anyjob_select_quote_acceptance_fee",
        selection_id: selection.id,
        token,
        bid_id: bid.id,
        inquiry_id: bid.inquiry_id,
        buyer_email: selection.recipient_email,
        provider_id: bid.provider_id,
        ...feeMetadata(breakdown),
        seller_quote: String(breakdown.sellerQuote),
        anyjob_fee: String(breakdown.bookingToken),
        buyer_total: String(breakdown.buyerTotal),
      },
      success_url: `${origin}/api/payments/anyjob-select-quote-checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/anyjob-select/thank-you?status=cancelled&token=${encodeURIComponent(token)}`,
    }, { idempotencyKey: `anyjob-select-quote-checkout-${selection.id}-${window}` });

    return NextResponse.redirect(session.url || fallbackUrl);
  } catch {
    console.error("AnyJob Select checkout unavailable");
    fallbackUrl.searchParams.set("status", "failed");
    fallbackUrl.searchParams.set("token", token);
    return NextResponse.redirect(fallbackUrl);
  }
}
