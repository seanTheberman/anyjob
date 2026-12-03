import { BookingVerificationError, fulfillBookingCheckout } from "@/lib/payments/fulfill-booking";
import { getStripe } from "@/lib/stripe/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  let inquiryId = "";
  let mobile = false;
  const redirect = (payment: string) => {
    const path = inquiryId ? `/requests/${encodeURIComponent(inquiryId)}` : "/requests";
    if (mobile) return new NextResponse(null, { status: 302, headers: { Location: `anyjob:/${path}?payment=${payment}` } });
    const url = new URL(`/dashboard${path}`, request.url);
    url.searchParams.set("payment", payment);
    return NextResponse.redirect(url);
  };
  try {
    const sessionId = request.nextUrl.searchParams.get("session_id");
    if (!sessionId) return redirect("missing_session");
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    if (session.metadata?.type !== "bid_acceptance_fee") return redirect("not_paid");
    // Client-supplied query parameters cannot switch authentication modes.
    mobile = session.metadata.client === "mobile";
    inquiryId = session.metadata.inquiry_id || "";
    if (!mobile) {
      const supabase = await createServerSupabaseClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || user.id !== session.metadata.buyer_id) return redirect("auth_required");
    }
    await fulfillBookingCheckout(session);
    return redirect("success");
  } catch (error) {
    console.error("Bid checkout confirmation failed:", error);
    return redirect(error instanceof BookingVerificationError ? error.reason : "failed");
  }
}
