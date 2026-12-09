import { NextRequest, NextResponse } from "next/server";

import { recordCheckoutTransaction } from "@/lib/payments/transactions";
import { getBusinessPlanById, getProviderPlanRules } from "@/lib/plans/provider-plan-server";
import { getStripe } from "@/lib/stripe/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { scheduleJobEvent } from "@/lib/notifications/email-functions";

function isoFromSeconds(value: unknown) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

export async function GET(request: NextRequest) {
  const fallback = new URL("/pricing", request.url);
  try {
    const sessionId = request.nextUrl.searchParams.get("session_id");
    if (!sessionId) throw new Error("Missing checkout session.");
    const stripe = getStripe();
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const userId = session.metadata?.user_id;
    const businessId = session.metadata?.business_id;
    const planId = session.metadata?.plan_id;
    const client = session.metadata?.client === "mobile" ? "mobile" : "web";
    if (session.metadata?.type !== "business_plan_subscription" || !userId || !businessId || !planId || session.mode !== "subscription" || session.status !== "complete") {
      throw new Error("Business subscription is not complete.");
    }
    if (client === "web") {
      const auth = await createServerSupabaseClient();
      const { data: { user } } = await auth.auth.getUser();
      if (!user || user.id !== userId) {
        fallback.searchParams.set("subscription", "auth_required");
        return NextResponse.redirect(fallback);
      }
    }
    const admin = createAdminSupabaseClient() as any;
    const rules = await getProviderPlanRules(admin);
    const plan = getBusinessPlanById(rules, planId);
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id || null;
    let status = "active";
    let periodStart = new Date().toISOString();
    const periodEndDate = new Date();
    periodEndDate.setMonth(periodEndDate.getMonth() + 1);
    let periodEnd = periodEndDate.toISOString();
    if (subscriptionId) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId) as any;
      status = ["active", "trialing"].includes(subscription.status) ? subscription.status : "active";
      periodStart = isoFromSeconds(subscription.current_period_start) || periodStart;
      periodEnd = isoFromSeconds(subscription.current_period_end) || periodEnd;
    }
    const { error } = await admin.from("business_plan_subscriptions").upsert({
      user_id: userId,
      business_id: businessId,
      plan_id: plan.id,
      status,
      stripe_customer_id: typeof session.customer === "string" ? session.customer : session.customer?.id || null,
      stripe_checkout_session_id: session.id,
      stripe_subscription_id: subscriptionId,
      current_period_start: periodStart,
      current_period_end: periodEnd,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (error) throw error;
    await recordCheckoutTransaction({
      session,
      kind: "business_subscription",
      sourceId: plan.id,
      userId,
      amount: Number(session.amount_total || 0) / 100,
      description: `${plan.name} business subscription`,
      metadata: { business_id: businessId },
    });
    await scheduleJobEvent({
      action: "business_plan_subscription_success",
      userId,
      eventId: session.id,
      status,
      message: `${plan.name} is active for your AnyJob business account.`,
      sourceTable: "business_plan_subscriptions",
      actionPath: "/pricing",
    });
    if (client === "mobile") {
      return new NextResponse(null, { status: 302, headers: { Location: `anyjob://plans?subscription=success&plan=${encodeURIComponent(plan.id)}` } });
    }
    fallback.searchParams.set("subscription", "success");
    fallback.searchParams.set("plan", plan.id);
    return NextResponse.redirect(fallback);
  } catch (error) {
    console.error("Business plan checkout confirmation failed:", error);
    fallback.searchParams.set("subscription", "failed");
    return NextResponse.redirect(fallback);
  }
}
