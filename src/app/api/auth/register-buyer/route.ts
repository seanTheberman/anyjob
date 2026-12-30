import { completeRegistration, incompleteRegistration, verificationWarning } from "@/lib/auth/registration";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { upsertCustomAuthUser } from "@/lib/custom-auth/users";
import { invokeEmailFunction } from "@/lib/notifications/email-functions";
import { NextRequest, NextResponse } from "next/server";
import {
  MarketLocationError,
  addressForMarket,
  marketLocationRow,
  verifyMarketLocationToken,
} from "@/lib/location/market-location";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const body = await request.json();

    const {
      firstName,
      lastName,
      email,
      password,
      phone,
      address,
      locationToken,
      newsletterSubscribed
    } = body;
    const location = verifyMarketLocationToken(
      request,
      locationToken || request.cookies.get("anyjob_market_location")?.value,
    );
  const addressDetails = addressForMarket(location, body.addressDetails);

    const existingAccount = body.useExistingAccount === true ? (await supabase.auth.getUser()).data.user : null;
    if (body.useExistingAccount === true && (!existingAccount?.email_confirmed_at ||
        existingAccount.email?.toLowerCase() !== String(email).toLowerCase())) {
      return NextResponse.json({error:"Sign in with your verified email to finish setup."},{status:401});
    }
    // Validation
    if (!firstName || !lastName || !email || (!existingAccount && !password) || !address) {
      return NextResponse.json(
        { error: "First name, last name, email, password, and address are required" },
        { status: 400 }
      );
    }

    if (!existingAccount && password.length < 8) {
      return NextResponse.json(
        { error: "Password must be at least 8 characters long" },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: "Invalid email format" },
        { status: 400 }
      );
    }

    // Check if user already exists
    const { data: existingUser, error: existingUserError } = await supabase
      .from('buyers')
      .select('email')
      .eq('email', email.toLowerCase())
      .maybeSingle();
    if (existingUserError) {
      return NextResponse.json({ error: "Account lookup unavailable. Please retry." }, { status: 503 });
    }

    if (existingUser) {
      return NextResponse.json(
        { error: "A user with this email already exists" },
        { status: 409 }
      );
    }

    // Create auth user with Supabase Auth
    const { data: authData, error: authError } = existingAccount ? {data:{user:existingAccount},error:null} : await supabase.auth.signUp({
      email: email.toLowerCase(),
      password: password,
      options: {
        data: {
          role: 'buyer',
          full_name: `${firstName} ${lastName}`,
          first_name: firstName,
          last_name: lastName
        }
      }
    });

    if (authError) {
      console.error('Auth signup error:', authError);
      return NextResponse.json(
        { error: authError.message || "Failed to create account" },
        { status: 400 }
      );
    }

    if (!authData.user) {
      return NextResponse.json(
        { error: "Failed to create user account" },
        { status: 500 }
      );
    }

    if (!authData.user.identities?.length) {
      return NextResponse.json({ error: "Please sign in or recover your existing account to continue." }, { status: 409 });
    }

    if (existingAccount) {
      const admin = createAdminSupabaseClient() as any;
      const result = await admin.from("eloo_profiles").select("role").eq("id", existingAccount.id).maybeSingle();
      if (result.error || !result.data || result.data.role === "admin")
        return NextResponse.json({error:"Cannot resume this registration."},{status:409});
    }
    const account = {
          id: authData.user.id,
          email: email.toLowerCase(),
          first_name: firstName,
          last_name: lastName,
          phone: phone || null,
          address: address || null,
          city: addressDetails.city,
          postal_code: addressDetails.postalCode || null,
          country: location.country,
          country_code: location.countryCode,
          region: addressDetails.region || null,
          location_verified_at: new Date().toISOString(),
          newsletter_subscribed: newsletterSubscribed || false,
          email_verified: Boolean(existingAccount?.email_confirmed_at),
          phone_verified: false
        };
    try {
      await completeRegistration(marketLocationRow(authData.user.id, location), account, null, null, newsletterSubscribed === true);
    } catch {
      return NextResponse.json(incompleteRegistration, {status:503});
    }
    const customAuth = existingAccount ? {ok:true} : await upsertCustomAuthUser({
      supabaseUserId: authData.user.id,
      email: email.toLowerCase(),
      password,
      role: "buyer",
      metadata: {
        firstName,
        lastName,
        phone: phone || null,
      },
    });

    const verificationEmail = existingAccount ? {ok:true} : await invokeEmailFunction({
      functionName: "email-verification",
      payload: {
        tenantSlug: "default",
        action: "request",
        email: email.toLowerCase(),
      },
      useServiceRole: true,
    });

    const warning = !verificationEmail.ok ? verificationWarning :
      customAuth?.ok === false ? "Account created. Additional account setup needs review. Sign in before continuing." : null;
    return NextResponse.json({
      success: true, warning, verificationRequested: !existingAccount && verificationEmail.ok,
      message: warning || (existingAccount ? "Account setup complete." : "Account created. Check your email for verification."),
      user: {
        id: authData.user.id,
        email: authData.user.email,
        role: 'buyer'
      }
    }, { status: warning ? 202 : 201 });

  } catch (error) {
    if (error instanceof MarketLocationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Registration error:', error);
    return NextResponse.json(
      { error: "An unexpected error occurred during registration" },
      { status: 500 }
    );
  }
}
