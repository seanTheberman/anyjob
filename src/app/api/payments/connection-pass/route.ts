import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkoutAccount, feesFor } from "@/lib/payments/fees";
import { getStripe } from "@/lib/stripe/server";

export async function POST(request: NextRequest) {
  const auth = await createServerSupabaseClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  try {
    const { client, annualCents } = await request.json();
    const [{ rules, expiresAt }] = await Promise.all([feesFor(user.id), checkoutAccount()]);
    if (expiresAt || annualCents !== rules.annualCents) {
      return NextResponse.json(
        {
          error: expiresAt
            ? "Your pass is already active."
            : "Price changed. Refresh to review the new price.",
        },
        { status: 409 },
      );
    }
    const channel = client === "mobile" ? "mobile" : "web";
    const back = request.nextUrl.origin + "/api/payments/connection-pass/return";
    // One outstanding session per account across clients. A conflicting request
    // cannot create a second payment link for a different price or return URL.
    const window = Math.floor(Date.now() / 1800000);
    const session = await getStripe().checkout.sessions.create(
      {
        mode: "payment",
        payment_method_types: ["card"],
        customer_email: user.email,
        client_reference_id: user.id,
        expires_at: (window + 2) * 1800 + 60,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "eur",
              unit_amount: rules.annualCents,
              product_data: {
                name: "AnyJob Ireland · Annual connection pass",
                description:
                  "No connection fees for one year. Platform fees still apply. No automatic renewal.",
              },
            },
          },
        ],
        metadata: {
          type: "connection_pass",
          buyer_id: user.id,
          annual_cents: String(rules.annualCents),
          client: channel,
        },
        success_url: back + "?session_id={CHECKOUT_SESSION_ID}",
        cancel_url: back + "?cancel=" + channel,
      },
      { idempotencyKey: `pass-${user.id}-${window}` },
    );
    return NextResponse.json({ checkoutUrl: session.url });
  } catch (error) {
    if ((error as { type?: string }).type === "StripeIdempotencyError") {
      return NextResponse.json(
        { error: "A checkout is already open. Complete it there or try again in 30 minutes." },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "Membership checkout is temporarily unavailable." }, { status: 503 });
  }
}
