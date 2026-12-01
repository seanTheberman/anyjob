import { acceptBidAndUnlockChat } from "@/lib/bids/accept-bid";
import { recordCheckoutTransaction } from "@/lib/payments/transactions";
import { getStripe } from "@/lib/stripe/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

function mobileRedirect(inquiryId: string, payment: string) {
  const location = `anyjob://requests/${encodeURIComponent(inquiryId)}?payment=${encodeURIComponent(payment)}`;
  return new NextResponse(null, { status: 302, headers: { Location: location } });
}

export async function GET(request: NextRequest) {
  const fallbackUrl = new URL("/", request.url);

  try {
    const sessionId = request.nextUrl.searchParams.get("session_id");
    if (!sessionId) {
      fallbackUrl.pathname = "/dashboard/requests";
      fallbackUrl.searchParams.set("payment", "missing_session");
      return NextResponse.redirect(fallbackUrl);
    }

    const stripe = getStripe();
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const bidId = session.metadata?.bid_id;
    const inquiryId = session.metadata?.inquiry_id;
    const buyerId = session.metadata?.buyer_id;
    const client =
      session.metadata?.client === "mobile" || request.nextUrl.searchParams.get("client") === "mobile"
        ? "mobile"
        : "web";

    if (
      session.metadata?.type !== "bid_acceptance_fee" ||
      !bidId ||
      !inquiryId ||
      !buyerId ||
      session.payment_status !== "paid"
    ) {
      if (client === "mobile" && inquiryId) {
        return mobileRedirect(inquiryId, "not_paid");
      }
      fallbackUrl.pathname = inquiryId ? `/dashboard/requests/${inquiryId}` : "/dashboard/requests";
      fallbackUrl.searchParams.set("payment", "not_paid");
      return NextResponse.redirect(fallbackUrl);
    }

    const supabase =
      client === "mobile" ? createAdminSupabaseClient() : await createServerSupabaseClient();

    if (client === "web") {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user || user.id !== buyerId) {
        fallbackUrl.pathname = `/dashboard/requests/${inquiryId}`;
        fallbackUrl.searchParams.set("payment", "auth_required");
        return NextResponse.redirect(fallbackUrl);
      }
    }

    const dataClient = supabase as any;
    const { data: bid, error: bidError } = await dataClient
      .from("bids")
      .select("id,inquiry_id,provider_id,status,inquiry:service_inquiries!bids_inquiry_id_fkey(user_id)")
      .eq("id", bidId)
      .single();

    const inquiry = Array.isArray(bid?.inquiry) ? bid?.inquiry[0] : bid?.inquiry;

    if (bidError || !bid || !inquiry || inquiry.user_id !== buyerId) {
      if (client === "mobile") {
        return mobileRedirect(inquiryId, "bid_not_found");
      }
      fallbackUrl.pathname = `/dashboard/requests/${inquiryId}`;
      fallbackUrl.searchParams.set("payment", "bid_not_found");
      return NextResponse.redirect(fallbackUrl);
    }

    await acceptBidAndUnlockChat(dataClient, { ...bid, inquiry });
    await recordCheckoutTransaction({
      session,
      kind: "booking_token",
      sourceId: bidId,
      userId: buyerId,
      counterpartyUserId: String(bid.provider_id || "") || null,
      description: `Booking token for request ${inquiryId}`,
      metadata: { inquiry_id: inquiryId },
    });

    if (client === "mobile") {
      return mobileRedirect(inquiryId, "success");
    }

    fallbackUrl.pathname = `/dashboard/requests/${inquiryId}`;
    fallbackUrl.searchParams.set("payment", "success");
    return NextResponse.redirect(fallbackUrl);
  } catch (error) {
    console.error("Bid checkout confirmation failed:", error);
    fallbackUrl.pathname = "/dashboard/requests";
    fallbackUrl.searchParams.set("payment", "failed");
    return NextResponse.redirect(fallbackUrl);
  }
}
