import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getFastAuthUser } from "@/lib/auth/fast-user";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { notifyJobEvent } from "@/lib/notifications/email-functions";
import {
  MarketLocationError,
  addressForMarket,
  persistUserMarketLocation,
  verifyMarketLocationToken,
} from "@/lib/location/market-location";

function cleanString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function cleanArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => cleanString(item)).filter(Boolean);
}

function cleanDocuments(value: unknown) {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const record = item as Record<string, unknown>;
      const upload = record.upload && typeof record.upload === "object" ? record.upload as Record<string, unknown> : null;
      const type = cleanString(record.type || record.key);
      const label = cleanString(record.label);
      const link = cleanString(record.link);
      const fileName = cleanString(upload?.fileName || record.fileName);
      const dataUrl = cleanString(upload?.dataUrl || upload?.url || record.dataUrl || record.url);

      if (!link && !dataUrl) return null;

      return {
        type,
        label,
        link,
        upload: dataUrl ? { fileName, dataUrl } : null,
      };
    })
    .filter((document): document is { type: string; label: string; link: string; upload: { fileName: string; dataUrl: string } | null } => Boolean(document));
}

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const user = await getFastAuthUser(supabase);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: business, error: businessError } = await supabase
      .from("business_profiles")
      .select("*")
      .eq("owner_user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (businessError) {
      return NextResponse.json({ error: businessError.message }, { status: 500 });
    }

    return NextResponse.json({ business });
  } catch (error) {
    console.error("Business status lookup failed:", error);
    return NextResponse.json({ error: "Failed to load business profile" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const user = await getFastAuthUser(supabase);

    if (!user) {
      return NextResponse.json({ error: "Sign in before registering a business" }, { status: 401 });
    }

    const body = await request.json();
    const location = verifyMarketLocationToken(
      request,
      body.locationToken || request.cookies.get("anyjob_market_location")?.value,
    );
  const addressDetails = addressForMarket(location, body.addressDetails);
    await persistUserMarketLocation(user.id, location, addressDetails);
    const businessName = cleanString(body.businessName);
    const legalName = cleanString(body.legalName);
    const registrationNumber = cleanString(body.registrationNumber);
    const businessType = cleanString(body.businessType);
    const industry = cleanString(body.industry);
    const contactName = cleanString(body.contactName);
    const contactEmail = cleanString(body.contactEmail);
    const contactPhone = cleanString(body.contactPhone);
    const address = cleanString(body.address);
    const city = addressDetails.city;
    const postalCode = addressDetails.postalCode;
    const country = location.country;
    const submittedDocuments = cleanDocuments(body.documents);
    const legacyDocumentUrl = cleanString(body.documentUrl) || cleanString(body.documentDataUrl);
    const documentUrl = submittedDocuments.length ? JSON.stringify(submittedDocuments) : legacyDocumentUrl;
    const documentSource = submittedDocuments.length
      ? submittedDocuments.some((document) => document.upload) ? "upload" : "url"
      : cleanString(body.documentDataUrl) ? "upload" : "url";
    const typicalWorkTypes = cleanArray(body.typicalWorkTypes);
    const typicalRolesNeeded = cleanArray(body.typicalRolesNeeded);
    const hasRegistrationDocument = submittedDocuments.length
      ? submittedDocuments.some((document) => document.type === "registration")
      : Boolean(legacyDocumentUrl);

    const required = [
      businessName,
      registrationNumber,
      businessType,
      industry,
      contactName,
      contactEmail,
      contactPhone,
      address,
      city,
      hasRegistrationDocument ? documentUrl : "",
    ];

    if (required.some((value) => !value)) {
      return NextResponse.json(
        { error: "Business name, registration number, contact details, address, and company registration document are required" },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      return NextResponse.json({ error: "Invalid business contact email" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const adminDb = admin as never as {
      from: (table: string) => {
        select: (columns: string) => {
          eq: (column: string, value: string) => {
            order: (column: string, options?: { ascending?: boolean }) => {
              limit: (count: number) => {
                maybeSingle: () => Promise<{ data: { id?: string; owner_user_id?: string } | null; error: { message: string } | null }>;
              };
            };
          };
        };
        insert: (values: Record<string, unknown>) => {
          select: (columns?: string) => {
            single: () => Promise<{ data: Record<string, unknown> | null; error: { message: string; code?: string } | null }>;
          };
        };
        update: (values: Record<string, unknown>) => {
          eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>;
        };
      };
    };

    const { data: existingForUser } = await adminDb
      .from("business_profiles")
      .select("id,owner_user_id")
      .eq("owner_user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingForUser?.id) {
      return NextResponse.json(
        { error: "This account already has a business registration. Use admin review or update after rejection." },
        { status: 409 }
      );
    }

    const { data: business, error: insertError } = await adminDb
      .from("business_profiles")
      .insert({
        owner_user_id: user.id,
        business_name: businessName,
        legal_name: legalName || businessName,
        registration_number: registrationNumber,
        business_type: businessType,
        industry,
        contact_name: contactName,
        contact_email: contactEmail.toLowerCase(),
        contact_phone: contactPhone,
        address,
        city,
        postal_code: postalCode || null,
        country,
        country_code: location.countryCode,
        region: addressDetails.region || null,
        location_verified_at: new Date().toISOString(),
        document_url: documentUrl,
        document_source: documentSource,
        typical_work_types: typicalWorkTypes,
        typical_roles_needed: typicalRolesNeeded,
        status: "pending",
      })
      .select("*")
      .single();

    if (insertError) {
      const conflict = insertError.code === "23505" ? "A business with this registration number already exists" : insertError.message;
      return NextResponse.json({ error: conflict }, { status: insertError.code === "23505" ? 409 : 500 });
    }

    await Promise.all([
      adminDb.from("eloo_profiles").update({
        has_business_profile: true,
        business_registration_status: "pending",
        updated_at: new Date().toISOString(),
      }).eq("id", user.id),
      adminDb.from("user_profiles").update({ updated_at: new Date().toISOString() }).eq("id", user.id),
    ]);

    await notifyJobEvent({
      action: "business_status_changed",
      userId: user.id,
      email: contactEmail.toLowerCase(),
      businessId: business?.id,
      status: "pending",
      reason: "We received your business registration and it is waiting for admin review.",
      changedAt: new Date().toISOString(),
      sourceTable: "business_profiles",
    });

    return NextResponse.json({ business }, { status: 201 });
  } catch (error) {
    if (error instanceof MarketLocationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Business registration failed:", error);
    return NextResponse.json({ error: "Failed to register business" }, { status: 500 });
  }
}
