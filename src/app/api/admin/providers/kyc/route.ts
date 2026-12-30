import { documentSides } from "@/lib/kyc/document-sides";
import { NextResponse } from "next/server";

import { wakeNotification } from "@/lib/notifications/email-functions";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const allowedActions = ["approve", "request_docs", "reject", "suspend"] as const;
type KycAction = (typeof allowedActions)[number];
type AdminClient = { from: (table: string) => any };
type KycProviderRow = {
  id: string;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  id_document_url?: string | null;
  selfie_video_url?: string | null;
  insurance_document_url?: string | null;
  insurance_status?: string | null;
};

function isKycAction(value: unknown): value is KycAction {
  return typeof value === "string" && allowedActions.includes(value as KycAction);
}

type KycDocument = { user_id: string; image_type: string; title: string | null; description: string | null };

function hasBothSides(rows: KycDocument[], id: string) {
  const sides = documentSides(rows.filter(file => file.user_id === id));
  return Boolean(sides.front && sides.back);
}

async function getAdminRequestUserId() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) return null;

  const adminDb = supabase as never as {
    from: (table: string) => {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          single: () => Promise<{ data: { role?: string } | null; error: unknown }>;
        };
      };
    };
  };

  const [elooProfile, userProfile] = await Promise.all([
    adminDb.from("eloo_profiles").select("role").eq("id", user.id).single(),
    adminDb.from("user_profiles").select("role").eq("id", user.id).single(),
  ]);

  return elooProfile.data?.role === "admin" || userProfile.data?.role === "admin" ? user.id : null;
}

export async function POST(request: Request) {
  try {
    const adminUserId = await getAdminRequestUserId();
    if (!adminUserId) {
      return NextResponse.json({ error: "Admin authorization required" }, { status: 403 });
    }

    const body = await request.json();
    const providerIds: string[] = Array.isArray(body.providerIds)
      ? body.providerIds.filter((id: unknown) => typeof id === "string" && id.length > 0)
      : [];
    const action = body.action;

    if (!providerIds.length) {
      return NextResponse.json({ error: "No providers selected" }, { status: 400 });
    }

    if (!isKycAction(action)) {
      return NextResponse.json({ error: "Invalid KYC action" }, { status: 400 });
    }

    const supabase = createAdminSupabaseClient();
    const adminDb = supabase as never as AdminClient;
    if (action === "approve" || action === "reject") {
      const [submittedResult, idDocumentResult] = await Promise.all([
        adminDb
          .from("sellers")
          .select("id,id_document_url,selfie_video_url,insurance_document_url,insurance_status")
          .in("id", providerIds),
        adminDb
          .from("user_images")
          .select("user_id,image_type,title,description")
          .eq("image_type", "id_document")
          .in("user_id", providerIds),
      ]);

      if (submittedResult.error) {
        return NextResponse.json({ error: submittedResult.error.message }, { status: 500 });
      }

      if (idDocumentResult.error) {
        return NextResponse.json({ error: idDocumentResult.error.message }, { status: 500 });
      }

      const documents = (idDocumentResult.data || []) as KycDocument[];
      const submittedProviderIds = new Set(
        ((submittedResult.data || []) as KycProviderRow[])
          .filter((row) => Boolean(hasBothSides(documents, row.id) && row.selfie_video_url && (row.insurance_document_url || row.insurance_status)))
          .map((row) => row.id)
      );
      const withoutDocs = providerIds.filter((id) => !submittedProviderIds.has(id));

      if (withoutDocs.length) {
        return NextResponse.json(
          { error: "Approve/reject requires front and back ID documents, selfie video, and insurance proof/status", providerIdsWithoutDocs: withoutDocs },
          { status: 400 }
        );
      }
    }

    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const { data: events, error } = await (supabase as any).rpc("apply_provider_review", {
      p_actor: adminUserId, p_ids: [...new Set(providerIds)], p_action: action, p_reason: reason,
    });
    if (error || !Array.isArray(events)) {
      return NextResponse.json({ error: error?.message === "EVIDENCE_CHANGED"
        ? "Verification evidence changed. Reload before reviewing."
        : "Could not confirm the review. Refresh the statuses before retrying." }, { status: 503 });
    }
    for (const id of events) {
      try { wakeNotification(id); } catch { /* persisted in the decision transaction */ }
    }
    return NextResponse.json({ ok: true, action, providerIds, queued: events.length });
  } catch (error) {
    console.error("Admin KYC update failed:", error);
    return NextResponse.json({ error: "Failed to update KYC status" }, { status: 500 });
  }
}
