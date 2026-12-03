import { NextRequest, NextResponse } from "next/server";
import { BookingVerificationError, fulfillBookingCheckout } from "@/lib/payments/fulfill-booking";
import { getStripe } from "@/lib/stripe/server";

export async function GET(request: NextRequest) {
  const url = new URL("/anyjob-select/thank-you", request.url);
  const redirect = (status: string) => { url.searchParams.set("status", status); return NextResponse.redirect(url); };
  try {
    const sessionId = request.nextUrl.searchParams.get("session_id");
    if (!sessionId) return redirect("missing_session");
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    if (session.metadata?.type !== "anyjob_select_quote_acceptance_fee") return redirect("not_paid");
    const result = await fulfillBookingCheckout(session);
    url.searchParams.set("job", result.inquiryId.slice(0, 8));
    return redirect("paid");
  } catch (error) {
    console.error("AnyJob Select checkout confirmation failed:", error);
    return redirect(error instanceof BookingVerificationError ? error.reason : "failed");
  }
}
