import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") || "").trim();
  const country = (request.nextUrl.searchParams.get("country") || "ie").toLowerCase();
  const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (query.length < 3) return respond({ suggestions: [] });
  if (query.length > 180 || !/^[a-z]{2}$/.test(country)) return respond({ error: "Invalid address search." }, 400);
  const key = process.env.LOCATIONIQ_API_KEY;
  if (!key) return respond({ suggestions: [], unavailable: true }, 503);
  try {
    const db = createAdminSupabaseClient() as any;
    const quota = await db.rpc("claim_locationiq_request");
    if (quota.error || quota.data !== true) return respond({ suggestions: [], unavailable: true }, 429);
    const url = new URL("https://api.locationiq.com/v1/autocomplete");
    url.search = new URLSearchParams({ key, q: query, countrycodes: country, limit: "5", dedupe: "1", normalizeaddress: "1", "accept-language": "en" }).toString();
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) return respond({ suggestions: [], unavailable: true }, response.status === 429 ? 429 : 503);
    const data = await response.json();
    const suggestions = (Array.isArray(data) ? data : []).slice(0, 5).filter((row: any) => typeof row.display_name === "string").map((row: any) => ({
      id: String(row.place_id), label: row.display_name, city: row.address?.city || row.address?.town || row.address?.village || "", region: row.address?.county || row.address?.state || "", postalCode: row.address?.postcode || "", countryCode: String(row.address?.country_code || country).toUpperCase(),
    }));
    return respond({ suggestions });
  } catch { return respond({ suggestions: [], unavailable: true }, 503); }
}
