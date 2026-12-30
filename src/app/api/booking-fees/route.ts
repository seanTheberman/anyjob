import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { feesFor } from "@/lib/payments/fees";
import { viewerCountryCode } from "@/lib/location/market-location";
import { getAdminApiUser } from "@/lib/auth/admin-api";

export async function GET(request: Request) {
  const auth = await createServerSupabaseClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  const mobile = new URL(request.url).searchParams.get("editor") === "1";
  const [fees, country, admin] = await Promise.all([
    feesFor(user?.id),
    viewerCountryCode(request, user?.id),
    mobile && user ? getAdminApiUser() : null,
  ]);
  return NextResponse.json(
    { ...fees, country, canEdit: !!admin },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
