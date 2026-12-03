import { getStripe } from "@/lib/stripe/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { fulfillShiftCheckout, ShiftVerificationError } from "@/lib/payments/fulfill-shift";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const destination = new URL("/dashboard/business", request.url);
  try {
    const sessionId = request.nextUrl.searchParams.get("session_id");
    if (!sessionId) { destination.searchParams.set("payment", "missing_session"); return NextResponse.redirect(destination); }
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || user.id !== session.metadata?.owner_user_id) {
      destination.searchParams.set("payment", "auth_required");
      return NextResponse.redirect(destination);
    }
    const result = await fulfillShiftCheckout(session);
    destination.searchParams.set("application", result.applicationId);
    destination.searchParams.set("payment", "success");
  } catch (error) {
    console.error("Shift escrow checkout confirmation failed:", error);
    destination.searchParams.set("payment", error instanceof ShiftVerificationError ? error.reason : "failed");
  }
  return NextResponse.redirect(destination);
}
