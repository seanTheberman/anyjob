import { NextRequest, NextResponse } from "next/server";

import { getBuyerPlanById, getProviderPlanRules } from "@/lib/plans/provider-plan-server";
import { recordCheckoutTransaction } from "@/lib/payments/transactions";
import { getStripe } from "@/lib/stripe/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { scheduleJobEvent } from "@/lib/notifications/email-functions";

function isoFromSeconds(value: unknown) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

function oneMonthFromNow() {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  return date.toISOString();
}

export async function GET(request: NextRequest) {
  const fallbackUrl = new URL("/pricing", request.url);

  try {
    const sessionId = request.nextUrl.searchParams.get("session_id");
    if (!sessionId) {
      fallbackUrl.searchParams.set("subscription", "missing_session");
      return NextResponse.redirect(fallbackUrl);
    }

    const stripe = getStripe();
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const userId = session.metadata?.user_id;
    const planId = session.metadata?.plan_id;
    const client = session.metadata?.client === "mobile" ? "mobile" : "web";

    if (
      session.metadata?.type !== "buyer_plan_subscription" ||
      !userId ||
      !planId ||
      session.mode !== "subscription" ||
      session.status !== "complete"
    ) {
      fallbackUrl.searchParams.set("subscription", "not_complete");
      return NextResponse.redirect(fallbackUrl);
    }

    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (client === "web" && (!user || user.id !== userId)) {
      fallbackUrl.searchParams.set("subscription", "auth_required");
      return NextResponse.redirect(fallbackUrl);
    }

    const admin = createAdminSupabaseClient();
    const rules = await getProviderPlanRules(admin as never);
    const plan = getBuyerPlanById(rules, planId);
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id || null;

    let stripeStatus = "active";
    let currentPeriodStart = new Date().toISOString();
    let currentPeriodEnd = oneMonthFromNow();

    if (subscriptionId) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const subscriptionRecord = subscription as never as Record<string, unknown>;
      stripeStatus = String(subscriptionRecord.status || "active");
      currentPeriodStart = isoFromSeconds(subscriptionRecord.current_period_start) || currentPeriodStart;
      currentPeriodEnd = isoFromSeconds(subscriptionRecord.current_period_end) || currentPeriodEnd;
    }

    const { error: subscriptionError } = await (admin as never as { from(table: string): any })
      .from("buyer_plan_subscriptions")
      .upsert(
        {
          user_id: userId,
          plan_id: plan.id,
          status: ["active", "trialing"].includes(stripeStatus) ? stripeStatus : "active",
          stripe_customer_id: typeof session.customer === "string" ? session.customer : session.customer?.id || null,
          stripe_checkout_session_id: session.id,
          stripe_subscription_id: subscriptionId,
          current_period_start: currentPeriodStart,
          current_period_end: currentPeriodEnd,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

    if (subscriptionError) {
      throw subscriptionError;
    }

    await recordCheckoutTransaction({
      session,
      kind: "buyer_subscription",
      sourceId: plan.id,
      userId,
      amount: Number(session.amount_total || 0) / 100,
      description: `${plan.name} buyer subscription`,
    });

    await scheduleJobEvent({
      action: "buyer_plan_subscription_success",
      userId,
      eventId: session.id,
      status: stripeStatus,
      message: `${plan.name} is active on your AnyJob buyer account.`,
      sourceTable: "buyer_plan_subscriptions",
      actionPath: "/pricing",
    });

    if (client === "mobile") {
      return new NextResponse(null, { status: 302, headers: { Location: `anyjob://plans?subscription=success&plan=${encodeURIComponent(plan.id)}` } });
    }
    fallbackUrl.searchParams.set("subscription", "success");
    fallbackUrl.searchParams.set("plan", plan.id);
    return NextResponse.redirect(fallbackUrl);
  } catch (error) {
    console.error("Buyer plan checkout confirmation failed:", error);
    fallbackUrl.searchParams.set("subscription", "failed");
    return NextResponse.redirect(fallbackUrl);
  }
}
