import { addressForMarket, MarketLocationError } from '@/lib/location/market-location';
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { notifyJobEvent } from "@/lib/notifications/email-functions";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
async function currentUser() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function GET() {
  const user = await currentUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminSupabaseClient() as never as {
    from(table: string): any;
  };
  const [profile, buyer, seller, business] = await Promise.all([
    admin.from("eloo_profiles").select("*").eq("id", user.id).maybeSingle(),
    admin.from("buyers").select("*").eq("id", user.id).maybeSingle(),
    admin.from("sellers").select("*").eq("id", user.id).maybeSingle(),
    admin
      .from("business_profiles")
      .select("*")
      .eq("owner_user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  return NextResponse.json({
    user: { id: user.id, email: user.email },
    profile: profile.data,
    buyer: buyer.data,
    seller: seller.data,
    business: business.data,
  });
}

export async function PATCH(request: NextRequest) {
  const user = await currentUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const firstName = text(body.firstName);
  const lastName = text(body.lastName);
  const email = user.email || "";
  const phone = text(body.phone);
  const address = text(body.address);
  const profileImageUrl = text(body.profileImageUrl);
  if (!firstName || !lastName)
    return NextResponse.json(
      { error: "First and last name are required." },
      { status: 400 },
    );
  const admin = createAdminSupabaseClient() as never as {
    from(table: string): any;
  };
  const { data: verifiedProfile, error: verifiedProfileError } = await admin
    .from("eloo_profiles")
    .select("role,city,postal_code,country,country_code,region,location_verified_at")
    .eq("id", user.id)
    .maybeSingle();
  if (verifiedProfileError) {
    return NextResponse.json({ error: verifiedProfileError.message }, { status: 500 });
  }
  if (!verifiedProfile?.country_code || !verifiedProfile?.location_verified_at) {
    return NextResponse.json(
      { error: "Refresh your verified location before saving your profile." },
      { status: 409 },
    );
  }
  let addressDetails;
  try {
    addressDetails = addressForMarket({ countryCode: verifiedProfile.country_code, city: text(verifiedProfile.city), region: text(verifiedProfile.region), postalCode: text(verifiedProfile.postal_code) }, body.addressDetails);
  } catch (error) {
    return NextResponse.json({ error: error instanceof MarketLocationError ? error.message : 'Check the address details.' }, { status: 400 });
  }
  const city = addressDetails.city;
  const postalCode = addressDetails.postalCode;
  const now = new Date().toISOString();
  const results = await Promise.all([
    admin
      .from("eloo_profiles")
      .update({
        first_name: firstName,
        last_name: lastName,
        email,
        phone,
        city,
        postal_code: postalCode,
        country: verifiedProfile.country,
        country_code: verifiedProfile.country_code,
        region: addressDetails.region,
        location_verified_at: verifiedProfile.location_verified_at,
        avatar_url: profileImageUrl || null,
        updated_at: now,
      })
      .eq("id", user.id),
    admin
      .from(verifiedProfile.role === "provider" ? "sellers" : "buyers")
      .update({
        first_name: firstName,
        last_name: lastName,
        email,
        phone,
        city,
        postal_code: postalCode,
        address,
        profile_image_url: profileImageUrl || null,
        updated_at: now,
      })
      .eq("id", user.id),
  ]);
  const error = results.find((result) => result.error)?.error;
  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

export async function DELETE(request: NextRequest) {
  const user = await currentUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (text(body.confirmation) !== "DELETE") {
    return NextResponse.json(
      { error: "Type DELETE to confirm permanent account deletion." },
      { status: 400 },
    );
  }

  const admin = createAdminSupabaseClient();
  const deletionNotice = await notifyJobEvent({
    action: "account_deletion_requested",
    userId: user.id,
    email: user.email,
    eventId: `${user.id}:${new Date().toISOString()}`,
    sourceTable: "auth.users",
  });
  if (!deletionNotice.ok) console.error("Account deletion email failed:", deletionNotice);
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) {
    console.error("Account deletion failed:", error);
    return NextResponse.json(
      { error: "Your account could not be deleted. Please contact support." },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true });
}
