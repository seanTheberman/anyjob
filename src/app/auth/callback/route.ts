import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { persistUserMarketLocation, verifyMarketLocationToken } from "@/lib/location/market-location";

import { safeOAuthNext } from "@/lib/auth/oauth-redirect";
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const fail = () => NextResponse.redirect(`${origin}/login?error=auth_callback_error`);
  const code = searchParams.get("code");
  if (!code || searchParams.has("error")) return fail();
  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return fail();
    const { data: profile, error: profileError } = await supabase.from("eloo_profiles").select("id").eq("id", user.id).maybeSingle();
    if (profileError) return fail();
    if (!profile) {
      const { error: insertError } = await supabase.from("eloo_profiles").insert({id:user.id,role:"client",email:user.email,first_name:user.user_metadata?.given_name || user.user_metadata?.full_name?.split(" ")[0] || "User",last_name:user.user_metadata?.family_name || "",avatar_url:user.user_metadata?.avatar_url || null});
      if (insertError) return fail();
    }
    // Signing in does not require GPS. Posting still requires verified market location.
    const token = request.cookies.get("anyjob_market_location")?.value;
    if (token) { try { await persistUserMarketLocation(user.id, verifyMarketLocationToken(request,token)); } catch { /* An expired location must not prevent account sign-in. */ } }
    return NextResponse.redirect(`${origin}${safeOAuthNext(searchParams.get("next"))}`);
  } catch { return fail(); }
}
