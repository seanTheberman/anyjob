import { NextRequest, NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe/server";
import { BOOKING_CHECKOUT_TYPES, fulfillBookingCheckout } from "@/lib/payments/fulfill-booking";
import { fulfillShiftCheckout } from "@/lib/payments/fulfill-shift";
import type Stripe from "stripe";
import { getBookingWebhookSecret } from "@/lib/payments/webhook-secret";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let secret: string | null;
  try { secret = await getBookingWebhookSecret(); }
  catch { return NextResponse.json({ error: "Webhook configuration unavailable" }, { status: 503 }); }
  if (!secret) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(await request.text(), signature, secret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) {
    return NextResponse.json({ received: true });
  }
  const session = event.data.object as Stripe.Checkout.Session;
  if (![...BOOKING_CHECKOUT_TYPES, "shift_escrow_payment"].includes(session.metadata?.type || "") || session.payment_status !== "paid") {
    return NextResponse.json({ received: true });
  }
  try {
    if (session.metadata?.type === "shift_escrow_payment") await fulfillShiftCheckout(session);
    else await fulfillBookingCheckout(session);
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Booking webhook failed:", { eventId: event.id, sessionId: session.id, error });
    // Do not acknowledge failed fulfillment; Stripe must retry delivery.
    return NextResponse.json({ error: "Booking fulfillment pending" }, { status: 500 });
  }
}
