import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getFastAuthUser } from "@/lib/auth/fast-user";
import {
  getBusinessPlanById,
  getBuyerPlanById,
  getProviderActivePlan,
  getProviderPlanRules,
} from "@/lib/plans/provider-plan-server";

export async function GET() {
  const auth = await createServerSupabaseClient();
  const fastUser = await getFastAuthUser(auth);
  const user = fastUser?.user;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminSupabaseClient() as never as { from(table: string): any };
  const [rules, profile, seller, business] = await Promise.all([
    getProviderPlanRules(admin),
    admin.from("eloo_profiles").select("role,has_business_profile").eq("id", user.id).maybeSingle(),
    admin.from("sellers").select("id").eq("id", user.id).maybeSingle(),
    admin.from("business_profiles").select("id,status").eq("owner_user_id", user.id).maybeSingle(),
  ]);
  const role = seller.data ? "provider" : String(profile.data?.role || "buyer").toLowerCase();
  const activeProviderPlan = role === "provider" ? await getProviderActivePlan(admin, user.id, rules) : null;
  const hasBusiness = Boolean(business.data || profile.data?.has_business_profile);
  const [buyerSubscription, businessSubscription] = await Promise.all([
    role !== "provider" && !hasBusiness
      ? admin.from("buyer_plan_subscriptions").select("plan_id,status,current_period_end").eq("user_id", user.id).in("status", ["active", "trialing"]).maybeSingle()
      : Promise.resolve({ data: null }),
    role !== "provider" && hasBusiness
      ? admin.from("business_plan_subscriptions").select("plan_id,status,current_period_end").eq("user_id", user.id).in("status", ["active", "trialing"]).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const activePlanId = activeProviderPlan?.id
    || (hasBusiness
      ? getBusinessPlanById(rules, businessSubscription.data?.plan_id || "business-free").id
      : getBuyerPlanById(rules, buyerSubscription.data?.plan_id || "buyer-free").id);

  return NextResponse.json({
    role,
    hasBusiness,
    businessStatus: business.data?.status || null,
    activePlanId,
    rules,
  });
}
