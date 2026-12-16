import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { upsertCustomAuthUser } from "@/lib/custom-auth/users";
import { invokeEmailFunction } from "@/lib/notifications/email-functions";
import { NextRequest, NextResponse } from "next/server";
import {
  MarketLocationError,
  addressForMarket,
  persistUserMarketLocation,
  verifyMarketLocationToken,
} from "@/lib/location/market-location";

function cleanString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function cleanStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => cleanString(item)).filter(Boolean);
}

function cleanNumber(value: unknown, fallback: number | null = null) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const body = await request.json();

    const {
      firstName,
      lastName,
      businessName,
      accountType = "individual",
      email,
      phone,
      password,
      address,
      locationToken,
      birthDate,
      serviceCategory,
      experience,
      description,
      siret,
      insurance,
      idDocumentUrl,
      selfieVideoUrl,
      insuranceDocumentUrl,
      workMode = "freelance",
      workChoices,
      shiftNiches,
      shiftRoles,
      shiftSkills,
      shiftCertifications,
      shiftAvailability,
      travelRadiusKm,
      preferredHourlyRate,
      preferredDayRate,
      openToFreelanceJobs,
      openToUrgentShifts,
      openToRecurringShifts,
      termsAccepted,
      newsletterAccepted
    } = body;
    const location = verifyMarketLocationToken(
      request,
      locationToken || request.cookies.get("anyjob_market_location")?.value,
    );
  const addressDetails = addressForMarket(location, body.addressDetails);

    const existingAccount = body.useExistingAccount === true
      ? (await supabase.auth.getUser()).data.user : null;
    if (body.useExistingAccount === true && (!existingAccount || existingAccount.email?.toLowerCase() !== cleanString(email).toLowerCase())) {
      return NextResponse.json({error:"Sign in with the account you want to register."},{status:401});
    }
    const providerAccountType = accountType === "business" || accountType === "agency" ? accountType : "individual";
    const providerBusinessName = cleanString(businessName);
    const providerWorkMode = workMode === "shift" || workMode === "both" ? workMode : "freelance";
    const workPreferenceList = cleanStringArray(workChoices).filter((choice) =>
      ["one-off", "projects", "shift"].includes(choice),
    );
    const wantsShiftWork = providerWorkMode === "shift" || providerWorkMode === "both";
    const shiftNicheList = cleanStringArray(shiftNiches);
    const shiftRoleList = cleanStringArray(shiftRoles);
    const shiftSkillList = cleanStringArray(shiftSkills);
    const shiftCertificationList = cleanStringArray(shiftCertifications);
    const hourlyRate = cleanNumber(preferredHourlyRate);
    const dayRate = cleanNumber(preferredDayRate);

    // Validation
    if (!firstName || !lastName || !email || !phone || (!existingAccount && !password) || !address ||
        !location.city || !birthDate || !serviceCategory) {
      return NextResponse.json(
        { error: "All required fields must be filled" },
        { status: 400 }
      );
    }

    if ((providerAccountType === "business" || providerAccountType === "agency") && !providerBusinessName) {
      return NextResponse.json(
        { error: "Business or agency name is required" },
        { status: 400 }
      );
    }

    if (wantsShiftWork && (!shiftNicheList.length || !shiftRoleList.length || (!hourlyRate && !dayRate))) {
      return NextResponse.json(
        { error: "Shift workers must choose at least one niche, one role, and a preferred hourly or day rate" },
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

    if (!termsAccepted) {
      return NextResponse.json(
        { error: "You must accept the terms and conditions" },
        { status: 400 }
      );
    }

    // Check if email already exists
    const { data: existingEmail } = await supabase
      .from('sellers')
      .select('email')
      .eq('email', email.toLowerCase())
      .single();

    if (existingEmail) {
      return NextResponse.json(
        { error: "A seller account with this email already exists" },
        { status: 409 }
      );
    }

    // Check if tax ID already exists (if provided)
    if (siret) {
      const { data: existingSiret } = await supabase
        .from('sellers')
        .select('siret')
        .eq('siret', siret)
        .single();

      if (existingSiret) {
        return NextResponse.json(
          { error: "This tax ID is already registered" },
          { status: 409 }
        );
      }
    }

    // Create auth user with Supabase Auth
    const { data: authData, error: authError } = existingAccount ? {data:{user:existingAccount,session:null},error:null} : await supabase.auth.signUp({
      email: email.toLowerCase(),
      password: password,
      options: {
        data: {
          role: 'seller',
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
        { error: "Failed to create seller account" },
        { status: 500 }
      );
    }

    if (!authData.user.identities?.length) {
      return NextResponse.json({ error: "Please sign in or recover your existing account to continue." }, { status: 409 });
    }

    // The signed location and pending KYC state are server-validated, not client-writable authority fields.
    const profileAdmin = createAdminSupabaseClient() as never as { from(table: string): any };
    const { data: existingProfile, error: existingProfileError } = await profileAdmin
      .from("eloo_profiles").select("role").eq("id", authData.user.id).maybeSingle();
    if (existingProfileError) {
      return NextResponse.json({ error: "Could not check your account. Please retry." }, { status: 503 });
    }
    if (existingProfile?.role === "admin") {
      return NextResponse.json({ error: "This account cannot be replaced by provider registration." }, { status: 409 });
    }

    const availabilityMetadata = {
      providerAccountType,
      businessName: providerBusinessName || null,
      marketplaceAvailability: "",
      responseTime: "",
      workPreferences: workPreferenceList,
    };

    // Insert seller profile data
    const { error: sellerError } = await profileAdmin
      .from('sellers')
      .insert([
        {
          id: authData.user.id,
          email: email.toLowerCase(),
          first_name: firstName,
          last_name: lastName,
          phone: phone,
          address: address,
          city: addressDetails.city,
          postal_code: addressDetails.postalCode || "N/A",
          country: location.country,
          country_code: location.countryCode,
          region: addressDetails.region || null,
          location_verified_at: new Date().toISOString(),
          birth_date: birthDate,
          service_category: serviceCategory,
          experience_level: experience || null,
          description: description || null,
          siret: siret || null,
          insurance_status: insurance || null,
          id_document_url: idDocumentUrl || null,
          selfie_video_url: selfieVideoUrl || null,
          insurance_document_url: insuranceDocumentUrl || null,
          kyc_submitted_at: idDocumentUrl && selfieVideoUrl && (insuranceDocumentUrl || insurance) ? new Date().toISOString() : null,
          availability: availabilityMetadata,
          provider_work_mode: providerWorkMode,
          can_work_freelance: providerWorkMode === "freelance" || providerWorkMode === "both",
          can_work_shifts: wantsShiftWork,
          terms_accepted: termsAccepted,
          newsletter_subscribed: newsletterAccepted || false,
          status: 'pending',
          email_verified: Boolean(existingAccount?.email_confirmed_at),
          phone_verified: false,
          background_check_status: 'pending'
        }
      ]);

    if (sellerError) {
      console.error('Seller insert error:', sellerError);
      return NextResponse.json(
        { error: "Failed to create seller profile" },
        { status: 500 }
      );
    }

    const { error: profileError } = await profileAdmin
      .from('eloo_profiles')
      .upsert({
        id: authData.user.id,
        email: email.toLowerCase(),
        first_name: firstName,
        last_name: lastName,
        phone,
        city: addressDetails.city,
        postal_code: addressDetails.postalCode || null,
        country: location.country,
        country_code: location.countryCode,
        region: addressDetails.region || null,
        location_verified_at: new Date().toISOString(),
        role: 'provider',
        is_verified: false,
        kyc_status: idDocumentUrl && selfieVideoUrl && (insuranceDocumentUrl || insurance) ? 'submitted' : 'not_started',
        kyc_submitted_at: idDocumentUrl && selfieVideoUrl && (insuranceDocumentUrl || insurance) ? new Date().toISOString() : null,
        provider_work_mode: providerWorkMode,
        can_work_freelance: providerWorkMode === "freelance" || providerWorkMode === "both",
        can_work_shifts: wantsShiftWork,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });

    if (profileError) {
      console.error('Provider profile insert error:', profileError);
      return NextResponse.json(
        { error: "Failed to create provider profile" },
        { status: 500 }
      );
    }

    if (wantsShiftWork) {
      const admin = createAdminSupabaseClient();
      const adminDb = admin as never as {
        from: (table: string) => {
          upsert: (values: Record<string, unknown>, options?: Record<string, unknown>) => {
            select: (columns?: string) => {
              single: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
            };
          };
        };
      };

      const { error: shiftProfileError } = await adminDb
        .from("shift_worker_profiles")
        .upsert({
          user_id: authData.user.id,
          provider_profile_id: authData.user.id,
          work_mode: providerWorkMode === "both" ? "both" : "shift",
          niches: shiftNicheList,
          preferred_roles: shiftRoleList,
          skills: shiftSkillList,
          certifications: shiftCertificationList,
          availability: shiftAvailability && typeof shiftAvailability === "object" ? shiftAvailability : {},
          travel_radius_km: cleanNumber(travelRadiusKm, 10),
          preferred_hourly_rate: hourlyRate,
          preferred_day_rate: dayRate,
          market_rate_acknowledged_at: new Date().toISOString(),
          open_to_freelance_jobs: providerWorkMode === "both" || openToFreelanceJobs === true,
          open_to_urgent_shifts: openToUrgentShifts === true,
          open_to_recurring_shifts: openToRecurringShifts === true,
          status: "available",
          country_code: location.countryCode,
        }, { onConflict: "user_id" })
        .select("*")
        .single();

      if (shiftProfileError) {
        console.error("Shift worker profile insert error:", shiftProfileError);
        return NextResponse.json(
          { error: "Seller account was created, but shift worker profile setup failed" },
          { status: 500 }
        );
      }
    }

    await persistUserMarketLocation(authData.user.id, location, addressDetails);

    await (createAdminSupabaseClient() as never as { from(table: string): any })
      .from("user_notification_preferences")
      .upsert({
        user_id: authData.user.id,
        marketing_emails: newsletterAccepted === true,
        marketing_consent_at: newsletterAccepted === true ? new Date().toISOString() : null,
      }, { onConflict: "user_id" });

    if (!existingAccount) await upsertCustomAuthUser({
      supabaseUserId: authData.user.id,
      email: email.toLowerCase(),
      password,
      role: "provider",
      metadata: {
        firstName,
        lastName,
        providerAccountType,
        providerWorkMode,
      },
    });

    const verificationEmail = existingAccount?.email_confirmed_at ? {ok:true} : await invokeEmailFunction({
      functionName: "email-verification",
      payload: {
        tenantSlug: "default",
        action: "request",
        email: email.toLowerCase(),
      },
      useServiceRole: true,
    });

    if (!verificationEmail.ok) {
      console.error("Provider verification email failed:", verificationEmail);
    }

    return NextResponse.json({
      success: true,
      message: "Seller registration successful. Check your email to verify your account. Your provider account is pending KYC verification.",
      user: {
        id: authData.user.id,
        email: authData.user.email,
        role: 'seller',
        status: 'pending'
      },
      session: authData.session
    }, { status: 201 });

  } catch (error) {
    if (error instanceof MarketLocationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Seller registration error:', error);
    return NextResponse.json(
      { error: "An unexpected error occurred during registration" },
      { status: 500 }
    );
  }
}
