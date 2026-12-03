import { NextRequest, NextResponse } from "next/server";

import { discountedMonthlyPrice, hasPlanDiscount } from "@/lib/plans/provider-plan-config";
import { getProviderPlanRules } from "@/lib/plans/provider-plan-server";
import { getStripe, getStripeSecretKey } from "@/lib/stripe/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "Sign in before upgrading your business plan." }, { status: 401 });

    const { planId, client } = await request.json();
    const admin = createAdminSupabaseClient() as any;
    const [{ data: business }, rules] = await Promise.all([
      admin.from("business_profiles").select("id,status,business_name").eq("owner_user_id", user.id).maybeSingle(),
      getProviderPlanRules(admin, { failOnError: true }),
    ]);
    if (!business) return NextResponse.json({ error: "A business profile is required for this plan." }, { status: 403 });
    const plan = rules.businessPlans.find((candidate) => candidate.id === planId && !candidate.archived);
    if (!plan) return NextResponse.json({ error: "Choose an available business plan." }, { status: 400 });
    if (plan.id === "business-free" || plan.priceMonthly <= 0) return NextResponse.json({ free: true });
    if (!getStripeSecretKey()) return NextResponse.json({ error: "Paid plan checkout is temporarily unavailable." }, { status: 503 });

    const stripe = getStripe();
    const checkoutPrice = discountedMonthlyPrice(plan);
    const useStoredStripePrice = Boolean(plan.stripePriceId && (!hasPlanDiscount(plan) || plan.stripeCouponId));
    const lineItem = useStoredStripePrice
      ? { quantity: 1, price: plan.stripePriceId }
      : {
          quantity: 1,
          price_data: {
            currency: plan.currency.toLowerCase(),
            unit_amount: Math.round(checkoutPrice * 100),
            recurring: { interval: "month" as const },
            product_data: { name: `AnyJob ${plan.name} business plan`, description: plan.description },
          },
        };
    const origin = request.nextUrl.origin;
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],
      customer_email: user.email || undefined,
      line_items: [lineItem],
      discounts: plan.stripeCouponId ? [{ coupon: plan.stripeCouponId }] : undefined,
      metadata: {
        type: "business_plan_subscription",
        user_id: user.id,
        business_id: business.id,
        plan_id: plan.id,
        plan_name: plan.name,
        client: client === "mobile" ? "mobile" : "web",
      },
      subscription_data: { metadata: { type: "business_plan_subscription", user_id: user.id, business_id: business.id, plan_id: plan.id } },
      success_url: `${origin}/api/payments/business-plan-checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: client === "mobile"
        ? `${origin}/api/payments/plan-checkout/return?subscription=cancelled`
        : `${origin}/pricing?subscription=cancelled`,
    });
    return NextResponse.json({ checkoutUrl: session.url, sessionId: session.id });
  } catch (error) {
    console.error("Business plan checkout creation failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to create business checkout." }, { status: 500 });
  }
}
