import { NextRequest, NextResponse } from "next/server";

const RESULTS = new Set(["cancelled", "failed"]);

export async function GET(request: NextRequest) {
  const requested = request.nextUrl.searchParams.get("subscription") || "cancelled";
  const subscription = RESULTS.has(requested) ? requested : "cancelled";
  return new NextResponse(null, {
    status: 302,
    headers: {
      Location: `anyjob://plans?subscription=${encodeURIComponent(subscription)}`,
    },
  });
}
