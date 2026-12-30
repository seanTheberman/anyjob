import { documentSides } from "@/lib/kyc/document-sides";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getBuyerKycStatus } from "@/lib/kyc/buyer-kyc";
import { scheduleJobEvent } from "@/lib/notifications/email-functions";

export async function GET() {
  const auth = await createServerSupabaseClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminSupabaseClient() as never as {
    from(table: string): any;
  };
  const [buyer, seller, files] = await Promise.all([
    admin
      .from("buyers")
      .select(
        "kyc_status,id_document_url,selfie_video_url,email_verified,phone_verified",
      )
      .eq("id", user.id)
      .maybeSingle(),
    admin
      .from("sellers")
      .select(
        "status,id_document_url,selfie_video_url,insurance_document_url,email_verified,phone_verified",
      )
      .eq("id", user.id)
      .maybeSingle(),
    admin
      .from("user_images")
      .select("id,image_type,title,description,created_at")
      .eq("user_id", user.id)
      .in("image_type", ["id_document", "selfie_video"])
      .order("created_at", { ascending: false }),
  ]);
  if (buyer.error || seller.error || files.error)
    return NextResponse.json({error:"Verification temporarily unavailable."},{status:503});
  const row = seller.data || buyer.data || {};
  const buyerApproval = seller.data ? null : await getBuyerKycStatus(admin, user.id).catch(() => null);
  if (!seller.data && !buyerApproval)
    return NextResponse.json({ error: "Verification temporarily unavailable." }, { status: 503 });
  const approved = seller.data
    ? row.status === "approved"
    : Boolean(buyerApproval?.adminOverride);
  const identityFiles =
    files.data?.filter((file: any) => file.image_type === "id_document") || [];
  const { front: frontFile, back: backFile } = documentSides(identityFiles);
  return NextResponse.json({
    verification: {
      approved,
      status: seller.data ? row.status : buyerApproval?.status || row.kyc_status,
      emailVerified: Boolean(row.email_verified || user.email_confirmed_at),
      phoneVerified: Boolean(row.phone_verified),
      idUploaded: Boolean(row.id_document_url || identityFiles.length),
      idFrontUploaded: Boolean(frontFile || (!identityFiles.length && row.id_document_url)),
      idBackUploaded: Boolean(backFile),
      selfieUploaded: Boolean(
        row.selfie_video_url ||
        files.data?.some((file: any) => file.image_type === "selfie_video"),
      ),
      insuranceUploaded: seller.data
        ? Boolean(row.insurance_document_url)
        : undefined,
    },
    files: (files.data || []).map(({ id, image_type, title, created_at }: { id: string; image_type: string; title: string; created_at: string }) => ({ id, image_type, title, created_at })),
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await createServerSupabaseClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as {
    kind?: unknown;
    url?: unknown;
  };
  const kind = String(body.kind || "");
  const url = String(body.url || "").trim();
  if (kind !== "insurance" || !/^https:\/\//i.test(url))
    return NextResponse.json(
      { error: "A valid insurance document URL is required" },
      { status: 400 },
    );
  const admin = createAdminSupabaseClient() as never as {
    from(table: string): any;
  };
  const { error } = await admin
    .from("sellers")
    .update({
      insurance_document_url: url,
      verification_status: "pending",
      kyc_submitted_at: new Date().toISOString(),
    })
    .eq("id", user.id);
  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });
  await scheduleJobEvent({
    action: "insurance_document_submitted",
    userId: user.id,
    eventId: user.id,
    status: "submitted",
    changedAt: new Date().toISOString(),
    sourceTable: "sellers",
    actionPath: "/pro/profile#kyc",
  });
  return NextResponse.json({ success: true });
}
